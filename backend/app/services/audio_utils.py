"""Thin wrappers around ffmpeg/ffprobe."""
from __future__ import annotations

import shutil
import subprocess
from pathlib import Path

from ..errors import UserFacingError

FFMPEG_MISSING = "ffmpeg não encontrado. Instale o ffmpeg (veja o README)."


def _require(tool: str) -> str:
    path = shutil.which(tool)
    if not path:
        raise UserFacingError(FFMPEG_MISSING)
    return path


def probe_duration(path: Path) -> float:
    out = subprocess.run(
        [_require("ffprobe"), "-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", str(path)],
        capture_output=True, text=True, check=False,
    )
    try:
        return float(out.stdout.strip())
    except ValueError:
        raise UserFacingError("Não foi possível ler a duração do áudio.") from None


def convert_to_mp3(src: Path, dest: Path, bitrate: str = "256k", extra: list[str] | None = None) -> None:
    cmd = [_require("ffmpeg"), "-y", "-v", "error", "-i", str(src), *(extra or []), "-b:a", bitrate, str(dest)]
    res = subprocess.run(cmd, capture_output=True, text=True, check=False)
    if res.returncode != 0:
        raise UserFacingError("Falha ao converter o áudio com o ffmpeg.")
