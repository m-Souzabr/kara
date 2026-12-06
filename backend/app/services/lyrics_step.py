"""Pipeline `lyrics` step (plan 6.5)."""
from __future__ import annotations

import json
import logging
from collections.abc import Callable

from sqlalchemy.orm import Session

from ..models import Song
from . import lyrics_lrclib
from .lrc_parser import parse_lrc

log = logging.getLogger("karaoke.lyrics")

DURATION_WARNING = "A duração da letra difere do vídeo; se a letra estiver fora de sincronia, ajuste o atraso no player."
UNAVAILABLE_WARNING = "Não foi possível buscar a letra (sem conexão com o LRCLIB). Tente buscar de novo."


def run_lyrics_step(session: Session, song: Song, finder: Callable = lyrics_lrclib.find_lyrics) -> None:
    """Never fails the song: network errors leave it ready without lyrics."""
    if song.lyrics_json:
        return  # idempotent: already have timed lyrics
    song.lyrics_warning = None
    try:
        result = finder(song.artist, song.title, song.duration_sec)
    except lyrics_lrclib.LrclibUnavailable:
        log.warning("LRCLIB unavailable for song %s", song.id)
        song.lyrics_source, song.lyrics_warning = "none", UNAVAILABLE_WARNING
        session.commit()
        return
    if result is None or result.instrumental:
        song.lyrics_source = "none"
    elif result.synced:
        lines = parse_lrc(result.synced)
        if lines:
            song.lyrics_json = json.dumps(lines, ensure_ascii=False)
            song.lyrics_source = "lrclib_synced"
            if result.duration and abs(result.duration - song.duration_sec) > 3:
                song.lyrics_warning = DURATION_WARNING
        else:
            song.lyrics_source = "none"
    elif result.plain:
        song.lyrics_plain = result.plain  # aligned by the `aligning` step (stage 4)
        song.lyrics_source = "none"
    session.commit()
