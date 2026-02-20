import json
import os
import tempfile

import pytest

from app import create_app
from db import parse_db_config


@pytest.fixture()
def client():
    db_fd, db_path = tempfile.mkstemp()
    os.close(db_fd)
    app = create_app(db_path=db_path, testing=True)
    with app.test_client() as client:
        yield client


@pytest.fixture()
def client_with_url():
    """Test client using DATABASE_URL style configuration"""
    db_fd, db_path = tempfile.mkstemp()
    os.close(db_fd)
    db_url = f"sqlite:///{db_path}"
    app = create_app(db_url=db_url, testing=True)
    with app.test_client() as client:
        yield client


def test_start_call_creates_session(client):
    response = client.post("/api/start-call")
    assert response.status_code == 200
    payload = response.get_json()
    assert "call_id" in payload
    assert "persona" in payload
    assert "pre_call" in payload
    assert payload["pre_call"]["company_name"]


def test_send_message_appends_transcript(client):
    start = client.post("/api/start-call").get_json()
    call_id = start["call_id"]
    response = client.post(
        "/api/send-message",
        json={"call_id": call_id, "message": "Hello there"},
    )
    assert response.status_code == 200
    payload = response.get_json()
    assert payload["reply"]
    assert payload["transcript_count"] >= 2


def test_end_call_generates_feedback(client):
    start = client.post("/api/start-call").get_json()
    call_id = start["call_id"]
    client.post(
        "/api/send-message",
        json={"call_id": call_id, "message": "Tell me more about pricing."},
    )
    response = client.post("/api/end-call", json={"call_id": call_id, "ended_by": "user"})
    assert response.status_code == 200
    payload = response.get_json()
    assert payload["feedback"]["scores"]["rapport"] >= 1
    assert payload["feedback"]["scores"]["rapport"] <= 10


def test_db_config_parses_sqlite_url():
    """Test DATABASE_URL parsing for SQLite"""
    db_fd, db_path = tempfile.mkstemp()
    os.close(db_fd)
    db_url = f"sqlite:///{db_path}"
    config = parse_db_config(db_url=db_url)
    assert config["type"] == "sqlite"
    assert config["path"] == db_path


def test_db_config_parses_postgres_url():
    """Test DATABASE_URL parsing for Postgres"""
    db_url = "postgresql://user:pass@host:5432/dbname"
    config = parse_db_config(db_url=db_url)
    assert config["type"] == "postgres"
    assert config["url"] == db_url


def test_db_config_defaults_to_sqlite_path():
    """Test fallback to sqlite path when no URL provided"""
    config = parse_db_config(db_path="test.db")
    assert config["type"] == "sqlite"
    assert config["path"] == "test.db"


def test_app_with_database_url(client_with_url):
    """Test app works with DATABASE_URL configuration"""
    response = client_with_url.post("/api/start-call")
    assert response.status_code == 200
    payload = response.get_json()
    assert "call_id" in payload
    assert "persona" in payload
