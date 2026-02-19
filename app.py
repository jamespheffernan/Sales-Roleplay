import json
import os
import random
from datetime import datetime, timedelta, timezone

from flask import Flask, jsonify, render_template, request
from flask_cors import CORS
from dotenv import load_dotenv

from db import (
    create_call,
    end_call,
    get_call,
    get_feedback,
    get_persona,
    get_persona_count,
    init_db,
    insert_feedback,
    list_calls,
    list_personas,
    parse_db_config,
    update_call_transcript,
)
from feedback import fallback_feedback, normalize_feedback, parse_feedback_json
from llm import build_persona_prompt, chat_response, feedback_response, suggest_answer
from load_personas import load_personas_from_disk


CALL_DURATION_MINUTES = 20
VALUE_PROPS = [
    "Premium cookware kits (All-Clad, German knives) that match at-home quality",
    "Flexible tiered bundles (Essentials → Chef's → Artisan)",
    "No upfront capex for hosts; pay per stay or subscription options",
    "Cleaning, sanitation, and replenishment handled with clear SLAs",
    "Guest experience boost that drives reviews and repeat bookings",
]
DEFAULT_STAKEHOLDER_CATEGORIES = {"Buyer", "Host", "Guest", "Property Manager", "Operations", "Manager", "Investor"}
STAKEHOLDER_GROUPS = {
    "Investor": ["Investor"],
    "Traveler": ["Guest"],
    "Host/Management Company": ["Host", "Property Manager", "Operations", "Manager"],
}


