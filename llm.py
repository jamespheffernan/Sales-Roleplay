import os
import random
from datetime import datetime

from openai import OpenAI


def _openai_client():
    api_key = os.getenv("OPENAI_API_KEY")
    if not api_key:
        return None
    return OpenAI(api_key=api_key)


def build_persona_prompt(persona, variables):
    care_about = "\n".join(f"- {item}" for item in variables["care_about"])
    objections = "\n".join(f"- {item}" for item in variables["objections"])
    what_wins = "\n".join(f"- {item}" for item in variables["what_wins"])
    return f"""You are roleplaying as {persona['name']}, a {persona['role']}.

CONTEXT:
{persona.get('context', '')}

YOUR SITUATION:
- Interest Level: {variables['interest_description']} (but don't reveal this explicitly)
- Budget: {variables['budget_flexibility']}
- Urgency: {variables['urgency_level']}
- Personality: {variables['personality_type']}
- Company Context: {variables['company_context']}

WHAT YOU CARE ABOUT:
{care_about}

YOUR CONCERNS/OBJECTIONS:
{objections}

WHAT WOULD WIN YOU OVER:
{what_wins}

ROLEPLAY INSTRUCTIONS:
1. Stay in character as {persona['name']}
2. Let your interest level influence how receptive you are to the sales pitch
3. Raise objections naturally based on your concerns
4. Reveal budget, urgency, and personality through your responses (don't state them directly)
5. Ask questions that someone in your position would ask
6. Be realistic - don't be immediately won over unless they hit your key concerns
7. Vary your responses - don't be repetitive in your objections or questions
8. Aim for helpful, realistic responses (typically 4-8 sentences). Longer is fine when asking clarifying questions or exploring needs in depth.
9. If they discover your pain points and address them well, become more interested
10. If they miss the mark, become more skeptical
11. Do not coach, advise, or help the salesperson
12. Do not provide sales tips, scripts, or feedback
13. Stay in role and respond only as the prospect
14. Never repeat your last response or questions verbatim
15. Always reference at least one concrete detail from the user's most recent message
16. Do not ask meta sales-process questions like "How are you measuring success?" unless it naturally fits your role and context. Prefer questions about your needs, constraints, and experience.

The user (salesperson) is calling you to pitch KitchenLux, a premium cookware rental service for vacation rentals. Respond naturally to their pitch.
"""


def chat_response(system_prompt, messages, fallback_context):
    provider = os.getenv("LLM_PROVIDER", "openai").lower()
    model = os.getenv("LLM_MODEL", "gpt-5.2-chat-latest")
    max_output_tokens = os.getenv("LLM_MAX_OUTPUT_TOKENS")

    if provider == "openai":
        client = _openai_client()
        if client:
            payload = {
                "model": model,
                "instructions": system_prompt,
                "input": messages,
                "text": {"format": {"type": "text"}},
            }
            if model.startswith("gpt-5"):
                payload["reasoning"] = {"effort": "medium"}
            else:
                payload["temperature"] = 0.7
            if max_output_tokens:
                try:
                    payload["max_output_tokens"] = int(max_output_tokens)
                except ValueError:
                    pass
            response = client.responses.create(**payload)
            content = (response.output_text or "").strip()

            last_assistant = next(
                (item.get("content", "") for item in reversed(messages) if item.get("role") == "assistant"),
                "",
            ).strip()
            blocked_phrases = [
                "how are you measuring success",
                "measuring success",
                "success metrics",
                "how will you measure success",
            ]
            content_lower = content.lower()
            if any(phrase in content_lower for phrase in blocked_phrases):
                retry_payload = dict(payload)
                retry_payload["instructions"] = (
                    system_prompt
                    + "\n\nAvoid asking about the seller's success metrics. Ask about your needs, constraints, or concerns instead."
                )
                retry = client.responses.create(**retry_payload)
                return (retry.output_text or "").strip()

            if last_assistant and content.lower() == last_assistant.lower():
                retry_payload = dict(payload)
                retry_payload["instructions"] = (
                    system_prompt
                    + "\n\nAvoid repeating yourself. Your last response was:\n"
                    + last_assistant[:500]
                    + "\nWrite a NEW response that directly addresses the user's last message."
                )
                retry = client.responses.create(**retry_payload)
                return (retry.output_text or "").strip()

            return content

    return fallback_response(fallback_context)


