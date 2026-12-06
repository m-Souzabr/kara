import numpy as np
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text

from app import db
from app.main import create_app
from app.models import Song
from app.services.analyze_step import load_notes, run_analyzing_step
from app.services.pipeline_paths import song_dir
from app.services.pitch_analysis import PitchRange, segment_notes


def client():
    app = create_app()
    app.router.lifespan_context = None
    return TestClient(app)


def make_song(database, title="T"):
    with database.session_factory()() as s:
        song = Song(youtube_id=title, youtube_url="u", title=title, artist="A", duration_sec=6.0, status="ready")
        s.add(song)
        s.commit()
        song_dir(song.id).mkdir(parents=True, exist_ok=True)
        return song.id


def test_default_profile_exists(database):
    profiles = client().get("/api/profiles").json()
    assert [p["name"] for p in profiles] == ["Perfil 1"]
    assert profiles[0]["low_midi"] is None


def test_profile_crud_and_validation(database):
    c = client()
    made = c.post("/api/profiles", json={"name": "  Ana ", "color": "#FF0000"}).json()
    assert made["name"] == "Ana" and made["color"] == "#ff0000"
    assert c.post("/api/profiles", json={"name": " "}).status_code == 400
    assert c.post("/api/profiles", json={"name": "X", "color": "red"}).status_code == 400
    assert c.patch(f"/api/profiles/{made['id']}", json={"name": "Aninha"}).json()["name"] == "Aninha"
    assert c.patch("/api/profiles/999", json={"name": "Z"}).status_code == 404
    assert c.delete(f"/api/profiles/{made['id']}").status_code == 204
    assert c.delete("/api/profiles/1").status_code == 400  # the last one stays


def test_voice_is_per_profile_and_match_follows_profile(database):
    c = client()
    sid = make_song(database)
    with database.session_factory()() as s:
        song = s.get(Song, sid)
        song.pitch_low_midi, song.pitch_high_midi = 57.0, 65.0
        s.commit()
    other = c.post("/api/profiles", json={"name": "B"}).json()["id"]
    c.put("/api/voice-profile?profile_id=1", json={"low_midi": 55, "high_midi": 70})
    c.put(f"/api/voice-profile?profile_id={other}", json={"low_midi": 60, "high_midi": 72})
    assert c.get("/api/voice-profile?profile_id=1").json() == {"low_midi": 55, "high_midi": 70}
    assert c.get(f"/api/voice-profile?profile_id={other}").json() == {"low_midi": 60, "high_midi": 72}
    assert c.get("/api/voice-profile").json()["low_midi"] == 55  # default = first profile
    assert c.get("/api/songs?profile_id=1").json()[0]["match"]["verdict"] == "ok"
    assert c.get(f"/api/songs?profile_id={other}").json()[0]["match"]["suggested_shift"] == 3
    listed = {p["id"]: p for p in c.get("/api/profiles").json()}
    assert listed[other]["high_midi"] == 72
    c.delete(f"/api/profiles/{other}")
    with database.session_factory()() as s:
        assert s.execute(text("select count(*) from voice_profile")).scalar() == 1  # cascade


def test_migration_adopts_legacy_voice_profile(tmp_path):
    url = f"sqlite:///{tmp_path / 'old.db'}"
    old = create_engine(url)
    with old.begin() as conn:  # the pre-#12 schema
        conn.execute(text("CREATE TABLE voice_profile (id INTEGER PRIMARY KEY, low_midi INTEGER, high_midi INTEGER, updated_at DATETIME)"))
        conn.execute(text("INSERT INTO voice_profile (id, low_midi, high_midi) VALUES (1, 48, 67)"))
    old.dispose()
    db.init_db(url)
    c = client()
    first = c.get("/api/profiles").json()[0]
    assert (first["low_midi"], first["high_midi"]) == (48, 67)
    db.init_db(url)  # idempotent
    assert len(c.get("/api/profiles").json()) == 1


def test_segment_notes_splits_on_pitch_change_and_gaps():
    nan = float("nan")
    midi = np.array([60] * 10 + [nan] * 5 + [60] * 10 + [64] * 10 + [70.0])
    notes = segment_notes(midi, 0.05)
    assert [round(n["midi"]) for n in notes] == [60, 60, 64]  # 1-frame blip dropped (<0.1 s)
    assert notes[0] == {"t": 0.0, "d": 0.5, "midi": 60.0}
    assert notes[1]["t"] == 0.75


def test_step_saves_and_clears_note_contour(database):
    sid = make_song(database)
    contour = ({"t": 1.0, "d": 0.5, "midi": 60.0},)
    with database.session_factory()() as s:
        run_analyzing_step(s, s.get(Song, sid), analyze=lambda p: PitchRange(55.0, 67.0, 60.0, contour), key=lambda b, o: "")
    assert load_notes(sid) == list(contour)
    assert client().get(f"/api/songs/{sid}/timing").json() == {"notes": list(contour), "words": []}
    with database.session_factory()() as s:
        run_analyzing_step(s, s.get(Song, sid), analyze=lambda p: None, key=lambda b, o: "")
    assert load_notes(sid) is None


def test_timing_includes_cached_words(database):
    from app.services.lyrics_align import Word
    from app.services.whisper_client import save_cached_words

    sid = make_song(database)
    save_cached_words(song_dir(sid), [Word(" olá", 1.0, 1.4)])
    assert client().get(f"/api/songs/{sid}/timing").json()["words"] == [{"w": "olá", "s": 1.0, "e": 1.4}]


def test_scores_history_best_and_ranking(database):
    c = client()
    s1, s2 = make_song(database, "a"), make_song(database, "b")
    bob = c.post("/api/profiles", json={"name": "Bob"}).json()["id"]

    def post(pid, sid, score):
        body = {"profile_id": pid, "song_id": sid, "score": score, "pitch_score": score, "follow_score": score, "details": {"reason": {"kind": "x"}}}
        assert c.post("/api/scores", json=body).status_code == 201

    post(1, s1, 60), post(1, s1, 80), post(1, s2, 70), post(bob, s1, 90)
    assert [x["score"] for x in c.get(f"/api/scores?profile_id=1&song_id={s1}").json()] == [80, 60]
    assert c.get("/api/scores?profile_id=1").json()[0]["details"] == {"reason": {"kind": "x"}}
    assert c.get("/api/scores/best?profile_id=1").json() == {s1: 80, s2: 70}
    ranking = c.get(f"/api/scores/ranking?song_id={s1}").json()
    assert [(r["name"], r["score"]) for r in ranking] == [("Bob", 90), ("Perfil 1", 80)]
    overall = c.get("/api/scores/ranking").json()
    assert [(r["name"], r["score"]) for r in overall] == [("Bob", 90), ("Perfil 1", 75)]
    bad = {"profile_id": 1, "song_id": s1, "score": 101, "pitch_score": 1, "follow_score": 1}
    assert c.post("/api/scores", json=bad).status_code == 422
    assert c.post("/api/scores", json={**bad, "score": 1, "profile_id": 99}).status_code == 404
    c.delete(f"/api/songs/{s2}")
    assert c.get("/api/scores/best?profile_id=1").json() == {s1: 80}  # cascade with the song
    c.delete(f"/api/profiles/{bob}")
    assert [r["name"] for r in c.get("/api/scores/ranking").json()] == ["Perfil 1"]
