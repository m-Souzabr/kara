import json

import pytest
import torch
from fastapi.testclient import TestClient

from app.main import create_app
from app.models import Song
from app.services import forced_align as fa
from app.services import sync_step
from app.services.pipeline import pipeline
from app.services.pipeline_paths import song_dir


@pytest.fixture(autouse=True)
def dictionary(monkeypatch):
    from torchaudio.pipelines import MMS_FA

    monkeypatch.setattr(fa, "_dictionary", MMS_FA.get_dict(star="*"))  # no model download in tests


def emission_for(events: list[tuple[float, str]], seconds: float):
    """Synthetic log-probabilities: blank everywhere, letter `ch` dominant at time t."""
    d = fa._dictionary
    frames = int(seconds / fa.FRAME_S)
    em = torch.full((frames, len(d)), -20.0)
    em[:, 0] = 0.0
    for t, ch in events:
        f = int(round(t / fa.FRAME_S))
        em[f, :] = -20.0
        em[f, d[ch]] = 0.0
    return em


def sung(text: str, start: float, step: float = 0.1) -> list[tuple[float, str]]:
    letters = [fa.letter_key(c) for c in text if fa.letter_key(c)]
    return [(start + i * step, ch) for i, ch in enumerate(letters)]


def test_letter_key_strips_accents_and_ignores_punctuation():
    assert [fa.letter_key(c) for c in "Ãé,ç'2"] == ["a", "e", None, "c", "'", None]


def test_letters_and_words_get_their_times():
    lines = [{"t": 1.0, "text": "olá mar"}, {"t": 4.0, "text": "sol"}]
    em = emission_for(sung("olamar", 1.2) + sung("sol", 4.3), 8)
    out = fa.align(lines, em)
    first = out[0]
    assert first["s"] == pytest.approx(1.2, abs=0.03)
    assert [round(c[0], 2) for c in first["words"][0]["c"]] == [1.2, 1.3, 1.4]
    assert first["words"][1]["s"] == pytest.approx(1.5, abs=0.03)
    assert out[1]["s"] == pytest.approx(4.3, abs=0.03)
    assert first["conf"] > 0.9


def test_punctuation_has_no_time_and_untimed_words_borrow_neighbours():
    lines = [{"t": 0.5, "text": "ai, 2 vezes"}]
    out = fa.align(lines, emission_for(sung("aivezes", 0.6), 4))[0]
    assert out["words"][0]["c"][2] is None  # the comma
    assert out["words"][1]["s"] is not None  # "2" sits between "ai," and "vezes"
    assert out["words"][0]["e"] <= out["words"][1]["s"] <= out["words"][2]["s"]


def test_blank_lines_stay_none_and_follow_drift():
    # The recording is 3 s later than the LRC timestamps: alignment follows the audio.
    lines = [{"t": 1.0, "text": "um"}, {"t": 3.0, "text": ""}, {"t": 5.0, "text": "dois"}]
    out = fa.align(lines, emission_for(sung("um", 4.0) + sung("dois", 8.0), 12))
    assert out[1] is None
    assert out[0]["s"] == pytest.approx(4.0, abs=0.03) and out[2]["s"] == pytest.approx(8.0, abs=0.03)


def test_keep_consistent_drops_out_of_order_and_stretched_lines():
    line = lambda s, e, conf=0.9: {"s": s, "e": e, "conf": conf, "words": []}  # noqa: E731
    lines = [{"t": 0, "text": "a"}, {"t": 2, "text": "b"}, {"t": 4, "text": "c"}, {"t": 6, "text": "d"}, {"t": 8, "text": "e"}]
    result = [line(0, 1.5), line(0.5, 1.0), line(4, 20), line(6, 7, conf=0.01), line(8, 9)]
    kept = fa._keep_consistent(lines, result)
    assert [k is not None for k in kept] == [True, False, False, False, True]


def make_song(database, lyrics):
    with database.session_factory()() as s:
        song = Song(youtube_id="y", youtube_url="u", title="T", artist="A", duration_sec=6, status="ready",
                    lyrics_json=json.dumps(lyrics), lyrics_source="lrclib_synced")
        s.add(song)
        s.commit()
        song_dir(song.id).mkdir(parents=True, exist_ok=True)
        return song.id


def client():
    app = create_app()
    app.router.lifespan_context = None
    return TestClient(app)


def test_sync_step_saves_and_detects_stale_lyrics(database):
    lyrics = [{"t": 1.0, "text": "olá"}]
    sid = make_song(database, lyrics)
    fake = {"version": fa.VERSION, "lines": [{"s": 1.1, "e": 1.5, "conf": 0.9, "words": []}]}
    with database.session_factory()() as s:
        song = s.get(Song, sid)
        assert sync_step.needs_sync(song)
        sync_step.run_syncing_step(s, song, aligner=lambda path, lines: dict(fake))
        assert not sync_step.needs_sync(song)
        assert sync_step.current_alignment(song) == fake["lines"]
        song.lyrics_json = json.dumps([{"t": 1.0, "text": "outra"}])
        assert sync_step.current_alignment(song) is None  # lyrics changed since the sync


def test_sync_step_never_fails_the_song(database):
    sid = make_song(database, [{"t": 1.0, "text": "olá"}])

    def boom(*_):
        raise RuntimeError("model exploded")

    with database.session_factory()() as s:
        sync_step.run_syncing_step(s, s.get(Song, sid), aligner=boom)
        assert sync_step.needs_sync(s.get(Song, sid))


def test_timing_and_sync_endpoints(database):
    sid = make_song(database, [{"t": 1.0, "text": "olá"}])
    c = client()
    timing = c.get(f"/api/songs/{sid}/timing").json()
    assert timing["align"] is None and timing["sync_pending"] is False
    try:
        assert c.post(f"/api/songs/{sid}/sync").json()["sync_pending"] is True
        assert pipeline.enqueue_sync(sid) is False  # not queued twice
    finally:
        pipeline.sync_pending.discard(sid)
    fa.save(song_dir(sid), {"version": fa.VERSION, "lyrics": ["olá"], "lines": [{"s": 1.1, "e": 1.5, "conf": 0.9, "words": []}]})
    assert c.get(f"/api/songs/{sid}/timing").json()["align"][0]["s"] == 1.1
