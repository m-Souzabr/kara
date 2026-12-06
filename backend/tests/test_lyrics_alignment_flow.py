import json

import pytest
from fastapi.testclient import TestClient

from app.errors import UserFacingError
from app.main import create_app
from app.models import Song
from app.services import lyrics_step, whisper_client
from app.services.lyrics_align import Word
from app.services.pipeline import song_dir

PLAIN = "Hello world\nSecond line here"
WORDS = [Word("hello", 5, 5.4), Word("world", 5.5, 5.9), Word("second", 9, 9.4), Word("line", 9.5, 9.8), Word("here", 9.9, 10.2)]


def make_song(database, **kw):
    with database.session_factory()() as s:
        song = Song(youtube_id="y", youtube_url="u", title="T", artist="A", duration_sec=60.0, status="ready", **kw)
        s.add(song)
        s.commit()
        song_dir(song.id).mkdir(parents=True, exist_ok=True)
        return song.id


def fake_transcriber(calls):
    def fn(path, language, duration):
        calls.append((path.name, language))
        return WORDS

    return fn


def test_aligning_step_uses_plain_lyrics_and_caches_words(database):
    sid = make_song(database, lyrics_plain=PLAIN, language="en")
    calls = []
    with database.session_factory()() as s:
        song = s.get(Song, sid)
        lyrics_step.run_aligning_step(s, song, fake_transcriber(calls))
        assert song.lyrics_source == "lrclib_plain_aligned"
        assert [l["t"] for l in json.loads(song.lyrics_json)] == [5, 9]
        assert song.lyrics_warning is None
    assert calls == [("vocals.mp3", "en")]
    assert whisper_client.load_cached_words(song_dir(sid)) == WORDS


def test_cached_words_avoid_second_transcription(database):
    sid = make_song(database, lyrics_plain=PLAIN)
    whisper_client.save_cached_words(song_dir(sid), WORDS)
    with database.session_factory()() as s:
        lyrics_step.align_plain_lyrics(s, s.get(Song, sid), "manual_aligned", lambda *a: pytest.fail("paid twice"))


def test_aligning_step_swallows_api_errors(database):
    sid = make_song(database, lyrics_plain=PLAIN)

    def boom(*a):
        raise UserFacingError("Configure OPENAI_API_KEY no arquivo .env")

    with database.session_factory()() as s:
        song = s.get(Song, sid)
        lyrics_step.run_aligning_step(s, song, boom)
        assert song.lyrics_json is None and "OPENAI_API_KEY" in song.lyrics_warning


def test_aligning_step_skipped_without_plain_lyrics(database):
    sid = make_song(database)
    with database.session_factory()() as s:
        song = s.get(Song, sid)
        assert not lyrics_step.needs_alignment(song)
        lyrics_step.run_aligning_step(s, song, lambda *a: pytest.fail("not needed"))


def test_weak_coverage_warning(database):
    sid = make_song(database, lyrics_plain="totally unrelated words in this lyric text")
    with database.session_factory()() as s:
        lyrics_step.align_plain_lyrics(s, s.get(Song, sid), "manual_aligned", fake_transcriber([]))
        assert "fraco" in s.get(Song, sid).lyrics_warning


def test_transcribe_as_lyrics(database):
    sid = make_song(database)
    with database.session_factory()() as s:
        song = s.get(Song, sid)
        lyrics_step.transcribe_as_lyrics(s, song, fake_transcriber([]))
        assert song.lyrics_source == "whisper_only"
        assert "transcrição automática" in song.lyrics_warning
        assert json.loads(song.lyrics_json)[0]["text"] == "hello world"


@pytest.fixture()
def client(database):
    app = create_app()
    app.router.lifespan_context = None
    return TestClient(app)


def test_paste_endpoint_aligns_and_keeps_text_when_openai_missing(client, database):
    sid = make_song(database)
    r = client.post(f"/api/songs/{sid}/lyrics", json={"text": PLAIN})
    assert r.status_code == 400 and "OPENAI_API_KEY" in r.json()["detail"]
    assert client.get(f"/api/songs/{sid}").json()["has_plain_lyrics"] is True
    assert client.post(f"/api/songs/{sid}/lyrics", json={"text": "  "}).status_code == 400


def test_transcribe_endpoint_requires_key(client, database):
    sid = make_song(database)
    assert "OPENAI_API_KEY" in client.post(f"/api/songs/{sid}/lyrics/transcribe").json()["detail"]


def test_split_audio_offsets_and_chunk_transcription(tmp_path):
    big = tmp_path / "big.mp3"
    big.write_bytes(b"x" * (whisper_client.MAX_UPLOAD_BYTES + 1))
    seen = []

    class FakeClient:
        class audio:  # noqa: N801
            class transcriptions:  # noqa: N801
                @staticmethod
                def create(file, **kw):
                    seen.append(kw)
                    return type("R", (), {"words": [type("W", (), {"word": "hi", "start": 1.0, "end": 1.5})()]})()

    chunk = tmp_path / "c.mp3"
    chunk.write_bytes(b"x")
    words = whisper_client.transcribe_words(
        tmp_path / "v.mp3", "pt", 1300, client_factory=lambda: FakeClient,
        prepare=lambda src, work: big, split=lambda src, work, dur: [(chunk, 0.0), (chunk, 600.0), (chunk, 1200.0)],
    )
    assert [w.start for w in words] == [1.0, 601.0, 1201.0]
    assert seen[0] == {"model": "whisper-1", "response_format": "verbose_json", "timestamp_granularities": ["word"], "language": "pt"}
