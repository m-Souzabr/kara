from fastapi.testclient import TestClient

from app.main import create_app


def test_health_returns_only_booleans_and_versions():
    with TestClient(create_app()) as client:
        body = client.get("/api/health").json()
    assert set(body) == {"replicate_configured", "openai_configured", "anthropic_configured", "ytdlp_version", "ffmpeg_found"}
    assert isinstance(body["replicate_configured"], bool)
    assert isinstance(body["openai_configured"], bool)
