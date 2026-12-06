"""Pipeline `lyrics` step (plan 6.5)."""
from __future__ import annotations

import json
import logging
from collections.abc import Callable

from sqlalchemy.orm import Session

from ..models import Song
from ..errors import UserFacingError
from . import lyrics_lrclib, whisper_client
from .lrc_parser import parse_lrc
from .lyrics_align import WEAK_COVERAGE, WEAK_WARNING, Word, align_lines, split_lyrics, words_to_lines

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


WHISPER_ONLY_WARNING = "Letra gerada por transcrição automática; pode conter erros."


def _song_folder(song_id: str):  # noqa: ANN202
    from .pipeline import song_dir

    return song_dir(song_id)


def _get_words(song: Song, transcriber: Callable[..., list[Word]]) -> list[Word]:
    """Whisper words for the vocals stem, cached on disk."""
    folder = _song_folder(song.id)
    cached = whisper_client.load_cached_words(folder)
    if cached is not None:
        return cached
    words = transcriber(folder / "vocals.mp3", song.language, song.duration_sec)
    whisper_client.save_cached_words(folder, words)
    return words


def align_plain_lyrics(
    session: Session, song: Song, source: str, transcriber: Callable[..., list[Word]] = whisper_client.transcribe_words
) -> None:
    """Align `song.lyrics_plain` to the vocals stem. Raises UserFacingError on API trouble."""
    lines = split_lyrics(song.lyrics_plain or "")
    if not lines:
        raise UserFacingError("A letra está vazia.")
    words = _get_words(song, transcriber)
    aligned, coverage = align_lines(lines, words, song.duration_sec)
    song.lyrics_json = json.dumps(aligned, ensure_ascii=False)
    _lyrics_changed(song)
    song.lyrics_source = source
    song.lyrics_warning = WEAK_WARNING if coverage < WEAK_COVERAGE else None
    session.commit()


def transcribe_as_lyrics(
    session: Session, song: Song, transcriber: Callable[..., list[Word]] = whisper_client.transcribe_words
) -> None:
    words = _get_words(song, transcriber)
    lines = words_to_lines(words)
    if not lines:
        raise UserFacingError("Não foi possível reconhecer letra nesta música.")
    song.lyrics_json = json.dumps(lines, ensure_ascii=False)
    _lyrics_changed(song)
    song.lyrics_plain = "\n".join(line["text"] for line in lines)
    song.lyrics_source = "whisper_only"
    song.lyrics_warning = WHISPER_ONLY_WARNING
    session.commit()


def needs_alignment(song: Song) -> bool:
    return bool(song.lyrics_plain) and not song.lyrics_json


def run_aligning_step(session: Session, song: Song, transcriber: Callable[..., list[Word]] = whisper_client.transcribe_words) -> None:
    """Pipeline step: never fails the song (missing key / network => ready without synced lyrics)."""
    if not needs_alignment(song):
        return
    try:
        align_plain_lyrics(session, song, "lrclib_plain_aligned", transcriber)
    except UserFacingError as exc:
        log.warning("Alignment failed for %s: %s", song.id, exc.message)
        song.lyrics_warning = f"Letra encontrada, mas não foi possível sincronizá-la: {exc.message}"
        session.commit()


def _lyrics_changed(song: Song) -> None:
    """New lyrics on a ready song: drop old letter timings and re-sync in the background."""
    from .sync_step import invalidate

    invalidate(song.id)
    if song.status == "ready":
        from .pipeline import pipeline

        pipeline.enqueue_sync(song.id)
