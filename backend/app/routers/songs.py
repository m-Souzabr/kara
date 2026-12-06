from __future__ import annotations

import json

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .. import schemas
from ..config import settings
from ..db import get_session
from ..errors import MissingConfigError, UserFacingError
from ..models import DEFAULT_MIX, Song
from ..services import settings_store, youtube
from ..services.pipeline import delete_song_files, pipeline, song_dir
from ..services.replicate_client import STEMS

router = APIRouter(prefix="/songs")

MIX_KEYS = set(STEMS)


def _get_or_404(session: Session, song_id: str) -> Song:
    song = session.get(Song, song_id)
    if song is None:
        raise HTTPException(404, "Música não encontrada.")
    return song


def _match_for(session: Session, song: Song, profile_id: int | None = None) -> dict | None:
    from ..services import pitch_match

    return pitch_match.match_for_song(session, song, profile_id)


@router.post("/preview")
def preview(body: schemas.PreviewIn, session: Session = Depends(get_session)) -> dict:
    data = youtube.preview(body.url)
    existing = session.query(Song).filter(Song.youtube_id == data["youtube_id"]).first()
    max_minutes = settings_store.get(session, "max_duration_minutes")
    data["existing_song_id"] = existing.id if existing else None
    data["max_duration_minutes"] = max_minutes
    data["exceeds_limit"] = data["duration"] > max_minutes * 60
    return data


@router.post("", status_code=201)
def create_song(body: schemas.SongCreate, session: Session = Depends(get_session)) -> schemas.SongOut:
    if not settings.replicate_configured:
        raise MissingConfigError("REPLICATE_API_TOKEN")
    if not body.title.strip():
        raise UserFacingError("Informe o título da música.")
    data = youtube.preview(body.url)
    existing = session.query(Song).filter(Song.youtube_id == data["youtube_id"]).first()
    if existing:
        raise UserFacingError("Essa música já está na biblioteca.", 409)
    max_minutes = settings_store.get(session, "max_duration_minutes")
    if data["duration"] > max_minutes * 60:
        raise UserFacingError(
            f"A música tem mais de {max_minutes} minutos. Aumente o limite em Configurações.", 400
        )
    song = Song(
        youtube_id=data["youtube_id"], youtube_url=data["url"], title=body.title.strip(),
        artist=body.artist.strip(), duration_sec=data["duration"], thumbnail_url=data["thumbnail"],
        language=(body.language or None), status="processing", step="downloading", mix_json=DEFAULT_MIX,
    )
    session.add(song)
    try:
        session.commit()
    except IntegrityError:
        session.rollback()
        raise UserFacingError("Essa música já está na biblioteca.", 409) from None
    pipeline.enqueue(song.id)
    return schemas.song_out(song)


@router.get("")
def list_songs(profile_id: int | None = None, session: Session = Depends(get_session)) -> list[schemas.SongOut]:
    songs = session.query(Song).order_by(Song.created_at.desc()).all()
    return [schemas.song_out(s, _match_for(session, s, profile_id) if s.status == "ready" else None) for s in songs]


@router.get("/{song_id}")
def get_song(song_id: str, profile_id: int | None = None, session: Session = Depends(get_session)) -> schemas.SongDetail:
    song = _get_or_404(session, song_id)
    return schemas.song_detail(song, _match_for(session, song, profile_id) if song.status == "ready" else None)


@router.patch("/{song_id}")
def patch_song(song_id: str, body: schemas.SongPatch, session: Session = Depends(get_session)) -> schemas.SongDetail:
    song = _get_or_404(session, song_id)
    if body.title is not None:
        if not body.title.strip():
            raise UserFacingError("O título não pode ficar vazio.")
        song.title = body.title.strip()
    if body.artist is not None:
        song.artist = body.artist.strip()
    if body.language is not None:
        song.language = body.language.strip() or None
    if body.mix_json is not None:
        mix = {k: v for k, v in body.mix_json.items() if k in MIX_KEYS}
        if not mix or any(not 0 <= v <= 1 for v in mix.values()):
            raise UserFacingError("Mix inválido: use volumes entre 0 e 1.")
        current = json.loads(song.mix_json or DEFAULT_MIX)
        song.mix_json = json.dumps({**current, **mix})
    if body.pitch_shift_semitones is not None:
        song.pitch_shift_semitones = body.pitch_shift_semitones
    if body.lyrics_offset_ms is not None:
        song.lyrics_offset_ms = max(-60_000, min(60_000, body.lyrics_offset_ms))
    session.commit()
    return schemas.song_detail(song)


@router.delete("/{song_id}", status_code=204)
def delete_song(song_id: str, session: Session = Depends(get_session)) -> None:
    from ..models import PlaylistItem
    from ..services.playlist_logic import compact_positions

    song = _get_or_404(session, song_id)
    from ..services.coach.takes import delete_files_of

    delete_files_of(session, song_id=song_id)
    affected = {i.playlist_id for i in session.query(PlaylistItem).filter(PlaylistItem.song_id == song_id)}
    session.query(PlaylistItem).filter(PlaylistItem.song_id == song_id).delete()
    session.delete(song)
    session.flush()
    for pid in affected:  # keep positions 0..n-1 in every playlist that lost an item
        items = session.query(PlaylistItem).filter(PlaylistItem.playlist_id == pid).order_by(PlaylistItem.position).all()
        positions = compact_positions([i.id for i in items])
        for item in items:
            item.position = positions[item.id]
    session.commit()
    delete_song_files(song_id)


