"""Jam sessions (issue #14). Several players take turns on a playlist; each song is sung by the players who picked it."""
from __future__ import annotations

import re

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy.orm import Session

from ..db import get_session
from ..errors import UserFacingError
from ..models import Jam, JamPick, JamPlayer, Playlist, Profile, Song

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
    return _out(session, _jam_or_404(session, jam_id))
