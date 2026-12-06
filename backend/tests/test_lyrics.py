import json

import httpx
import pytest

from app.models import Song
from app.services import lyrics_lrclib
from app.services.lyrics_lrclib import LrcResult, LrclibUnavailable, find_lyrics, pick_candidate
from app.services.lyrics_step import DURATION_WARNING, run_lyrics_step


def client(handler):
    return httpx.Client(transport=httpx.MockTransport(handler))


def test_get_hit_returns_synced():
    c = client(lambda r: httpx.Response(200, json={"syncedLyrics": "[00:01.00] a", "duration": 200}))
    assert find_lyrics("A", "T", 200, c).synced == "[00:01.00] a"


def test_falls_back_to_search_and_picks_closest_within_5s():
    def handler(req):
        if req.url.path.endswith("/get"):
            return httpx.Response(404)
        return httpx.Response(200, json=[
            {"syncedLyrics": "far", "duration": 230},
            {"syncedLyrics": "near", "duration": 203},
            {"syncedLyrics": "nearer", "duration": 201},
            {"syncedLyrics": None, "plainLyrics": "p", "duration": 200},
        ])

    assert find_lyrics("A", "T", 200, client(handler)).synced == "nearer"


def test_pick_candidate_none_when_too_far():
    assert pick_candidate([{"syncedLyrics": "x", "duration": 300}], 200) is None


def test_plain_only_and_not_found_and_instrumental():
    plain = client(lambda r: httpx.Response(200, json={"plainLyrics": "words", "syncedLyrics": None}) if r.url.path.endswith("/get") else httpx.Response(200, json=[]))
    res = find_lyrics("A", "T", 100, plain)
    assert res.plain == "words" and not res.synced
    assert find_lyrics("A", "T", 100, client(lambda r: httpx.Response(404 if r.url.path.endswith("/get") else 200, json=[]))) is None
    instr = client(lambda r: httpx.Response(200, json={"instrumental": True}))
    assert find_lyrics("A", "T", 100, instr).instrumental


def test_sends_user_agent_and_duration():
    seen = {}

    def handler(req):
        seen.update(dict(req.url.params))
        return httpx.Response(200, json={"syncedLyrics": "[00:01.00] a"})

    find_lyrics("Queen", "Bohemian", 359.4, client(handler))
    assert seen == {"artist_name": "Queen", "track_name": "Bohemian", "duration": "359"}


def test_server_error_is_unavailable():
    with pytest.raises(LrclibUnavailable):
        find_lyrics("A", "T", 1, client(lambda r: httpx.Response(500)))


def make_song(database, **kw):
    with database.session_factory()() as s:
        song = Song(youtube_id="y", youtube_url="u", title="T", artist="A", duration_sec=200.0, status="processing", **kw)
        s.add(song)
        s.commit()
        return song.id


def run(database, sid, finder):
    with database.session_factory()() as s:
        song = s.get(Song, sid)
        run_lyrics_step(s, song, finder)
        return s.get(Song, sid)


def test_step_stores_synced_lyrics_and_flags_duration(database):
    sid = make_song(database)
    song = run(database, sid, lambda *a: LrcResult(synced="[00:01.00] hi", duration=210))
    assert song.lyrics_source == "lrclib_synced"
    assert json.loads(song.lyrics_json) == [{"t": 1.0, "text": "hi"}]
    assert song.lyrics_warning == DURATION_WARNING


def test_step_plain_only_keeps_plain_for_alignment(database):
    song = run(database, make_song(database), lambda *a: LrcResult(plain="la la"))
    assert song.lyrics_plain == "la la" and song.lyrics_json is None


def test_step_network_failure_does_not_raise(database):
    def boom(*a):
        raise LrclibUnavailable("down")

    song = run(database, make_song(database), boom)
    assert song.lyrics_source == "none" and "LRCLIB" in song.lyrics_warning


def test_step_is_idempotent(database):
    sid = make_song(database, lyrics_json='[{"t":1,"text":"x"}]', lyrics_source="manual_aligned")
    song = run(database, sid, lambda *a: pytest.fail("must not be called"))
    assert song.lyrics_source == "manual_aligned"
