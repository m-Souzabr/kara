"""Coach API (issue #15): upload a WAV take, analyse it, list, read, delete."""
import io
import json

import numpy as np
import soundfile as sf
from fastapi.testclient import TestClient

from app.config import settings
from app.main import create_app
from app.models import Song
from app.services.coach import contour, takes
from app.services.pipeline_paths import song_dir

from .test_coach_analysis import NOTES, REF


def client():
    app = create_app()
    app.router.lifespan_context = None
    return TestClient(app)


def make_song(database):
    with database.session_factory()() as s:
        lyrics = [{"t": NOTES[4 * i]["t"], "text": f"frase {i}"} for i in range(4)]
        song = Song(youtube_id="y", youtube_url="u", title="Canção", artist="A", duration_sec=30, status="ready", lyrics_json=json.dumps(lyrics))
        s.add(song)
        s.commit()
        folder = song_dir(song.id)
        folder.mkdir(parents=True, exist_ok=True)
        (folder / "vocals.mp3").write_bytes(b"x")
        return song.id


def sung_wav(start: float, end: float, cents: float = 0.0) -> bytes:
    """The melody as a sine wave, from song time `start` to `end`."""
    sr = contour.SR
    t = np.arange(int((end - start) * sr)) / sr + start
    y = np.zeros_like(t)
    for n in NOTES:
        on = (t >= n["t"]) & (t < n["t"] + n["d"])
        hz = 440 * 2 ** ((n["midi"] + cents / 100 - 69) / 12)
        y[on] = 0.3 * np.sin(2 * np.pi * hz * t[on])
    buf = io.BytesIO()
    sf.write(buf, y, sr, format="WAV", subtype="PCM_16")
    return buf.getvalue()


def test_take_upload_analysis_and_history(database, monkeypatch):
    monkeypatch.setattr(contour, "reference", lambda folder: REF)
    monkeypatch.setattr(takes, "enqueue", takes.analyze_take)  # synchronous in tests
    monkeypatch.setattr(takes, "_diction", lambda take, song: None)  # no model download in tests
    c = client()
    sid = make_song(database)

    def upload(body, start=5.0, end=20.0, **extra):
        params = {"profile_id": 1, "song_id": sid, "start": start, "end": end, "pitch_shift": 0, "latency_ms": 120, "calibrated": True, **extra}
        return c.post("/api/coach/takes", params=params, content=body, headers={"Content-Type": "audio/wav"})

    first = upload(sung_wav(5.0, 20.0, cents=-50))
    assert first.status_code == 201, first.text
    second = upload(sung_wav(5.0, 20.0))
    take = c.get(f"/api/coach/takes/{second.json()['id']}").json()
    assert take["status"] == "ready", take["error"]
    assert take["score"] >= 90 > c.get(f"/api/coach/takes/{first.json()['id']}").json()["score"]
    assert take["metrics"]["phrases"] and take["notes"] and take["curves"]["user"][0][0] >= 5.0
    assert take["calibrated"] is True and take["latency_ms"] == 120
    assert {p["text"] for p in take["metrics"]["phrases"]} <= {"frase 1", "frase 2", "frase 3"}

    listed = c.get("/api/coach/takes", params={"profile_id": 1, "song_id": sid}).json()
    assert [x["id"] for x in listed] == [second.json()["id"], first.json()["id"]]
    assert listed[0]["song_title"] == "Canção" and listed[0]["skills"]["pitch"] >= 90
    assert c.get(f"/api/coach/takes/{take['id']}/audio").content[:4] == b"RIFF"

    assert upload(b"nope").status_code == 400
    assert upload(sung_wav(5, 6), end=6.0).status_code == 400  # too short
    assert upload(sung_wav(5, 20), profile_id=99).status_code == 404

    assert c.delete(f"/api/coach/takes/{take['id']}").status_code == 204
    assert not takes.audio_path(take["id"]).exists()
    c.delete(f"/api/songs/{sid}")  # cascade removes the other take and its files
    assert c.get("/api/coach/takes", params={"profile_id": 1}).json() == []
    assert not takes.audio_path(first.json()["id"]).exists()
    assert settings.coach_dir.exists()


def test_slow_take_is_put_back_on_the_song_clock(database, monkeypatch):
    monkeypatch.setattr(contour, "reference", lambda folder: REF)
    monkeypatch.setattr(takes, "enqueue", takes.analyze_take)
    monkeypatch.setattr(takes, "_diction", lambda take, song: None)  # no model download in tests
    c = client()
    sid = make_song(database)
    # Sung at 70 % tempo: every note lasts 1/0.7 longer in the recording.
    sr = contour.SR
    real = np.arange(int(15 / 0.7 * sr)) / sr
    song_t = 5.0 + real * 0.7
    y = np.zeros_like(real)
    for n in NOTES:
        on = (song_t >= n["t"]) & (song_t < n["t"] + n["d"])
        y[on] = 0.3 * np.sin(2 * np.pi * 440 * 2 ** ((n["midi"] - 69) / 12) * real[on])
    buf = io.BytesIO()
    sf.write(buf, y, sr, format="WAV", subtype="PCM_16")
    params = {"profile_id": 1, "song_id": sid, "start": 5.0, "end": 20.0, "speed": 0.7}
    r = c.post("/api/coach/takes", params=params, content=buf.getvalue(), headers={"Content-Type": "audio/wav"})
    take = c.get(f"/api/coach/takes/{r.json()['id']}").json()
    assert take["speed"] == 0.7 and take["status"] == "ready", take["error"]
    assert take["score"] >= 90 and abs(take["metrics"]["timing_bias_ms"] or 0) <= 30
    assert c.post("/api/coach/takes", params={**params, "speed": 3}, content=buf.getvalue()).status_code == 400


