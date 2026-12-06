"""Coach (issue #15): record a take, get a diagnosis, follow the progress."""
from __future__ import annotations

import json
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..config import settings
from ..db import get_session
from ..errors import UserFacingError
from ..models import CoachExerciseRun, CoachTake, Song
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
        "latency_ms": take.latency_ms, "calibrated": bool(take.calibrated), "speed": take.speed or 1.0,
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
    speed: float = 1.0,
    session: Session = Depends(get_session),
) -> dict:
    """Body: the take as WAV (mono). `start` is the song time of its first sample, already latency-corrected;
    `end` is the song time of its last one (at `speed` < 1 the recording is longer than end - start)."""
    resolve_profile(session, profile_id)
    song = session.get(Song, song_id)
    if song is None:
        raise UserFacingError("Música não encontrada.", 404)
    if song.status != "ready" or not (song_dir(song_id) / "vocals.mp3").exists():
        raise UserFacingError("A música ainda não está pronta.")
    if not 0.5 <= speed <= 1.5:
        raise UserFacingError("Velocidade inválida.")
    if not (0 <= end - start <= (song.duration_sec or 0) + 10) or end - start < 2:
        raise UserFacingError("Gravação curta demais: cante pelo menos alguns segundos.")
    body = await request.body()
    if len(body) > coach_takes.MAX_TAKE_BYTES:
        raise UserFacingError("Gravação grande demais.", 413)
    if body[:4] != b"RIFF" or body[8:12] != b"WAVE":
        raise UserFacingError("Formato de gravação inválido (esperado WAV).")
    take = CoachTake(
        profile_id=profile_id, song_id=song_id, start_s=start, end_s=end, pitch_shift=max(-12, min(12, pitch_shift)),
        latency_ms=max(0, min(2000, latency_ms)), calibrated=int(calibrated), speed=speed,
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


class ExerciseIn(BaseModel):
    profile_id: int
    song_id: str | None = None
    kind: str = Field(min_length=1, max_length=40)
    level: int = Field(default=1, ge=1, le=10)
    score: int = Field(ge=0, le=100)
    passed: bool = False
    details: dict = {}


def _exercise_out(run: CoachExerciseRun) -> dict:
    return {
        "id": run.id, "profile_id": run.profile_id, "song_id": run.song_id, "kind": run.kind, "level": run.level,
        "score": run.score, "passed": bool(run.passed), "details": json.loads(run.details_json or "{}"),
        "created_at": _utc(run.created_at),
    }


@router.post("/exercises", status_code=201)
def save_exercise(body: ExerciseIn, session: Session = Depends(get_session)) -> dict:
    resolve_profile(session, body.profile_id)
    if body.song_id is not None and session.get(Song, body.song_id) is None:
        raise UserFacingError("Música não encontrada.", 404)
    details = json.dumps(body.details, ensure_ascii=False)
    if len(details) > 20_000:
        raise UserFacingError("Detalhes do exercício grandes demais.")
    run = CoachExerciseRun(
        profile_id=body.profile_id, song_id=body.song_id, kind=body.kind, level=body.level,
        score=body.score, passed=int(body.passed), details_json=details,
    )
    session.add(run)
    session.commit()
    return _exercise_out(run)


@router.get("/exercises")
def list_exercises(profile_id: int, kind: str | None = None, limit: int = 100, session: Session = Depends(get_session)) -> list[dict]:
    """Newest first."""
    query = session.query(CoachExerciseRun).filter(CoachExerciseRun.profile_id == profile_id)
    if kind is not None:
        query = query.filter(CoachExerciseRun.kind == kind)
    rows = query.order_by(CoachExerciseRun.created_at.desc(), CoachExerciseRun.id.desc()).limit(max(1, min(limit, 500)))
    return [_exercise_out(r) for r in rows]


def _as_utc(value: datetime) -> datetime:
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


def _take_rows(session: Session, profile_id: int, song_id: str | None = None) -> list[dict]:
    query = (
        session.query(CoachTake, Song).join(Song, Song.id == CoachTake.song_id)
        .filter(CoachTake.profile_id == profile_id, CoachTake.status == "ready")
    )
    if song_id is not None:
        query = query.filter(CoachTake.song_id == song_id)
    rows = []
    for take, song in query.order_by(CoachTake.created_at, CoachTake.id):
        m = json.loads(take.metrics_json or "{}")
        rows.append({
            "id": take.id, "song_id": take.song_id, "song_title": song.title, "at": _as_utc(take.created_at),
            "start": take.start_s, "end": take.end_s, "speed": take.speed or 1.0, "score": take.score,
            "skills": m.get("skills"), "problems": m.get("problems", []), "phrases": m.get("phrases", []),
        })
    return rows


@router.get("/progress")
def progress(profile_id: int, session: Session = Depends(get_session)) -> dict:
    """Skills over time, this week vs the previous one, records per song, exercise levels."""
    from ..services.coach import progress as coach_progress

    resolve_profile(session, profile_id)
    runs = [
        {"kind": r.kind, "level": r.level, "score": r.score, "passed": bool(r.passed), "at": _as_utc(r.created_at)}
        for r in session.query(CoachExerciseRun).filter(CoachExerciseRun.profile_id == profile_id).order_by(CoachExerciseRun.created_at, CoachExerciseRun.id)
    ]
    return coach_progress.summary(_take_rows(session, profile_id), runs, datetime.now(timezone.utc))


@router.get("/songs/{song_id}/phrases")
def phrases(song_id: str, profile_id: int, session: Session = Depends(get_session)) -> dict:
    """History of every phrase of a song: scores over time, first and best take (for before/after and the ghost)."""
    from ..services.coach import progress as coach_progress

    return coach_progress.phrase_history(_take_rows(session, profile_id, song_id))


@router.get("/plan")
def plan(profile_id: int, minutes: int = 15, session: Session = Depends(get_session)) -> dict:
    """Today's plan: warm-up, the exercise for this week's main problem, the phrases due for review."""
    from ..services.coach import plan as coach_plan
    from ..services.coach import progress as coach_progress

    resolve_profile(session, profile_id)
    now = datetime.now(timezone.utc)
    takes = _take_rows(session, profile_id)
    runs = [
        {"kind": r.kind, "level": r.level, "score": r.score, "passed": bool(r.passed), "at": _as_utc(r.created_at)}
        for r in session.query(CoachExerciseRun).filter(CoachExerciseRun.profile_id == profile_id).order_by(CoachExerciseRun.created_at, CoachExerciseRun.id)
    ]
    summary = coach_progress.summary(takes, runs, now)
    return coach_plan.daily_plan(takes, runs, summary["week"]["focus"], summary["plateau"], minutes, now)


@router.post("/takes/{take_id}/advice")
def take_advice(take_id: int, refresh: bool = False, session: Session = Depends(get_session)) -> dict:
    """Feedback written by Claude from the numbers of the diagnosis (optional: needs ANTHROPIC_API_KEY)."""
    from ..services.coach import advice

    take = _take_or_404(session, take_id)
    if take.status != "ready":
        raise UserFacingError("A gravação ainda não foi analisada.")
    metrics = json.loads(take.metrics_json or "{}")
    if metrics.get("advice") and not refresh:
        return metrics["advice"]
    if not advice.configured():
        raise UserFacingError("Conselhos por IA desligados: configure ANTHROPIC_API_KEY no arquivo .env.", 400)
    song = session.get(Song, take.song_id)
    history = [
        t.score for t in session.query(CoachTake)
        .filter(CoachTake.profile_id == take.profile_id, CoachTake.song_id == take.song_id, CoachTake.status == "ready", CoachTake.id <= take.id)
        .order_by(CoachTake.created_at, CoachTake.id) if t.score is not None
    ]
    try:
        result = advice.ask_claude(advice.payload(metrics, song.title if song else "", history, take.speed or 1.0))
    except RuntimeError as exc:
        raise UserFacingError(str(exc), 502) from exc
    metrics["advice"] = result
    take.metrics_json = json.dumps(metrics, ensure_ascii=False)
    session.commit()
    return result
