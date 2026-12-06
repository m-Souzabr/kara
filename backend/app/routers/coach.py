"""Coach (issue #15): record a take, get a diagnosis, follow the progress."""
from __future__ import annotations

import json
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Request
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from ..config import settings
from ..db import get_session
from ..errors import UserFacingError
from ..models import CoachTake, Song
from ..services.coach import takes as coach_takes
from ..services.pipeline_paths import song_dir
from ..services.profiles import resolve_profile

router = APIRouter(prefix="/coach")


def _utc(value: datetime) -> str:
    """SQLite drops the timezone: the stored value is UTC."""
    return (value if value.tzinfo else value.replace(tzinfo=timezone.utc)).isoformat()


def _summary(take: CoachTake, song: Song | None = None) -> dict:
    metrics = json.loads(take.metrics_json or "{}")
    return {
        "id": take.id, "profile_id": take.profile_id, "song_id": take.song_id,
        "song_title": song.title if song else None, "song_artist": song.artist if song else None,
        "start": take.start_s, "end": take.end_s, "pitch_shift": take.pitch_shift,
        "latency_ms": take.latency_ms, "calibrated": bool(take.calibrated),
        "status": take.status, "error": take.error, "score": take.score,
        "skills": metrics.get("skills"), "created_at": _utc(take.created_at),
    }


def _take_or_404(session: Session, take_id: int) -> CoachTake:
    take = session.get(CoachTake, take_id)
    if take is None:
        raise UserFacingError("Gravação não encontrada.", 404)
    return take


@router.post("/takes", status_code=201)
async def create_take(
    request: Request,
    profile_id: int,
    song_id: str,
    start: float,
    end: float,
    pitch_shift: int = 0,
    latency_ms: int = 0,
    calibrated: bool = False,
    session: Session = Depends(get_session),
) -> dict:
    """Body: the take as WAV (mono). `start` is the song time of its first sample, already latency-corrected."""
    resolve_profile(session, profile_id)
    song = session.get(Song, song_id)
    if song is None:
        raise UserFacingError("Música não encontrada.", 404)
    if song.status != "ready" or not (song_dir(song_id) / "vocals.mp3").exists():
        raise UserFacingError("A música ainda não está pronta.")
    if not (0 <= end - start <= (song.duration_sec or 0) + 10) or end - start < 2:
        raise UserFacingError("Gravação curta demais: cante pelo menos alguns segundos.")
    body = await request.body()
    if len(body) > coach_takes.MAX_TAKE_BYTES:
        raise UserFacingError("Gravação grande demais.", 413)
    if body[:4] != b"RIFF" or body[8:12] != b"WAVE":
        raise UserFacingError("Formato de gravação inválido (esperado WAV).")
    take = CoachTake(
        profile_id=profile_id, song_id=song_id, start_s=start, end_s=end, pitch_shift=max(-12, min(12, pitch_shift)),
        latency_ms=max(0, min(2000, latency_ms)), calibrated=int(calibrated),
    )
    session.add(take)
    session.commit()
    settings.coach_dir.mkdir(parents=True, exist_ok=True)
    coach_takes.audio_path(take.id).write_bytes(body)
    coach_takes.enqueue(take.id)
    return _summary(take, song)


@router.get("/takes")
def list_takes(profile_id: int, song_id: str | None = None, limit: int = 100, session: Session = Depends(get_session)) -> list[dict]:
    """Newest first."""
    query = session.query(CoachTake, Song).join(Song, Song.id == CoachTake.song_id).filter(CoachTake.profile_id == profile_id)
    if song_id is not None:
        query = query.filter(CoachTake.song_id == song_id)
    rows = query.order_by(CoachTake.created_at.desc(), CoachTake.id.desc()).limit(max(1, min(limit, 500)))
    return [_summary(take, song) for take, song in rows]


@router.get("/takes/{take_id}")
def read_take(take_id: int, session: Session = Depends(get_session)) -> dict:
    take = _take_or_404(session, take_id)
    out = _summary(take, session.get(Song, take.song_id))
    out["metrics"] = json.loads(take.metrics_json or "{}")
    path = coach_takes.curves_path(take.id)
    out.update(json.loads(path.read_text()) if take.status == "ready" and path.exists() else {"curves": None, "notes": [], "frame_s": None})
    return out


@router.get("/takes/{take_id}/audio")
def take_audio(take_id: int, session: Session = Depends(get_session)) -> FileResponse:
    take = _take_or_404(session, take_id)
    path = coach_takes.audio_path(take.id)
    if not path.exists():
        raise UserFacingError("Áudio da gravação não encontrado.", 404)
    return FileResponse(path, media_type="audio/wav")


@router.delete("/takes/{take_id}", status_code=204)
def delete_take(take_id: int, session: Session = Depends(get_session)) -> None:
    take = _take_or_404(session, take_id)
    session.delete(take)
    session.commit()
    coach_takes.delete_files(take_id)
