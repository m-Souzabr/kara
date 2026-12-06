import numpy as np
import soundfile as sf
from fastapi.testclient import TestClient

from app.main import create_app
from app.models import Song, VoiceProfile
from app.services.analyze_step import needs_analysis, run_analyzing_step
from app.services.pipeline_paths import song_dir
from app.services.pitch_analysis import PitchRange

SR = 22050


def make_song(database):
    with database.session_factory()() as s:
        song = Song(youtube_id="y", youtube_url="u", title="T", artist="A", duration_sec=6.0, status="ready")
        s.add(song)
        s.commit()
        song_dir(song.id).mkdir(parents=True, exist_ok=True)
        return song.id


def test_step_stores_values(database):
    sid = make_song(database)
    with database.session_factory()() as s:
        song = s.get(Song, sid)
        assert needs_analysis(song)
        run_analyzing_step(s, song, analyze=lambda p: PitchRange(55.0, 67.0, 60.0), key=lambda b, o: "Fá# menor")
        assert (song.pitch_low_midi, song.pitch_high_midi, song.pitch_median_midi, song.detected_key) == (55.0, 67.0, 60.0, "Fá# menor")
        assert not needs_analysis(song)


def test_step_never_raises_and_leaves_nulls(database):
    sid = make_song(database)

    def boom(*a):
        raise RuntimeError("librosa exploded")

    with database.session_factory()() as s:
        song = s.get(Song, sid)
        run_analyzing_step(s, song, analyze=boom, key=boom)
        assert song.pitch_low_midi is None and song.detected_key is None


def test_step_instrumental_leaves_range_null(database):
    sid = make_song(database)
    with database.session_factory()() as s:
        song = s.get(Song, sid)
        run_analyzing_step(s, song, analyze=lambda p: None, key=lambda b, o: "Dó maior")
        assert song.pitch_median_midi is None and song.detected_key == "Dó maior"


def test_reanalyze_and_match_endpoints(database):
    sid = make_song(database)
    folder = song_dir(sid)
    t = np.arange(SR * 5) / SR
    for stem in ("vocals", "bass", "other"):
        sf.write(folder / f"{stem}.mp3", (0.5 * np.sin(2 * np.pi * 220 * t)), SR, format="WAV")  # WAV bytes are enough for librosa
    app = create_app()
    app.router.lifespan_context = None
    client = TestClient(app)

    detail = client.post(f"/api/songs/{sid}/reanalyze").json()
    assert round(detail["pitch_median_midi"]) == 57  # 220 Hz = A3

    assert client.get(f"/api/songs/{sid}/match").json() == {"verdict": "unknown", "reason": "no_voice_profile"}
    with database.session_factory()() as s:
        s.add(VoiceProfile(profile_id=1, low_midi=60, high_midi=72))
        s.commit()
    m = client.get(f"/api/songs/{sid}/match").json()
    assert m["verdict"] == "shift" and m["suggested_shift"] == 3  # 57 -> 60
    assert client.get("/api/songs").json()[0]["match"]["verdict"] == "shift"


def test_voice_profile_endpoints(database):
    app = create_app()
    app.router.lifespan_context = None
    c = TestClient(app)
    assert c.get("/api/voice-profile").json() == {"low_midi": None, "high_midi": None}
    assert c.put("/api/voice-profile", json={"low_midi": 40.4, "high_midi": 57.6}).json() == {"low_midi": 40, "high_midi": 58}
    assert c.get("/api/voice-profile").json()["high_midi"] == 58
    assert c.put("/api/voice-profile", json={"low_midi": 60, "high_midi": 50}).status_code == 400
