"""Coach takes (issue #15): storage of the recordings and the background analysis."""
from __future__ import annotations

import json
import logging
import threading
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from ...config import settings
from ...db import session_factory
from ...models import CoachTake, Song
from ..pipeline_paths import song_dir
from ..profiles import voice_for
from . import analysis, contour

log = logging.getLogger("karaoke.coach")

MAX_TAKE_BYTES = 60 * 1024 * 1024
_executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="coach")
_lock = threading.Lock()


def audio_path(take_id: int) -> Path:
    return settings.coach_dir / f"{take_id}.wav"


def curves_path(take_id: int) -> Path:
    return settings.coach_dir / f"{take_id}.json"


def delete_files(take_id: int) -> None:
    audio_path(take_id).unlink(missing_ok=True)
    curves_path(take_id).unlink(missing_ok=True)


def delete_files_of(session, **filters) -> None:  # noqa: ANN001, ANN003
    """Recordings of the takes about to be removed by a cascade (song or profile deleted)."""
    query = session.query(CoachTake.id)
    for key, value in filters.items():
        query = query.filter(getattr(CoachTake, key) == value)
    for (take_id,) in query:
        delete_files(take_id)


def phrases_for(song: Song) -> list[analysis.Phrase]:
    """Lyrics lines as phrases, on the audio clock: letter-aligned when available, else LRC + offset."""
    from ..sync_step import current_alignment

    if not song.lyrics_json:
        return []
    lines = json.loads(song.lyrics_json)
    aligned = current_alignment(song) or []
    offset = (song.lyrics_offset_ms or 0) / 1000
    out: list[analysis.Phrase] = []
    for i, line in enumerate(lines):
        text = str(line.get("text", "")).strip()
        if not text:
            continue
        a = aligned[i] if i < len(aligned) else None
        if a:
            s, e = float(a["s"]), float(a["e"])
        else:
            s = float(line["t"]) + offset
            nxt = next((float(x["t"]) + offset for x in lines[i + 1 :] if str(x.get("text", "")).strip()), s + 5)
            e = max(s + 0.5, nxt - 0.1)
        out.append(analysis.Phrase(i, s, e, text))
    return out


def analyze_take(take_id: int) -> None:
    """Runs in the coach thread: contour of the take, compare, store."""
    with _lock, session_factory()() as session:
        take = session.get(CoachTake, take_id)
        if take is None:
            return
        try:
            song = session.get(Song, take.song_id)
            if song is None:
                raise RuntimeError("song deleted")
            ref = contour.reference(song_dir(song.id))
            user = contour.retime(contour.contour_from_file(audio_path(take.id), t0=take.start_s), take.speed or 1.0)
            voice = voice_for(session, take.profile_id)
            voice_range = (voice.low_midi, voice.high_midi) if voice and voice.low_midi is not None else None
            result = analysis.analyze(
                user, ref, contour.notes_of(ref), phrases_for(song),
                start=take.start_s, end=take.end_s, shift=take.pitch_shift, voice=voice_range,
            )
            result["diction"] = _diction(take, song)
            if result["diction"] and result["diction"]["problem"]:
                result["problems"] = sorted([*result["problems"], result["diction"]["problem"]], key=lambda p: -p["points"])
            curves = {"curves": result.pop("curves"), "notes": result.pop("notes"), "frame_s": result.pop("frame_s")}
            curves_path(take.id).write_text(json.dumps(curves))
            take.metrics_json = json.dumps(result, ensure_ascii=False)
            take.score = result["score"]
            take.status = "ready"
            take.error = None
        except Exception as exc:  # noqa: BLE001
            log.exception("Coach analysis failed for take %s", take_id)
            take.status = "error"
            take.error = str(exc)[:500]
        session.commit()


def _diction(take: CoachTake, song: Song) -> dict | None:
    """Best effort: needs lyrics and the local alignment model; never fails the analysis."""
    if not song.lyrics_json:
        return None
    try:
        from .. import forced_align
        from .diction import diction

        emission = forced_align.emissions(audio_path(take.id))
        start = max(0.0, take.start_s)
        ref = forced_align.emissions(song_dir(song.id) / "vocals.mp3", offset=start, duration=take.end_s - start)
        return diction(emission, phrases_for(song), start=take.start_s, end=take.end_s, speed=take.speed or 1.0, ref_emission=ref)
    except Exception:  # noqa: BLE001
        log.warning("Diction analysis skipped for take %s", take.id, exc_info=True)
        return None


def enqueue(take_id: int) -> None:
    _executor.submit(analyze_take, take_id)


def resume_pending() -> None:
    """At startup: analyse takes left half-done by a restart."""
    with session_factory()() as session:
        for (take_id,) in session.query(CoachTake.id).filter(CoachTake.status == "analyzing"):
            enqueue(take_id)