def create_app(db_path=None, db_url=None, testing=False):
    load_dotenv()
    app = Flask(__name__)
    
    # Determine database configuration
    if db_url is None and db_path is None:
        db_url = os.getenv("DATABASE_URL")
        if db_url is None:
            db_path = "sales_roleplay.db"
    
    if db_url:
        db_config = parse_db_config(db_url=db_url)
    else:
        db_config = parse_db_config(db_path=db_path)
    
    app.config["DB_CONFIG"] = db_config
    app.config["TESTING"] = testing
    CORS(app)

    init_db(db_config)
    if get_persona_count(db_config) == 0:
        load_personas_from_disk(db_config)

    @app.route("/")
    def index():
        return render_template("index.html")

    @app.route("/pre-call")
    def pre_call():
        return render_template("pre_call.html")

    @app.route("/call")
    def call():
        return render_template("call.html")

    @app.route("/feedback")
    def feedback():
        return render_template("feedback.html")

    @app.route("/history")
    def history():
        return render_template("history.html")

    @app.route("/api/start-call", methods=["POST"])
    def start_call():
        db_config = app.config["DB_CONFIG"]
        payload = request.get_json(silent=True) or {}
        requested_categories = payload.get("categories") or payload.get("category")
        if isinstance(requested_categories, str):
            requested_categories = [requested_categories]
        if isinstance(requested_categories, list):
            requested_categories = [item for item in requested_categories if isinstance(item, str) and item.strip()]
        else:
            requested_categories = None
        personas = list_personas(db_config)
        personas = filter_personas(personas, requested_categories)
        persona = random.choice(personas)
        variables = randomize_variables(persona)
        started_at = datetime.now(timezone.utc).isoformat()
        transcript = [
            {
                "role": "assistant",
                "content": "Hi, thanks for taking the time today. What would you like to focus on?",
                "timestamp": started_at,
            }
        ]
        call_id = create_call(
            db_config,
            {
                "persona_id": persona["id"],
                "started_at": started_at,
                "interest_score": variables["interest_score"],
                "budget_flexibility": variables["budget_flexibility"],
                "urgency_level": variables["urgency_level"],
                "personality_type": variables["personality_type"],
                "company_context": variables["company_context"],
                "transcript": transcript,
            },
        )
        return jsonify(
            {
                "call_id": call_id,
                "persona": persona_summary(persona),
                "pre_call": {
                    "company_name": variables["company_name"],
                    "meeting_context": variables["meeting_context"],
                    "company_context": variables["company_context"],
                },
                "transcript": transcript,
                "started_at": started_at,
            }
        )

    @app.route("/api/send-message", methods=["POST"])
    def send_message():
        db_config = app.config["DB_CONFIG"]
        payload = request.get_json(force=True)
        call_id = payload.get("call_id")
        message = payload.get("message", "").strip()
        if not message:
            return jsonify({"error": "Message is required"}), 400

        call = get_call(db_config, call_id)
        if not call:
            return jsonify({"error": "Call not found"}), 404

        persona = get_persona(db_config, call["persona_id"])
        transcript = json.loads(call["transcript"]) if call["transcript"] else []
        timestamp = datetime.now(timezone.utc).isoformat()
        transcript.append({"role": "user", "content": message, "timestamp": timestamp})

        variables = variables_from_call(call, persona)
        system_prompt = build_persona_prompt(persona, variables)
        reply = chat_response(
            system_prompt,
            messages=truncate_messages(transcript),
            fallback_context={
                "persona_name": persona["name"],
                "objections": variables["objections"],
                "what_wins": variables["what_wins"],
            },
        )

        transcript.append(
            {"role": "assistant", "content": reply, "timestamp": datetime.now(timezone.utc).isoformat()}
        )
        update_call_transcript(db_config, call_id, transcript)

        return jsonify({"reply": reply, "transcript_count": len(transcript)})

    @app.route("/api/suggest-answer", methods=["POST"])
    def suggest_answer_api():
        db_config = app.config["DB_CONFIG"]
        payload = request.get_json(force=True)
        call_id = payload.get("call_id")
        call = get_call(db_config, call_id)
        if not call:
            return jsonify({"error": "Call not found"}), 404
        transcript = json.loads(call["transcript"]) if call["transcript"] else []
        transcript_text = render_transcript_text(transcript[-12:])
        suggestion = suggest_answer(transcript_text, VALUE_PROPS)
        return jsonify({"suggestion": suggestion})

    @app.route("/api/end-call", methods=["POST"])
    def end_call_api():
        db_config = app.config["DB_CONFIG"]
        payload = request.get_json(force=True)
        call_id = payload.get("call_id")
        ended_by = payload.get("ended_by", "user")

        call = get_call(db_config, call_id)
        if not call:
            return jsonify({"error": "Call not found"}), 404

        ended_at = datetime.now(timezone.utc).isoformat()
        started_at = datetime.fromisoformat(call["started_at"])
        duration_seconds = int((datetime.now(timezone.utc) - started_at).total_seconds())
        end_call(db_config, call_id, ended_at, duration_seconds, ended_by)

        persona = get_persona(db_config, call["persona_id"])
        transcript = json.loads(call["transcript"]) if call["transcript"] else []
        transcript_text = render_transcript_text(transcript)

        raw_feedback = feedback_response(transcript_text, persona["name"], call["interest_score"])
        parsed = parse_feedback_json(raw_feedback)
        if parsed:
            feedback_data = normalize_feedback(parsed)
        else:
            feedback_data = fallback_feedback(call["interest_score"])

        feedback_data["created_at"] = datetime.now(timezone.utc).isoformat()
        insert_feedback(db_config, call_id, feedback_data)

        return jsonify(
            {
                "call_id": call_id,
                "ended_at": ended_at,
                "duration_seconds": duration_seconds,
                "feedback": feedback_data,
            }
        )

    @app.route("/api/calls", methods=["GET"])
    def call_history():
        db_config = app.config["DB_CONFIG"]
        search = request.args.get("search")
        calls = list_calls(db_config, search=search)
        return jsonify({"calls": [format_call_summary(call) for call in calls]})

    @app.route("/api/persona-categories", methods=["GET"])
    def persona_categories():
        return jsonify({"categories": list(STAKEHOLDER_GROUPS.keys())})

    @app.route("/api/call/<int:call_id>", methods=["GET"])
    def call_detail(call_id):
        db_config = app.config["DB_CONFIG"]
        call = get_call(db_config, call_id)
        if not call:
            return jsonify({"error": "Call not found"}), 404
        persona = get_persona(db_config, call["persona_id"])
        feedback = get_feedback(db_config, call_id)
        transcript = json.loads(call["transcript"]) if call["transcript"] else []
        return jsonify(
            {
                "call": format_call_summary(call),
                "persona": persona_summary(persona),
                "transcript": transcript,
                "feedback": format_feedback(feedback),
            }
        )

    return app


