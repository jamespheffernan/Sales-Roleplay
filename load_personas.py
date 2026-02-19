import os

from db import insert_persona


SECTIONS = {
    "Category": "category",
    "Role/Title": "role",
    "Context": "context",
    "What They Care About": "care_about",
    "Trigger": "trigger",
    "Objections/Pushback": "objections",
    "What Wins Them Over": "what_wins",
    "Pain Points": "pain_points",
}


def parse_persona_file(path):
    with open(path, "r", encoding="utf-8") as file:
        lines = [line.rstrip() for line in file]

    persona = {"name": None}
    current_section = None
    buffer = []

    def flush():
        nonlocal buffer
        if not current_section:
            buffer = []
            return
        key = SECTIONS[current_section]
        content = [line.strip("- ").strip() for line in buffer if line.strip()]
        if key in ["care_about", "objections", "what_wins", "pain_points"]:
            persona[key] = content
        else:
            persona[key] = " ".join(content).strip()
        buffer = []

    for line in lines:
        if line.startswith("# "):
            persona["name"] = line.replace("# ", "").strip()
            continue
        if line.startswith("## "):
            flush()
            current_section = line.replace("## ", "").strip()
            continue
        if current_section:
            if line.strip():
                buffer.append(line)

    flush()
    return persona


def load_personas_from_disk(db_config, directory="personas"):
    if not os.path.isdir(directory):
        return
    for filename in os.listdir(directory):
        if not filename.endswith(".md"):
            continue
        persona = parse_persona_file(os.path.join(directory, filename))
        if not persona.get("name"):
            continue
        insert_persona(db_config, persona)
