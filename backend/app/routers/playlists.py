from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from .. import schemas
from ..db import get_session
from ..errors import UserFacingError
from ..models import Playlist, PlaylistItem, Song
from ..services.playlist_logic import compact_positions, validate_permutation

router = APIRouter(prefix="/playlists")


class NameIn(BaseModel):
    name: str


class AddItemIn(BaseModel):
    song_id: str


class ReorderIn(BaseModel):
    item_ids: list[int]


def _get(session: Session, playlist_id: int) -> Playlist:
    pl = session.get(Playlist, playlist_id)
    if pl is None:
        raise HTTPException(404, "Playlist não encontrada.")
    return pl


def _items(session: Session, playlist_id: int) -> list[PlaylistItem]:
    return session.query(PlaylistItem).filter(PlaylistItem.playlist_id == playlist_id).order_by(PlaylistItem.position).all()


def _summary(session: Session, pl: Playlist) -> dict:
    items = _items(session, pl.id)
    songs = {s.id: s for s in session.query(Song).filter(Song.id.in_([i.song_id for i in items])).all()} if items else {}
    return {
        "id": pl.id,
        "name": pl.name,
        "song_count": len(items),
        "total_duration_sec": sum(songs[i.song_id].duration_sec for i in items if i.song_id in songs),
    }


def _detail(session: Session, pl: Playlist) -> dict:
    items = _items(session, pl.id)
    songs = {s.id: s for s in session.query(Song).filter(Song.id.in_([i.song_id for i in items])).all()} if items else {}
    out = _summary(session, pl)
    out["items"] = [
        {"id": i.id, "position": i.position, "song": schemas.song_out(songs[i.song_id]).model_dump(mode="json")}
        for i in items
        if i.song_id in songs
    ]
    return out


def _clean_name(name: str) -> str:
    name = name.strip()
    if not name:
        raise UserFacingError("Informe um nome para a playlist.")
    return name[:100]


@router.get("")
def list_playlists(session: Session = Depends(get_session)) -> list[dict]:
    return [_summary(session, p) for p in session.query(Playlist).order_by(Playlist.created_at.desc(), Playlist.id.desc())]


@router.post("", status_code=201)
def create_playlist(body: NameIn, session: Session = Depends(get_session)) -> dict:
    pl = Playlist(name=_clean_name(body.name))
    session.add(pl)
    session.commit()
    return _summary(session, pl)


@router.get("/{playlist_id}")
def get_playlist(playlist_id: int, session: Session = Depends(get_session)) -> dict:
    return _detail(session, _get(session, playlist_id))


@router.patch("/{playlist_id}")
def rename_playlist(playlist_id: int, body: NameIn, session: Session = Depends(get_session)) -> dict:
    pl = _get(session, playlist_id)
    pl.name = _clean_name(body.name)
    session.commit()
    return _summary(session, pl)


@router.delete("/{playlist_id}", status_code=204)
def delete_playlist(playlist_id: int, session: Session = Depends(get_session)) -> None:
    pl = _get(session, playlist_id)
    session.query(PlaylistItem).filter(PlaylistItem.playlist_id == pl.id).delete()
    session.delete(pl)
    session.commit()


@router.post("/{playlist_id}/items", status_code=201)
def add_item(playlist_id: int, body: AddItemIn, session: Session = Depends(get_session)) -> dict:
    pl = _get(session, playlist_id)
    song = session.get(Song, body.song_id)
    if song is None:
        raise HTTPException(404, "Música não encontrada.")
    if song.status != "ready":
        raise UserFacingError("Só músicas prontas podem entrar na playlist.")
    position = len(_items(session, pl.id))  # the same song may appear more than once
    session.add(PlaylistItem(playlist_id=pl.id, song_id=song.id, position=position))
    session.commit()
    return _detail(session, pl)


@router.put("/{playlist_id}/items")
def reorder_items(playlist_id: int, body: ReorderIn, session: Session = Depends(get_session)) -> dict:
    pl = _get(session, playlist_id)
    items = _items(session, pl.id)
    order = validate_permutation([i.id for i in items], body.item_ids)
    positions = compact_positions(order)
    for item in items:
        item.position = positions[item.id]
    session.commit()
    return _detail(session, pl)


@router.delete("/{playlist_id}/items/{item_id}")
def remove_item(playlist_id: int, item_id: int, session: Session = Depends(get_session)) -> dict:
    pl = _get(session, playlist_id)
    items = _items(session, pl.id)
    if item_id not in {i.id for i in items}:
        raise HTTPException(404, "Item não encontrado na playlist.")
    session.query(PlaylistItem).filter(PlaylistItem.id == item_id).delete()
    remaining = [i.id for i in items if i.id != item_id]
    positions = compact_positions(remaining)
    for item in items:
        if item.id in positions:
            item.position = positions[item.id]
    session.commit()
    return _detail(session, pl)