def randomize_variables(persona):
    interest_score = random.randint(1, 10)
    interest_description = (
        "Low interest (skeptical, needs heavy convincing)"
        if interest_score <= 3
        else "Medium interest (curious but cautious)"
        if interest_score <= 7
        else "High interest (motivated, looking for validation)"
    )
    budget_flexibility = random.choice(["Tight", "Moderate", "Flexible"])
    urgency_level = random.choice(["Low", "Medium", "High"])
    personality_type = random.choice(["Analytical", "Relational", "Direct", "Cautious"])
    company_name = infer_company_name(persona["role"])
    company_context = persona.get("context", "")[:140]
    meeting_context = persona.get("triggers") or "Following up on a KitchenLux inquiry."
    return {
        "interest_score": interest_score,
        "interest_description": interest_description,
        "budget_flexibility": budget_flexibility,
        "urgency_level": urgency_level,
        "personality_type": personality_type,
        "company_name": company_name,
        "company_context": company_context,
        "meeting_context": meeting_context,
        "care_about": json.loads(persona.get("care_about") or "[]"),
        "objections": json.loads(persona.get("objections") or "[]"),
        "what_wins": json.loads(persona.get("what_wins") or "[]"),
    }

def filter_personas(personas, categories=None):
    if categories:
        allowed = set()
        for item in categories:
            if not item or not str(item).strip():
                continue
            label = str(item).strip()
            if label in STAKEHOLDER_GROUPS:
                allowed.update(STAKEHOLDER_GROUPS[label])
            else:
                allowed.add(label)
    else:
        allowed = DEFAULT_STAKEHOLDER_CATEGORIES
    if allowed:
        filtered = [p for p in personas if p.get("category") in allowed]
        if filtered:
            return filtered
    return personas

def variables_from_call(call, persona):
    variables = randomize_variables(persona)
    variables.update(
        {
            "interest_score": call["interest_score"],
            "budget_flexibility": call["budget_flexibility"],
            "urgency_level": call["urgency_level"],
            "personality_type": call["personality_type"],
            "company_context": call["company_context"],
            "company_name": infer_company_name(persona["role"]),
            "meeting_context": persona.get("triggers") or "Following up on a KitchenLux inquiry.",
            "interest_description": describe_interest(call["interest_score"]),
        }
    )
    return variables


def describe_interest(score):
    if score <= 3:
        return "Low interest (skeptical, needs heavy convincing)"
    if score <= 7:
        return "Medium interest (curious but cautious)"
    return "High interest (motivated, looking for validation)"


def infer_company_name(role):
    if " at " in role:
        return role.split(" at ")[-1].strip()
    return "KitchenLux Prospect Co."


def truncate_messages(transcript, limit=40):
    trimmed = transcript[-limit:]
    return [{"role": item["role"], "content": item["content"]} for item in trimmed]


def render_transcript_text(transcript):
    return "\n".join(f"{item['role'].title()}: {item['content']}" for item in transcript)


def persona_summary(persona):
    return {
        "id": persona["id"],
        "name": persona["name"],
        "category": persona["category"],
        "role": persona["role"],
    }


def format_feedback(feedback):
    if not feedback:
        return None
    return {
        "scores": {
            "rapport": feedback["rapport_score"],
            "discovery": feedback["discovery_score"],
            "objection_handling": feedback["objection_handling_score"],
            "value_proposition": feedback["value_proposition_score"],
            "close": feedback["close_score"],
        },
        "strengths": json.loads(feedback["strengths"] or "[]"),
        "weaknesses": json.loads(feedback["weaknesses"] or "[]"),
        "suggestions": json.loads(feedback["suggestions"] or "[]"),
        "key_moments": json.loads(feedback["key_moments"] or "[]"),
        "created_at": feedback["created_at"],
    }


def format_call_summary(call):
    return {
        "id": call["id"],
        "persona_id": call["persona_id"],
        "persona_name": call.get("persona_name"),
        "persona_role": call.get("persona_role"),
        "started_at": call["started_at"],
        "ended_at": call["ended_at"],
        "duration_seconds": call["duration_seconds"],
        "interest_score": call["interest_score"],
        "company_context": call["company_context"],
        "ended_by": call["ended_by"],
    }


if __name__ == "__main__":
    app = create_app()
    host = os.getenv("APP_HOST", "127.0.0.1")
    port = int(os.getenv("APP_PORT", "5000"))
    app.run(host=host, port=port, debug=True)
