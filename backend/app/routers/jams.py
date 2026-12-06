"""Jam sessions (issue #14). Several players take turns on a playlist; each song is sung by the players who picked it."""
from __future__ import annotations

import json
import re
from typing import Any

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..db import get_session
from ..errors import UserFacingError
from ..models import Jam, JamPick, JamPlayer, JamResult, Playlist, Profile, Score, Song

router = APIRouter(prefix="/jams")
_COLOR = re.compile(r"^#[0-9a-fA-F]{6}$")
PALETTE = ["#8b5cf6", "#ec4899", "#f59e0b", "#22c55e", "#06b6d4", "#ef4444"]


class PlayerIn(BaseModel):
    name: str = ""
    color: str | None = None
    profile_id: int | None = None  # a profile, or just a guest name


class PickIn(BaseModel):
    song_id: str
    player_indexes: list[int]


class JamIn(BaseModel):
    playlist_id: int | None = None
    players: list[PlayerIn]
    picks: list[PickIn]


class ResultIn(BaseModel):
    song_id: str
    score: int = Field(ge=0, le=100)
    pitch_score: int = Field(ge=0, le=100)
    follow_score: int = Field(ge=0, le=100)
    pitch_shift: int = Field(default=0, ge=-12, le=12)
    details: dict[str, Any] = {}


def _jam_or_404(session: Session, jam_id: int) -> Jam:
    jam = session.get(Jam, jam_id)
    if jam is None:
        raise UserFacingError("Jam não encontrada.", 404)
    return jam


def _out(session: Session, jam: Jam) -> dict:
    players = session.query(JamPlayer).filter(JamPlayer.jam_id == jam.id).order_by(JamPlayer.id).all()
    picks: dict[str, list[int]] = {}
    for p in session.query(JamPick).filter(JamPick.jam_id == jam.id).order_by(JamPick.id):
        picks.setdefault(p.song_id, []).append(p.player_id)
    return {
        "id": jam.id,
        "playlist_id": jam.playlist_id,
        "players": [{"id": p.id, "name": p.name, "color": p.color, "profile_id": p.profile_id} for p in players],
        "picks": [{"song_id": s, "player_ids": ids} for s, ids in picks.items()],
    }


@router.post("", status_code=201)
def create_jam(body: JamIn, session: Session = Depends(get_session)) -> dict:
    if not body.players:
        raise UserFacingError("Adicione pelo menos um jogador.")
    if body.playlist_id is not None and session.get(Playlist, body.playlist_id) is None:
        raise UserFacingError("Playlist não encontrada.", 404)
    jam = Jam(playlist_id=body.playlist_id)
    session.add(jam)
    session.flush()
    players: list[JamPlayer] = []
    for i, data in enumerate(body.players):
        profile = session.get(Profile, data.profile_id) if data.profile_id is not None else None
        if data.profile_id is not None and profile is None:
            raise UserFacingError("Perfil não encontrado.", 404)
        name = (data.name or (profile.name if profile else "")).strip()
        if not name:
            raise UserFacingError("Informe o nome do jogador.")
        color = data.color if data.color and _COLOR.match(data.color) else (profile.color if profile else PALETTE[i % len(PALETTE)])
        player = JamPlayer(jam_id=jam.id, profile_id=profile.id if profile else None, name=name[:40], color=color)
        session.add(player)
        players.append(player)
    session.flush()
    for pick in body.picks:
        if session.get(Song, pick.song_id) is None:
            raise UserFacingError("Música não encontrada.", 404)
        for index in dict.fromkeys(pick.player_indexes):
            if not 0 <= index < len(players):
                raise UserFacingError("Jogador inválido.")
            session.add(JamPick(jam_id=jam.id, song_id=pick.song_id, player_id=players[index].id))
    session.commit()
    return _out(session, jam)


@router.get("/{jam_id}")
def read_jam(jam_id: int, session: Session = Depends(get_session)) -> dict:
    jam = _jam_or_404(session, jam_id)
    out = _out(session, jam)
    results = session.query(JamResult).filter(JamResult.jam_id == jam_id).order_by(JamResult.id).all()
    out["results"] = [
        {"song_id": r.song_id, "player_id": r.player_id, "score": r.score, "pitch_score": r.pitch_score, "follow_score": r.follow_score}
        for r in results
    ]
    by_player: dict[int, list[int]] = {}
    for r in results:
        by_player.setdefault(r.player_id, []).append(r.score)
    standings = [
        {**p, "score": round(sum(by_player[p["id"]]) / len(by_player[p["id"]])), "songs": len(by_player[p["id"]])}
        for p in out["players"] if p["id"] in by_player
    ]
    standings.sort(key=lambda s: (-s["score"], -s["songs"], s["name"].lower()))
    out["standings"] = standings
    return out


@router.post("/{jam_id}/results", status_code=201)
def save_result(jam_id: int, body: ResultIn, session: Session = Depends(get_session)) -> dict:
    """One score for a song, recorded for every player who picked it (profiles also get a normal score)."""
    _jam_or_404(session, jam_id)
    picks = session.query(JamPick).filter(JamPick.jam_id == jam_id, JamPick.song_id == body.song_id).all()
    if not picks:
        raise UserFacingError("Ninguém escolheu esta música.")
    details = json.dumps(body.details, ensure_ascii=False)
    if len(details) > 50_000:
        raise UserFacingError("Detalhes do resultado grandes demais.")
    # Replaying a song in the same jam replaces the earlier result.
    session.query(JamResult).filter(JamResult.jam_id == jam_id, JamResult.song_id == body.song_id).delete()
    for pick in picks:
        player = session.get(JamPlayer, pick.player_id)
        session.add(JamResult(
            jam_id=jam_id, song_id=body.song_id, player_id=pick.player_id, score=body.score,
            pitch_score=body.pitch_score, follow_score=body.follow_score,
        ))
        if player is not None and player.profile_id is not None:
            session.add(Score(
                profile_id=player.profile_id, song_id=body.song_id, score=body.score, pitch_score=body.pitch_score,
                follow_score=body.follow_score, pitch_shift=body.pitch_shift, details_json=details,
            ))
    session.commit()
    return {"saved": len(picks)}
