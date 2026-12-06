import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from app.services import youtube


@pytest.fixture()
def client(database, monkeypatch):
    import dataclasses

    import app.routers.songs as songs_router
    from app.services.pipeline import pipeline

    monkeypatch.setattr(pipeline, "enqueue", lambda sid: None)
    monkeypatch.setattr(songs_router, "settings", dataclasses.replace(songs_router.settings, replicate_api_token="tok"))
    app = create_app()
    app.router.lifespan_context = None  # the `database` fixture replaces the real data dir
    return TestClient(app)


FAKE = {"youtube_id": "yt1", "url": "https://youtu.be/yt1", "raw_title": "A - B", "uploader": "u", "duration": 200.0, "thumbnail": None, "artist": "A", "title": "B"}


def test_create_list_patch_delete(client, monkeypatch):
    monkeypatch.setattr(youtube, "preview", lambda url: dict(FAKE))
    r = client.post("/api/songs", json={"url": FAKE["url"], "title": "B", "artist": "A"})
    assert r.status_code == 201
    sid = r.json()["id"]
    assert r.json()["status"] == "processing"
    assert client.post("/api/songs", json={"url": FAKE["url"], "title": "B"}).status_code == 409
    assert len(client.get("/api/songs").json()) == 1

    r = client.patch(f"/api/songs/{sid}", json={"title": "Novo", "mix_json": {"vocals": 0.5}})
    assert r.json()["title"] == "Novo" and r.json()["mix"] == {"vocals": 0.5, "drums": 1, "bass": 1, "other": 1}
    assert client.patch(f"/api/songs/{sid}", json={"mix_json": {"vocals": 3}}).status_code == 400

    assert client.delete(f"/api/songs/{sid}").status_code == 204
    assert client.get(f"/api/songs/{sid}").status_code == 404


def test_duration_limit_blocks(client, monkeypatch):
    monkeypatch.setattr(youtube, "preview", lambda url: {**FAKE, "duration": 13 * 60.0})
    r = client.post("/api/songs", json={"url": FAKE["url"], "title": "B"})
    assert r.status_code == 400 and "12 minutos" in r.json()["detail"]


def test_retry_only_for_errors_and_stem_whitelist(client, monkeypatch):
    monkeypatch.setattr(youtube, "preview", lambda url: dict(FAKE))
    sid = client.post("/api/songs", json={"url": FAKE["url"], "title": "B"}).json()["id"]
    assert client.post(f"/api/songs/{sid}/retry").status_code == 400
    assert client.get(f"/api/songs/{sid}/stems/../../etc").status_code == 404
    assert client.get(f"/api/songs/{sid}/stems/guitar").status_code == 404
    assert client.get(f"/api/songs/{sid}/stems/vocals").status_code == 404  # not generated yet


def test_missing_token_message(database, monkeypatch):
    monkeypatch.setattr(youtube, "preview", lambda url: dict(FAKE))
    app = create_app()
    app.router.lifespan_context = None
    c = TestClient(app)
    r = c.post("/api/songs", json={"url": FAKE["url"], "title": "B"})
    assert r.status_code == 400 and "REPLICATE_API_TOKEN" in r.json()["detail"]
