from fastapi.testclient import TestClient

from app.main import create_app
from app.models import Song


def client():
    app = create_app()
    app.router.lifespan_context = None
    return TestClient(app)


def songs(database, n=2):
    ids = []
    with database.session_factory()() as s:
        for i in range(n):
            song = Song(youtube_id=f"y{i}", youtube_url="u", title=f"S{i}", artist="A", duration_sec=5, status="ready")
            s.add(song)
            s.commit()
            ids.append(song.id)
    return ids


def test_jam_flow_with_profile_and_guest(database):
    c = client()
    s1, s2 = songs(database)
    pl = c.post("/api/playlists", json={"name": "P"}).json()["id"]
    body = {
        "playlist_id": pl,
        "players": [{"profile_id": 1}, {"name": " Visita "}],
        "picks": [{"song_id": s1, "player_indexes": [0, 1]}, {"song_id": s2, "player_indexes": [1]}],
    }
    jam = c.post("/api/jams", json=body).json()
    assert [p["name"] for p in jam["players"]] == ["Perfil 1", "Visita"]
    assert jam["players"][0]["profile_id"] == 1 and jam["players"][1]["profile_id"] is None
    assert {p["song_id"]: len(p["player_ids"]) for p in jam["picks"]} == {s1: 2, s2: 1}

    state = c.get(f"/api/jams/{jam['id']}").json()
    assert state == jam


def test_jam_validation(database):
    c = client()
    (s1,) = songs(database, 1)
    assert c.post("/api/jams", json={"players": [], "picks": []}).status_code == 400
    assert c.post("/api/jams", json={"players": [{"name": " "}], "picks": []}).status_code == 400
    assert c.post("/api/jams", json={"players": [{"name": "A"}], "picks": [{"song_id": s1, "player_indexes": [3]}]}).status_code == 400
    assert c.post("/api/jams", json={"players": [{"profile_id": 99}], "picks": []}).status_code == 404
    assert c.post("/api/jams", json={"players": [{"name": "A"}], "picks": []}).status_code == 201
    assert c.get("/api/jams/999").status_code == 404
