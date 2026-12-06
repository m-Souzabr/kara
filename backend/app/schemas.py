"""Pydantic request/response models."""
from __future__ import annotations

import json
from datetime import datetime
from typing import Any

from pydantic import BaseModel, Field

from .models import DEFAULT_MIX, Song


class PreviewIn(BaseModel):
    url: str


class SongCreate(BaseModel):
    url: str
    title: str
    artist: str = ""
    language: str | None = None


class SongPatch(BaseModel):
    title: str | None = None
    artist: str | None = None
    language: str | None = None
    mix_json: dict[str, float] | None = None
    pitch_shift_semitones: int | None = Field(default=None, ge=-12, le=12)
    lyrics_offset_ms: int | None = None


class SongOut(BaseModel):
    id: str
    youtube_id: str
    youtube_url: str
    title: str
    artist: str
    duration_sec: float
    thumbnail_url: str | None
    language: str | None
    status: str
    step: str | None
    error_message: str | None
    lyrics_source: str
    lyrics_warning: str | None
    lyrics_offset_ms: int
    pitch_low_midi: float | None
    pitch_high_midi: float | None
    pitch_median_midi: float | None
    detected_key: str | None
    mix: dict[str, float]
    pitch_shift_semitones: int
    created_at: datetime
    match: dict[str, Any] | None = None


class SongDetail(SongOut):
    lyrics: list[dict[str, Any]] | None = None
    has_plain_lyrics: bool = False


def _mix(song: Song) -> dict[str, float]:
    try:
        return json.loads(song.mix_json or DEFAULT_MIX)
    except json.JSONDecodeError:
        return json.loads(DEFAULT_MIX)


def song_out(song: Song, match: dict[str, Any] | None = None) -> SongOut:
    return SongOut(
        id=song.id, youtube_id=song.youtube_id, youtube_url=song.youtube_url, title=song.title,
        artist=song.artist, duration_sec=song.duration_sec, thumbnail_url=song.thumbnail_url,
        language=song.language, status=song.status, step=song.step, error_message=song.error_message,
        lyrics_source=song.lyrics_source, lyrics_warning=song.lyrics_warning,
        lyrics_offset_ms=song.lyrics_offset_ms, pitch_low_midi=song.pitch_low_midi,
        pitch_high_midi=song.pitch_high_midi, pitch_median_midi=song.pitch_median_midi,
        detected_key=song.detected_key, mix=_mix(song), pitch_shift_semitones=song.pitch_shift_semitones,
        created_at=song.created_at, match=match,
    )


def song_detail(song: Song, match: dict[str, Any] | None = None) -> SongDetail:
    base = song_out(song, match).model_dump()
    lyrics = json.loads(song.lyrics_json) if song.lyrics_json else None
    return SongDetail(**base, lyrics=lyrics, has_plain_lyrics=bool(song.lyrics_plain))
