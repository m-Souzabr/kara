import httpx
import pytest

from app.models import Song
from app.services.pipeline import Pipeline, song_dir, stems_present
from app.services.replicate_client import STEMS, ReplicateClient

MP3 = b"ID3" + b"\x00" * 64


def replicate_mock(calls):
    def handler(req):
        calls.append((req.method, req.url.path))
        path = req.url.path
        if path.endswith("/models/ryan5453/demucs"):
            return httpx.Response(200, json={"latest_version": {"id": "v1", "openapi_schema": {"components": {"schemas": {"Input": {"properties": {"format": {}}}}}}}})
        if path.endswith("/files"):
            return httpx.Response(201, json={"urls": {"get": "https://api.replicate.com/v1/files/f1"}})
        if path.endswith("/predictions") and req.method == "POST":
            return httpx.Response(201, json={"id": "pred1"})
        if "/predictions/" in path:
            return httpx.Response(200, json={"status": "succeeded", "output": {s: f"https://delivery/{s}.mp3" for s in STEMS}})
        if req.url.host == "delivery":
            return httpx.Response(200, content=MP3)
        return httpx.Response(404)

    return handler


def make_pipeline(calls, fail_download=False):
    def downloader(url, folder):
        folder.mkdir(parents=True, exist_ok=True)
        (folder / "source.mp3").write_bytes(MP3)
        calls.append(("DL", url))

    factory = lambda: ReplicateClient("tok", "ryan5453/demucs", client=httpx.Client(transport=httpx.MockTransport(replicate_mock(calls))), sleep=lambda _: None)  # noqa: E731
    p = Pipeline(replicate_factory=factory, downloader=downloader, probe=lambda p: 100.0)
    p.extra_steps = []  # lyrics/analysis steps are tested separately, never over the network
    return p


def add_song(database, **kw):
    with database.session_factory()() as s:
        song = Song(youtube_id="abc", youtube_url="https://youtu.be/abc", title="T", artist="A", duration_sec=100.0, status="processing", **kw)
        s.add(song)
        s.commit()
        return song.id


def test_full_run_produces_four_stems_and_removes_source(database):
    calls = []
    sid = add_song(database)
    make_pipeline(calls).run_song(sid)
    with database.session_factory()() as s:
        song = s.get(Song, sid)
        assert (song.status, song.step, song.replicate_prediction_id) == ("ready", None, "pred1")
    assert stems_present(song_dir(sid))
    assert not (song_dir(sid) / "source.mp3").exists()


def test_rerun_skips_finished_steps(database):
    calls = []
    sid = add_song(database)
    p = make_pipeline(calls)
    p.run_song(sid)
    n = len(calls)
    p.run_song(sid)
    assert len(calls) == n  # nothing downloaded or paid again


def test_resume_uses_existing_prediction_without_creating_new(database):
    calls = []
    sid = add_song(database, replicate_prediction_id="pred-old")
    make_pipeline(calls).run_song(sid)
    assert ("POST", "/v1/predictions") not in calls
    assert ("POST", "/v1/files") not in calls
    with database.session_factory()() as s:
        assert s.get(Song, sid).status == "ready"


def test_missing_token_marks_error_in_portuguese(database):
    def factory():
        return ReplicateClient("", "m")

    sid = add_song(database)
    p = Pipeline(replicate_factory=factory, downloader=lambda u, f: (f.mkdir(parents=True, exist_ok=True), (f / "source.mp3").write_bytes(MP3)), probe=lambda p: 100.0)
    p.extra_steps = []
    p.run_song(sid)
    with database.session_factory()() as s:
        song = s.get(Song, sid)
        assert song.status == "error"
        assert "REPLICATE_API_TOKEN" in song.error_message


def test_interrupted_songs_are_marked_on_startup(database):
    sid = add_song(database)
    Pipeline()._recover_interrupted()
    with database.session_factory()() as s:
        song = s.get(Song, sid)
        assert (song.status, song.error_message) == ("error", "Processamento interrompido")


def test_duration_mismatch_fails_but_keeps_prediction_id(database):
    calls = []
    sid = add_song(database)
    p = make_pipeline(calls)
    p._probe = lambda path: 50.0
    p.run_song(sid)
    with database.session_factory()() as s:
        song = s.get(Song, sid)
        assert song.status == "error" and "duração" in song.error_message
        assert song.replicate_prediction_id == "pred1"
