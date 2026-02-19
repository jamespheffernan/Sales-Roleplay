import json
import os
import sqlite3
from datetime import datetime
from urllib.parse import urlparse


SQLITE_SCHEMA = """
CREATE TABLE IF NOT EXISTS personas (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    role TEXT NOT NULL,
    context TEXT,
    care_about TEXT,
    triggers TEXT,
    objections TEXT,
    what_wins TEXT,
    pain_points TEXT
);

CREATE TABLE IF NOT EXISTS calls (
    id INTEGER PRIMARY KEY,
    persona_id INTEGER NOT NULL,
    started_at TIMESTAMP NOT NULL,
    ended_at TIMESTAMP,
    duration_seconds INTEGER,
    interest_score INTEGER,
    budget_flexibility TEXT,
    urgency_level TEXT,
    personality_type TEXT,
    company_context TEXT,
    transcript TEXT,
    ended_by TEXT,
    FOREIGN KEY (persona_id) REFERENCES personas(id)
);

CREATE TABLE IF NOT EXISTS feedback (
    id INTEGER PRIMARY KEY,
    call_id INTEGER NOT NULL,
    rapport_score INTEGER,
    discovery_score INTEGER,
    objection_handling_score INTEGER,
    value_proposition_score INTEGER,
    close_score INTEGER,
    strengths TEXT,
    weaknesses TEXT,
    suggestions TEXT,
    key_moments TEXT,
    created_at TIMESTAMP NOT NULL,
    FOREIGN KEY (call_id) REFERENCES calls(id)
);
"""

POSTGRES_SCHEMA = """
CREATE TABLE IF NOT EXISTS personas (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    role TEXT NOT NULL,
    context TEXT,
    care_about TEXT,
    triggers TEXT,
    objections TEXT,
    what_wins TEXT,
    pain_points TEXT
);

CREATE TABLE IF NOT EXISTS calls (
    id SERIAL PRIMARY KEY,
    persona_id INTEGER NOT NULL,
    started_at TIMESTAMP NOT NULL,
    ended_at TIMESTAMP,
    duration_seconds INTEGER,
    interest_score INTEGER,
    budget_flexibility TEXT,
    urgency_level TEXT,
    personality_type TEXT,
    company_context TEXT,
    transcript TEXT,
    ended_by TEXT,
    FOREIGN KEY (persona_id) REFERENCES personas(id)
);

CREATE TABLE IF NOT EXISTS feedback (
    id SERIAL PRIMARY KEY,
    call_id INTEGER NOT NULL,
    rapport_score INTEGER,
    discovery_score INTEGER,
    objection_handling_score INTEGER,
    value_proposition_score INTEGER,
    close_score INTEGER,
    strengths TEXT,
    weaknesses TEXT,
    suggestions TEXT,
    key_moments TEXT,
    created_at TIMESTAMP NOT NULL,
    FOREIGN KEY (call_id) REFERENCES calls(id)
);
"""


def parse_db_config(db_url=None, db_path=None):
    """Parse database configuration from URL or path"""
    if db_url:
        parsed = urlparse(db_url)
        if parsed.scheme in ("postgres", "postgresql"):
            return {"type": "postgres", "url": db_url}
        elif parsed.scheme == "sqlite":
            # For sqlite URLs, the path after sqlite:/// is the file path
            # If it starts with /, it's an absolute path; otherwise relative
            path = parsed.path
            if path.startswith("/"):
                # Absolute path: sqlite:///absolute/path -> /absolute/path
                # The first / is the netloc separator, rest is the path
                path = "/" + path.lstrip("/")
            return {"type": "sqlite", "path": path}
    if db_path:
        return {"type": "sqlite", "path": db_path}
    raise ValueError("Either db_url or db_path must be provided")


