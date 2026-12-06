"""Game-mode scores (issue #13). The browser scores in real time; the backend stores the result."""
from __future__ import annotations

import json
from typing import Any

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy import func
from sqlalchemy.orm import Session

from ..db import get_session
from ..errors import UserFacingError
from ..models import Profile, Score, Song
from ..services.profiles import resolve_profile

router = APIRouter(prefix="/scores")


class ScoreIn(BaseModel):
    profile_id: int
    song_id: str
    score: int = Field(ge=0, le=100)
    pitch_score: int = Field(ge=0, le=100)
    follow_score: int = Field(ge=0, le=100)
    pitch_shift: int = Field(default=0, ge=-12, le=12)
    details: dict[str, Any] = {}


def _out(score: Score) -> dict:
    return {
        "id": score.id, "profile_id": score.profile_id, "song_id": score.song_id, "score": score.score,
        "pitch_score": score.pitch_score, "follow_score": score.follow_score, "pitch_shift": score.pitch_shift,
        "details": json.loads(score.details_json or "{}"), "created_at": score.created_at,
    }


@router.post("", status_code=201)
def save_score(body: ScoreIn, session: Session = Depends(get_session)) -> dict:
    resolve_profile(session, body.profile_id)
    if session.get(Song, body.song_id) is None:
        raise UserFacingError("Música não encontrada.", 404)
    details = json.dumps(body.details, ensure_ascii=False)
    if len(details) > 50_000:
        raise UserFacingError("Detalhes do resultado grandes demais.")
    score = Score(
        profile_id=body.profile_id, song_id=body.song_id, score=body.score, pitch_score=body.pitch_score,
        follow_score=body.follow_score, pitch_shift=body.pitch_shift, details_json=details,
    )
    session.add(score)
    session.commit()
    return _out(score)


@router.get("")
def list_scores(
    profile_id: int | None = None, song_id: str | None = None, limit: int = 50, session: Session = Depends(get_session)
) -> list[dict]:
    """History, newest first."""
    query = session.query(Score)
    if profile_id is not None:
        query = query.filter(Score.profile_id == profile_id)
    if song_id is not None:
        query = query.filter(Score.song_id == song_id)
    return [_out(s) for s in query.order_by(Score.created_at.desc(), Score.id.desc()).limit(max(1, min(limit, 200)))]


@router.get("/best")
def best_scores(profile_id: int, session: Session = Depends(get_session)) -> dict[str, int]:
    """Best score per song for one profile: {song_id: score}."""
    rows = (
        session.query(Score.song_id, func.max(Score.score)).filter(Score.profile_id == profile_id).group_by(Score.song_id).all()
    )
    return {song_id: best for song_id, best in rows}


@router.get("/ranking")
def ranking(song_id: str | None = None, session: Session = Depends(get_session)) -> list[dict]:
    """Profiles ranked by their best score (for one song) or by average of best scores per song (overall)."""
    query = session.query(Score.profile_id, Score.song_id, func.max(Score.score)).group_by(Score.profile_id, Score.song_id)
    if song_id is not None:
        query = query.filter(Score.song_id == song_id)
    per_profile: dict[int, list[int]] = {}
    for pid, _, best in query.all():
        per_profile.setdefault(pid, []).append(best)
    names = {p.id: p for p in session.query(Profile)}
    rows = [
        {
            "profile_id": pid, "name": names[pid].name, "color": names[pid].color,
            "score": round(sum(bests) / len(bests)), "songs": len(bests),
        }
        for pid, bests in per_profile.items() if pid in names
    ]
    rows.sort(key=lambda r: (-r["score"], -r["songs"], r["name"].lower()))
    return rows
