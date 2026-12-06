"""Pipeline `analyzing` step: never fails the song."""
from __future__ import annotations

import logging
import json
from collections.abc import Callable

from sqlalchemy.orm import Session

from ..models import Song
from . import pitch_analysis
from .pipeline_paths import song_dir

log = logging.getLogger("karaoke.analyze")


def run_analyzing_step(
    session: Session,
    song: Song,
    analyze: Callable = pitch_analysis.analyze_vocals,
    key: Callable = pitch_analysis.estimate_key,
) -> None:
    folder = song_dir(song.id)
    song.pitch_low_midi = song.pitch_high_midi = song.pitch_median_midi = None
    song.detected_key = None
    try:
        rng = analyze(folder / "vocals.mp3")
        if rng is not None:
            song.pitch_low_midi, song.pitch_high_midi, song.pitch_median_midi = rng.low, rng.high, rng.median
        save_notes(song.id, list(rng.notes) if rng is not None else [])
    except Exception:  # noqa: BLE001
        log.exception("Pitch analysis failed for %s", song.id)
    try:
        song.detected_key = key(folder / "bass.mp3", folder / "other.mp3") or None
    except Exception:  # noqa: BLE001
        log.exception("Key estimation failed for %s", song.id)
    session.commit()


def needs_analysis(song: Song) -> bool:
    return song.pitch_median_midi is None and song.detected_key is None


def notes_path(song_id: str):  # noqa: ANN201
    return song_dir(song_id) / "notes.json"


def save_notes(song_id: str, notes: list[dict]) -> None:
    path = notes_path(song_id)
    if notes:
        path.write_text(json.dumps(notes))
    else:
        path.unlink(missing_ok=True)


def load_notes(song_id: str) -> list[dict] | None:
    """Stored note contour, or None when the song was analysed before contours existed."""
    path = notes_path(song_id)
    if not path.exists():
        return None
    try:
        return json.loads(path.read_text())
    except ValueError:
        return None