def connect_db(db_config):
    """Connect to database based on configuration"""
    if db_config["type"] == "sqlite":
        connection = sqlite3.connect(db_config["path"])
        connection.row_factory = sqlite3.Row
        return connection
    elif db_config["type"] == "postgres":
        try:
            import psycopg
            from psycopg.rows import dict_row
        except ImportError:
            raise ImportError("psycopg is required for Postgres support. Install with: pip install psycopg[binary]")
        connection = psycopg.connect(db_config["url"], row_factory=dict_row)
        return connection
    else:
        raise ValueError(f"Unsupported database type: {db_config['type']}")


def init_db(db_config):
    """Initialize database schema"""
    if isinstance(db_config, str):
        # Backward compatibility: treat string as db_path
        db_config = {"type": "sqlite", "path": db_config}
    
    connection = connect_db(db_config)
    try:
        if db_config["type"] == "sqlite":
            with connection:
                connection.executescript(SQLITE_SCHEMA)
        else:
            with connection:
                cursor = connection.cursor()
                cursor.execute(POSTGRES_SCHEMA)
                connection.commit()
    finally:
        connection.close()


def _normalize_config(db_config):
    """Convert string path to config dict for backward compatibility"""
    if isinstance(db_config, str):
        return {"type": "sqlite", "path": db_config}
    return db_config


def _get_placeholder(db_config):
    """Get SQL placeholder for the database type"""
    return "$" if db_config["type"] == "postgres" else "?"


def _execute_query(connection, query, params, db_type):
    """Execute query with proper parameterization for database type"""
    if db_type == "postgres":
        # Convert ? placeholders to %s for psycopg3
        query = query.replace("?", "%s")
    cursor = connection.cursor()
    cursor.execute(query, params)
    return cursor


def get_persona_count(db_config):
    db_config = _normalize_config(db_config)
    connection = connect_db(db_config)
    try:
        with connection:
            cursor = connection.cursor()
            cursor.execute("SELECT COUNT(*) AS count FROM personas")
            result = cursor.fetchone()
            return result["count"]
    finally:
        connection.close()


def insert_persona(db_config, persona):
    db_config = _normalize_config(db_config)
    connection = connect_db(db_config)
    try:
        cursor = _execute_query(
            connection,
            """
            INSERT INTO personas
            (name, category, role, context, care_about, triggers, objections, what_wins, pain_points)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                persona["name"],
                persona["category"],
                persona["role"],
                persona.get("context", ""),
                json.dumps(persona.get("care_about", [])),
                persona.get("trigger", ""),
                json.dumps(persona.get("objections", [])),
                json.dumps(persona.get("what_wins", [])),
                json.dumps(persona.get("pain_points", [])),
            ),
            db_config["type"]
        )
        connection.commit()
    finally:
        connection.close()


def list_personas(db_config):
    db_config = _normalize_config(db_config)
    connection = connect_db(db_config)
    try:
        with connection:
            cursor = connection.cursor()
            cursor.execute("SELECT * FROM personas")
            rows = cursor.fetchall()
            return [dict(row) for row in rows]
    finally:
        connection.close()


def get_persona(db_config, persona_id):
    db_config = _normalize_config(db_config)
    connection = connect_db(db_config)
    try:
        with connection:
            cursor = _execute_query(connection, "SELECT * FROM personas WHERE id = ?", (persona_id,), db_config["type"])
            row = cursor.fetchone()
            return dict(row) if row else None
    finally:
        connection.close()


def create_call(db_config, payload):
    db_config = _normalize_config(db_config)
    connection = connect_db(db_config)
    try:
        with connection:
            cursor = _execute_query(
                connection,
                """
                INSERT INTO calls
                (persona_id, started_at, interest_score, budget_flexibility,
                 urgency_level, personality_type, company_context, transcript)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    payload["persona_id"],
                    payload["started_at"],
                    payload["interest_score"],
                    payload["budget_flexibility"],
                    payload["urgency_level"],
                    payload["personality_type"],
                    payload["company_context"],
                    json.dumps(payload.get("transcript", [])),
                ),
                db_config["type"]
            )
            connection.commit()
            if db_config["type"] == "postgres":
                cursor.execute("SELECT lastval()")
                call_id = cursor.fetchone()[0]
            else:
                call_id = cursor.lastrowid
            return call_id
    finally:
        connection.close()