@router.post("/{song_id}/retry")
def retry_song(song_id: str, session: Session = Depends(get_session)) -> schemas.SongOut:
    song = _get_or_404(session, song_id)
    if song.status != "error":
        raise UserFacingError("Só é possível tentar novamente músicas com erro.")
    song.status, song.step, song.error_message = "processing", "downloading", None
    session.commit()
    pipeline.enqueue(song.id)
    return schemas.song_out(song)


class LyricsText(BaseModel):
    text: str


@router.post("/{song_id}/lyrics")
def save_pasted_lyrics(song_id: str, body: LyricsText, session: Session = Depends(get_session)) -> schemas.SongDetail:
    """Save pasted lyrics and align them to the vocals stem with Whisper."""
    from ..services import lyrics_step

    song = _get_or_404(session, song_id)
    if song.status != "ready":
        raise UserFacingError("A música ainda não está pronta.")
    if not body.text.strip():
        raise UserFacingError("Cole a letra da música.")
    song.lyrics_plain = body.text.strip()
    session.commit()  # keep the pasted text even if alignment fails (no re-paste needed)
    lyrics_step.align_plain_lyrics(session, song, "manual_aligned")
    return schemas.song_detail(song)


@router.post("/{song_id}/lyrics/transcribe")
def transcribe_lyrics(song_id: str, session: Session = Depends(get_session)) -> schemas.SongDetail:
    from ..services import lyrics_step

    song = _get_or_404(session, song_id)
    if song.status != "ready":
        raise UserFacingError("A música ainda não está pronta.")
    lyrics_step.transcribe_as_lyrics(session, song)
    return schemas.song_detail(song)


@router.post("/{song_id}/lyrics/search")
def search_lyrics_again(song_id: str, session: Session = Depends(get_session)) -> schemas.SongDetail:
    """Retry the LRCLIB lookup (e.g. after a network failure)."""
    from ..services.lyrics_step import run_lyrics_step

    song = _get_or_404(session, song_id)
    if song.status != "ready":
        raise UserFacingError("A música ainda não está pronta.")
    if song.lyrics_source != "none":
        raise UserFacingError("Esta música já tem letra.")
    run_lyrics_step(session, song)
    return schemas.song_detail(song)


@router.post("/{song_id}/reanalyze")
def reanalyze(song_id: str, profile_id: int | None = None, session: Session = Depends(get_session)) -> schemas.SongDetail:
    """Re-run the pitch/key analysis ("Reanalisar tom")."""
    from ..services.analyze_step import run_analyzing_step

    song = _get_or_404(session, song_id)
    if song.status != "ready" or not (song_dir(song_id) / "vocals.mp3").exists():
        raise UserFacingError("A música ainda não está pronta.")
    run_analyzing_step(session, song)
    return schemas.song_detail(song, _match_for(session, song, profile_id))


def _timing(song: Song) -> dict:
    from ..services import whisper_client
    from ..services.analyze_step import load_notes
    from ..services.sync_step import current_alignment

    song_id = song.id
    words = whisper_client.load_cached_words(song_dir(song_id))
    return {
        "align": current_alignment(song),  # letter-level timing per lyrics line (None until synced)
        "sync_pending": song_id in pipeline.sync_pending,
        "notes": load_notes(song_id),  # None = analysed before contours existed (use "Reanalisar tom")
        "words": [{"w": w.word.strip(), "s": w.start, "e": w.end} for w in words] if words else [],
    }


@router.get("/{song_id}/timing")
def song_timing(song_id: str, session: Session = Depends(get_session)) -> dict:
    """Sung-note contour and Whisper word times, for the lyrics highlight, pitch line and game mode."""
    return _timing(_get_or_404(session, song_id))


@router.post("/{song_id}/words")
def sync_words(song_id: str, session: Session = Depends(get_session)) -> dict:
    """Get per-word times with Whisper (costs OpenAI credit once; cached in words.json)."""
    from ..services.lyrics_step import _get_words
    from ..services.whisper_client import transcribe_words

    song = _get_or_404(session, song_id)
    if song.status != "ready":
        raise UserFacingError("A música ainda não está pronta.")
    _get_words(song, transcribe_words)
    return _timing(song)


@router.post("/{song_id}/sync")
def sync_lyrics(song_id: str, session: Session = Depends(get_session)) -> dict:
    """Queue the letter-level lyrics sync (local model, free). Poll GET /timing for the result."""
    from ..services.sync_step import needs_sync

    song = _get_or_404(session, song_id)
    if song.status != "ready":
        raise UserFacingError("A música ainda não está pronta.")
    if not song.lyrics_json:
        raise UserFacingError("Esta música não tem letra sincronizada.")
    if needs_sync(song):
        pipeline.enqueue_sync(song.id)
    return _timing(song)


@router.get("/{song_id}/match")
def song_match(song_id: str, profile_id: int | None = None, session: Session = Depends(get_session)) -> dict:
    from ..services import pitch_match

    song = _get_or_404(session, song_id)
    return pitch_match.match_for_song(session, song, profile_id) or {"verdict": "unknown", "reason": "no_voice_profile"}


@router.get("/{song_id}/stems/{stem}")
def get_stem(song_id: str, stem: str, session: Session = Depends(get_session)) -> FileResponse:
    if stem not in STEMS:
        raise HTTPException(404, "Faixa inválida.")
    _get_or_404(session, song_id)
    path = song_dir(song_id) / f"{stem}.mp3"
    if not path.exists():
        raise HTTPException(404, "Faixa ainda não disponível.")
    return FileResponse(path, media_type="audio/mpeg", headers={"Cache-Control": "public, max-age=31536000, immutable"})
