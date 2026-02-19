import json
import random
from datetime import datetime


def parse_feedback_json(raw_text):
    if not raw_text:
        return None
    try:
        data = json.loads(raw_text)
        return data
    except json.JSONDecodeError:
        return None


def fallback_feedback(interest_score):
    base = max(4, min(8, int(round(interest_score / 2 + 4))))
    scores = {
        "rapport": base,
        "discovery": max(3, base - 1),
        "objection_handling": base,
        "value_proposition": max(3, base - 2),
        "close": max(3, base - 1),
    }
    strengths = [
        "Maintained a professional tone throughout the call",
        "Asked at least one clarifying question",
        "Responded to a concern without getting defensive",
    ]
    weaknesses = [
        "Needs more specific questions about the prospect's priorities",
        "Value proposition could focus more on outcomes",
        "Close could be more direct with a clear next step",
    ]
    key_moments = [
        {"time": "3:45", "description": "Handled a concern with calm reassurance"},
        {"time": "12:20", "description": "Opportunity to ask about budget went unused"},
    ]
    return {
        "scores": scores,
        "strengths": strengths,
        "weaknesses": weaknesses,
        "key_moments": key_moments,
    }


def normalize_feedback(data):
    return {
        "scores": {
            "rapport": int(data["scores"]["rapport"]),
            "discovery": int(data["scores"]["discovery"]),
            "objection_handling": int(data["scores"]["objection_handling"]),
            "value_proposition": int(data["scores"]["value_proposition"]),
            "close": int(data["scores"]["close"]),
        },
        "strengths": data.get("strengths", []),
        "weaknesses": data.get("weaknesses", []),
        "suggestions": data.get("suggestions", []),
        "key_moments": data.get("key_moments", []),
    }
