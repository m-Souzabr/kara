"""Pipeline `syncing` step: letter-level lyrics timing with the local forced aligner. Never fails the song."""
from __future__ import annotations

import json
import logging
from collections.abc import Callable

from sqlalchemy.orm import Session

from ..models import Song
from . import forced_align
from .pipeline_paths import song_dir

log = logging.getLogger("karaoke.sync")


def needs_sync(song: Song) -> bool:
    return bool(song.lyrics_json) and forced_align.load(song_dir(song.id)) is None


def run_syncing_step(session: Session, song: Song, aligner: Callable = forced_align.align_song) -> None:  # noqa: ARG001
    if not song.lyrics_json:
        return
    folder = song_dir(song.id)
    lines = json.loads(song.lyrics_json)
    try:
        data = aligner(folder / "vocals.mp3", lines)
    except Exception:  # noqa: BLE001
        log.exception("Lyrics sync failed for %s", song.id)
        return
    data["lyrics"] = [ln["text"] for ln in lines]  # what was aligned: stale if the lyrics change
    forced_align.save(folder, data)


def invalidate(song_id: str) -> None:
    """Lyrics changed: the old letter timings no longer apply."""
    forced_align.save(song_dir(song_id), None)


def current_alignment(song: Song) -> list | None:
    """Aligned lines for the song's current lyrics, or None."""
    data = forced_align.load(song_dir(song.id))
    if not data or not song.lyrics_json:
        return None
    lines = json.loads(song.lyrics_json)
    if data.get("lyrics") != [ln["text"] for ln in lines]:
        return None
    return data["lines"]
