from __future__ import annotations

import shutil

from fastapi import APIRouter

from ..config import settings
from ..services.coach import advice as coach_advice

router = APIRouter()


def _ytdlp_version() -> str | None:
    try:
        from yt_dlp.version import __version__

        return __version__
    except Exception:  # noqa: BLE001
        return None


@router.get("/health")
def health() -> dict:
    return {
        "replicate_configured": settings.replicate_configured,
        "openai_configured": settings.openai_configured,
        "anthropic_configured": coach_advice.configured(),
        "ytdlp_version": _ytdlp_version(),
        "ffmpeg_found": shutil.which("ffmpeg") is not None,
    }