def test_exercise_runs(database):
    c = client()
    body = {"profile_id": 1, "kind": "long_note", "level": 2, "score": 81, "passed": True, "details": {"target": 60}}
    assert c.post("/api/coach/exercises", json=body).status_code == 201
    assert c.post("/api/coach/exercises", json={**body, "kind": "attack", "score": 40, "passed": False}).status_code == 201
    assert c.post("/api/coach/exercises", json={**body, "score": 101}).status_code == 422
    assert c.post("/api/coach/exercises", json={**body, "profile_id": 9}).status_code == 404
    runs = c.get("/api/coach/exercises", params={"profile_id": 1}).json()
    assert [r["kind"] for r in runs] == ["attack", "long_note"] and runs[1]["details"] == {"target": 60}
    assert [r["score"] for r in c.get("/api/coach/exercises", params={"profile_id": 1, "kind": "long_note"}).json()] == [81]


def test_progress_and_phrase_history_endpoints(database, monkeypatch):
    monkeypatch.setattr(contour, "reference", lambda folder: REF)
    monkeypatch.setattr(takes, "enqueue", takes.analyze_take)
    monkeypatch.setattr(takes, "_diction", lambda take, song: None)  # no model download in tests
    c = client()
    sid = make_song(database)
    for cents in (-50, 0):
        params = {"profile_id": 1, "song_id": sid, "start": 5.0, "end": 20.0}
        c.post("/api/coach/takes", params=params, content=sung_wav(5.0, 20.0, cents=cents), headers={"Content-Type": "audio/wav"})
    c.post("/api/coach/exercises", json={"profile_id": 1, "kind": "attack", "level": 1, "score": 70, "passed": True})
    p = c.get("/api/coach/progress", params={"profile_id": 1}).json()
    assert len(p["timeline"]) == 2 and p["timeline"][0]["score"] < p["timeline"][1]["score"]
    assert p["week"]["takes"] == 2 and p["week"]["exercises"] == 1 and p["week"]["streak"] == 1
    assert p["songs"][0]["gain"] > 0 and p["skills"]["attack"]["value"] == 70
    h = c.get(f"/api/coach/songs/{sid}/phrases", params={"profile_id": 1}).json()
    assert h and all(len(x["scores"]) == 2 for x in h.values())
    assert all(x["best_take"] == p["timeline"][1]["id"] for x in h.values())
    assert c.get("/api/coach/progress", params={"profile_id": 9}).status_code == 404


def test_advice_is_optional_cached_and_sends_no_audio(database, monkeypatch):
    from app.services.coach import advice

    monkeypatch.setattr(contour, "reference", lambda folder: REF)
    monkeypatch.setattr(takes, "enqueue", takes.analyze_take)
    monkeypatch.setattr(takes, "_diction", lambda take, song: None)
    c = client()
    sid = make_song(database)
    tid = c.post("/api/coach/takes", params={"profile_id": 1, "song_id": sid, "start": 5.0, "end": 20.0},
                 content=sung_wav(5.0, 20.0, cents=-50), headers={"Content-Type": "audio/wav"}).json()["id"]
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    assert c.post(f"/api/coach/takes/{tid}/advice").status_code == 400
    assert c.get("/api/health").json()["anthropic_configured"] is False

    sent = []
    monkeypatch.setenv("ANTHROPIC_API_KEY", "test")
    monkeypatch.setattr(advice, "ask_claude", lambda data: sent.append(data) or {"text": "Bom trabalho!", "model": "m", "at": "x"})
    assert c.post(f"/api/coach/takes/{tid}/advice").json()["text"] == "Bom trabalho!"
    assert c.post(f"/api/coach/takes/{tid}/advice").json()["text"] == "Bom trabalho!"  # cached
    assert len(sent) == 1
    data = sent[0]
    assert data["musica"] == "Canção" and data["notas_anteriores_desta_musica"]
    assert data["problemas"][0]["kind"] == "flat" and data["problemas"][0]["versos"]
    assert "curves" not in json.dumps(data) and "wav" not in json.dumps(data)
    assert c.get(f"/api/coach/takes/{tid}").json()["metrics"]["advice"]["text"] == "Bom trabalho!"