def update_call_transcript(db_config, call_id, transcript):
    db_config = _normalize_config(db_config)
    connection = connect_db(db_config)
    try:
        with connection:
            _execute_query(
                connection,
                "UPDATE calls SET transcript = ? WHERE id = ?",
                (json.dumps(transcript), call_id),
                db_config["type"]
            )
            connection.commit()
    finally:
        connection.close()


def end_call(db_config, call_id, ended_at, duration_seconds, ended_by):
    db_config = _normalize_config(db_config)
    connection = connect_db(db_config)
    try:
        with connection:
            _execute_query(
                connection,
                """
                UPDATE calls
                SET ended_at = ?, duration_seconds = ?, ended_by = ?
                WHERE id = ?
                """,
                (ended_at, duration_seconds, ended_by, call_id),
                db_config["type"]
            )
            connection.commit()
    finally:
        connection.close()


def insert_feedback(db_config, call_id, feedback):
    db_config = _normalize_config(db_config)
    connection = connect_db(db_config)
    try:
        with connection:
            _execute_query(
                connection,
                """
                INSERT INTO feedback
                (call_id, rapport_score, discovery_score, objection_handling_score,
                 value_proposition_score, close_score, strengths, weaknesses,
                 suggestions, key_moments, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    call_id,
                    feedback["scores"]["rapport"],
                    feedback["scores"]["discovery"],
                    feedback["scores"]["objection_handling"],
                    feedback["scores"]["value_proposition"],
                    feedback["scores"]["close"],
                    json.dumps(feedback.get("strengths", [])),
                    json.dumps(feedback.get("weaknesses", [])),
                    json.dumps(feedback.get("suggestions", [])),
                    json.dumps(feedback.get("key_moments", [])),
                    feedback["created_at"],
                ),
                db_config["type"]
            )
            connection.commit()
    finally:
        connection.close()


def get_call(db_config, call_id):
    db_config = _normalize_config(db_config)
    connection = connect_db(db_config)
    try:
        with connection:
            cursor = _execute_query(connection, "SELECT * FROM calls WHERE id = ?", (call_id,), db_config["type"])
            row = cursor.fetchone()
            return dict(row) if row else None
    finally:
        connection.close()


def get_feedback(db_config, call_id):
    db_config = _normalize_config(db_config)
    connection = connect_db(db_config)
    try:
        with connection:
            cursor = _execute_query(connection, "SELECT * FROM feedback WHERE call_id = ?", (call_id,), db_config["type"])
            row = cursor.fetchone()
            return dict(row) if row else None
    finally:
        connection.close()


def list_calls(db_config, search=None):
    db_config = _normalize_config(db_config)
    connection = connect_db(db_config)
    try:
        with connection:
            if search:
                like = f"%{search}%"
                cursor = _execute_query(
                    connection,
                    """
                    SELECT calls.*, personas.name AS persona_name, personas.role AS persona_role
                    FROM calls
                    JOIN personas ON calls.persona_id = personas.id
                    WHERE personas.name LIKE ?
                       OR personas.role LIKE ?
                       OR calls.company_context LIKE ?
                       OR calls.transcript LIKE ?
                    ORDER BY calls.started_at DESC
                    """,
                    (like, like, like, like),
                    db_config["type"]
                )
            else:
                cursor = connection.cursor()
                cursor.execute(
                    """
                    SELECT calls.*, personas.name AS persona_name, personas.role AS persona_role
                    FROM calls
                    JOIN personas ON calls.persona_id = personas.id
                    ORDER BY calls.started_at DESC
                    """
                )
            rows = cursor.fetchall()
            return [dict(row) for row in rows]
    finally:
        connection.close()
