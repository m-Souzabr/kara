import pytest
from fastapi.testclient import TestClient

from app.errors import UserFacingError
from app.main import create_app
from app.models import Song
from app.services.playlist_logic import compact_positions, validate_permutation


def test_validate_permutation_accepts_any_order():
    assert validate_permutation([1, 2, 3], [3, 1, 2]) == [3, 1, 2]


@pytest.mark.parametrize("bad", [[1, 2], [1, 2, 3, 4], [1, 1, 2], [1, 2, 9], []])
def test_validate_permutation_rejects_non_permutations(bad):
    with pytest.raises(UserFacingError):
        validate_permutation([1, 2, 3], bad)


def test_compact_positions():
    assert compact_positions([7, 3, 9]) == {7: 0, 3: 1, 9: 2}


@pytest.fixture()
def client(database):
    app = create_app()
    app.router.lifespan_context = None
    return TestClient(app)


def add_song(database, title, status="ready", duration=100.0):
    with database.session_factory()() as s:
        song = Song(youtube_id=title, youtube_url="u", title=title, artist="A", duration_sec=duration, status=status)
        s.add(song)
        s.commit()
        return song.id


def test_playlist_crud_and_duration(client, database):
    a, b = add_song(database, "a", duration=100), add_song(database, "b", duration=50)
    pid = client.post("/api/playlists", json={"name": "  Festa  "}).json()["id"]
    assert client.post("/api/playlists", json={"name": " "}).status_code == 400
    for sid in (a, b, a):  # duplicates allowed
        assert client.post(f"/api/playlists/{pid}/items", json={"song_id": sid}).status_code == 201
    detail = client.get(f"/api/playlists/{pid}").json()
    assert detail["name"] == "Festa" and detail["song_count"] == 3 and detail["total_duration_sec"] == 250
    assert [i["song"]["id"] for i in detail["items"]] == [a, b, a]
    assert client.patch(f"/api/playlists/{pid}", json={"name": "Nova"}).json()["name"] == "Nova"
    assert client.get("/api/playlists").json()[0]["song_count"] == 3
    assert client.delete(f"/api/playlists/{pid}").status_code == 204
    assert client.get(f"/api/playlists/{pid}").status_code == 404


def test_only_ready_songs_can_be_added(client, database):
    pid = client.post("/api/playlists", json={"name": "x"}).json()["id"]
    sid = add_song(database, "p", status="processing")
    assert client.post(f"/api/playlists/{pid}/items", json={"song_id": sid}).status_code == 400
    assert client.post(f"/api/playlists/{pid}/items", json={"song_id": "nope"}).status_code == 404


def test_reorder_and_remove_recompact(client, database):
    ids = [add_song(database, n) for n in "abc"]
    pid = client.post("/api/playlists", json={"name": "x"}).json()["id"]
    for sid in ids:
        client.post(f"/api/playlists/{pid}/items", json={"song_id": sid})
    items = client.get(f"/api/playlists/{pid}").json()["items"]
    item_ids = [i["id"] for i in items]

    r = client.put(f"/api/playlists/{pid}/items", json={"item_ids": item_ids[::-1]}).json()
    assert [i["song"]["id"] for i in r["items"]] == ids[::-1]
    assert client.put(f"/api/playlists/{pid}/items", json={"item_ids": item_ids[:2]}).status_code == 400

    r = client.delete(f"/api/playlists/{pid}/items/{item_ids[1]}").json()  # remove the middle one
    assert [i["position"] for i in r["items"]] == [0, 1]
    assert client.delete(f"/api/playlists/{pid}/items/{item_ids[1]}").status_code == 404


def test_deleting_song_removes_its_playlist_items(client, database):
    a, b = add_song(database, "a"), add_song(database, "b")
    pid = client.post("/api/playlists", json={"name": "x"}).json()["id"]
    for sid in (a, b):
        client.post(f"/api/playlists/{pid}/items", json={"song_id": sid})
    client.delete(f"/api/songs/{a}")
    items = client.get(f"/api/playlists/{pid}").json()["items"]
    assert [i["song"]["id"] for i in items] == [b]
    assert [i["position"] for i in items] == [0]