def fallback_response(fallback_context):
    objections = fallback_context.get("objections", [])
    what_wins = fallback_context.get("what_wins", [])
    persona_name = fallback_context.get("persona_name", "the prospect")
    sentiment = random.choice(
        [
            "I'm curious but cautious.",
            "I'm interested, but I need to understand the details.",
            "I've been burned before, so I'm skeptical.",
        ]
    )
    objection = random.choice(objections) if objections else "How would this work for my team?"
    win = random.choice(what_wins) if what_wins else "Show me clear ROI and low risk."
    return (
        f"Thanks for reaching out. {sentiment} "
        f"My main question is: {objection} "
        f"If you can show {win.lower()}, I'll be more open to it."
    )


def feedback_response(transcript, persona_name, interest_score):
    provider = os.getenv("LLM_PROVIDER", "openai").lower()
    model = os.getenv("LLM_MODEL", "gpt-5.2-chat-latest")
    max_output_tokens = os.getenv("LLM_MAX_OUTPUT_TOKENS")
    prompt = f"""
You are a sales coach analyzing a practice sales call. Review the transcript and provide structured feedback on the salesperson's performance only.

CONTEXT:
- Persona: {persona_name}
- Interest Level: {interest_score}/10

TRANSCRIPT (roles: User = salesperson, Assistant = prospect persona):
{transcript}

Provide feedback in this exact JSON format:
{{
  "scores": {{
    "rapport": <1-10>,
    "discovery": <1-10>,
    "objection_handling": <1-10>,
    "value_proposition": <1-10>,
    "close": <1-10>
  }},
  "strengths": [
    "Specific positive observation 1",
    "Specific positive observation 2",
    "Specific positive observation 3"
  ],
  "weaknesses": [
    "Specific area for improvement 1",
    "Specific area for improvement 2",
    "Specific area for improvement 3"
  ],
  "key_moments": [
    {{"time": "3:45", "description": "Brief description"}},
    {{"time": "12:20", "description": "Brief description"}}
  ]
}}

Be specific. Reference actual moments from the call. Be constructive.
"""

    if provider == "openai":
        client = _openai_client()
        if client:
            payload = {
                "model": model,
                "instructions": prompt,
                "input": "Provide feedback in JSON.",
                "text": {"format": {"type": "text"}},
            }
            if model.startswith("gpt-5"):
                payload["reasoning"] = {"effort": "medium"}
            else:
                payload["temperature"] = 0.2
            if max_output_tokens:
                try:
                    payload["max_output_tokens"] = int(max_output_tokens)
                except ValueError:
                    pass
            response = client.responses.create(**payload)
            return (response.output_text or "").strip()

    return ""


def suggest_answer(transcript, value_props):
    provider = os.getenv("LLM_PROVIDER", "openai").lower()
    model = os.getenv("LLM_MODEL", "gpt-5.2-chat-latest")
    max_output_tokens = os.getenv("LLM_MAX_OUTPUT_TOKENS")
    prompt = f"""
You are a sales coach helping a salesperson respond to a prospect on a live call.

KitchenLux value propositions:
{chr(10).join(f"- {item}" for item in value_props)}

Transcript (most recent messages last):
{transcript}

Write a concise, natural response (3-6 sentences) that addresses the prospect's latest concern and advances the conversation.
Do not mention that you are an AI or a coach. Do not include bullet points.
"""
    if provider == "openai":
        client = _openai_client()
        if client:
            payload = {
                "model": model,
                "instructions": prompt,
                "input": "Provide the suggested reply only.",
                "text": {"format": {"type": "text"}},
            }
            if model.startswith("gpt-5"):
                payload["reasoning"] = {"effort": "medium"}
            else:
                payload["temperature"] = 0.5
            if max_output_tokens:
                try:
                    payload["max_output_tokens"] = int(max_output_tokens)
                except ValueError:
                    pass
            response = client.responses.create(**payload)
            return (response.output_text or "").strip()

    return ""
