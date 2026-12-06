"""Shared filesystem helpers (kept separate to avoid import cycles)."""
from __future__ import annotations

from pathlib import Path

from ..config import settings


def song_dir(song_id: str) -> Path:
    return settings.songs_dir / song_id
