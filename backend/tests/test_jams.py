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

    def result(song, score):
        return c.post(f"/api/jams/{jam['id']}/results", json={"song_id": song, "score": score, "pitch_score": score, "follow_score": score})

    assert result(s1, 80).json() == {"saved": 2}
    assert result(s1, 90).status_code == 201  # replay replaces
    assert result(s2, 50).status_code == 201
    state = c.get(f"/api/jams/{jam['id']}").json()
    assert len(state["results"]) == 3
    assert [(s["name"], s["score"]) for s in state["standings"]] == [("Perfil 1", 90), ("Visita", 70)]
    # profile got normal scores (two plays), guest did not
    assert [x["score"] for x in c.get("/api/scores?profile_id=1").json()] == [90, 80]


def test_jam_validation(database):
    c = client()
    (s1,) = songs(database, 1)
    assert c.post("/api/jams", json={"players": [], "picks": []}).status_code == 400
    assert c.post("/api/jams", json={"players": [{"name": " "}], "picks": []}).status_code == 400
    assert c.post("/api/jams", json={"players": [{"name": "A"}], "picks": [{"song_id": s1, "player_indexes": [3]}]}).status_code == 400
    assert c.post("/api/jams", json={"players": [{"profile_id": 99}], "picks": []}).status_code == 404
    jam = c.post("/api/jams", json={"players": [{"name": "A"}], "picks": []}).json()
    bad = {"song_id": s1, "score": 1, "pitch_score": 1, "follow_score": 1}
    assert c.post(f"/api/jams/{jam['id']}/results", json=bad).status_code == 400  # nobody picked it
    assert c.get("/api/jams/999").status_code == 404
