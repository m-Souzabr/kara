"""OpenAI Whisper word-timestamp transcription (plan 6.7)."""
from __future__ import annotations

import json
import logging
import subprocess
import tempfile
from collections.abc import Callable
from pathlib import Path
from typing import Any

from ..config import settings
from ..errors import MissingConfigError, UserFacingError
from . import audio_utils
from .lyrics_align import Word

log = logging.getLogger("karaoke.whisper")

MAX_UPLOAD_BYTES = 24 * 1024 * 1024
CHUNK_SECONDS = 600


def make_client() -> Any:
    if not settings.openai_configured:
        raise MissingConfigError("OPENAI_API_KEY")
    from openai import OpenAI

    return OpenAI(api_key=settings.openai_api_key)


def prepare_audio(src: Path, workdir: Path) -> Path:
    """Mono, 16 kHz, ~64 kbps mp3: smaller upload, lower cost."""
    dest = workdir / "voice16k.mp3"
    audio_utils.convert_to_mp3(src, dest, bitrate="64k", extra=["-ac", "1", "-ar", "16000"])
    return dest


def split_audio(src: Path, workdir: Path, duration: float) -> list[tuple[Path, float]]:
    """Cut into CHUNK_SECONDS blocks; returns [(file, start_offset_seconds)]."""
    chunks: list[tuple[Path, float]] = []
    start = 0.0
    while start < duration:
        out = workdir / f"chunk_{int(start)}.mp3"
        cmd = [audio_utils._require("ffmpeg"), "-y", "-v", "error", "-ss", str(start), "-t", str(CHUNK_SECONDS), "-i", str(src), "-c", "copy", str(out)]
        if subprocess.run(cmd, capture_output=True, check=False).returncode != 0:
            raise UserFacingError("Falha ao dividir o áudio com o ffmpeg.")
        chunks.append((out, start))
        start += CHUNK_SECONDS
    return chunks


def _map_openai_error(exc: Exception) -> UserFacingError:
    name = type(exc).__name__
    if name == "AuthenticationError":
        return UserFacingError("Chave da OpenAI inválida. Confira OPENAI_API_KEY no arquivo .env")
    if name == "RateLimitError":
        return UserFacingError("Limite de uso ou créditos da OpenAI esgotados.")
    if name in ("APIConnectionError", "APITimeoutError"):
        return UserFacingError("Falha de rede ao falar com a OpenAI.")
    return UserFacingError("Erro ao transcrever o áudio na OpenAI.")


def _transcribe_one(client: Any, path: Path, language: str | None) -> list[Word]:
    kwargs: dict[str, Any] = {
        "model": "whisper-1",
        "response_format": "verbose_json",
        "timestamp_granularities": ["word"],
    }
    if language:
        kwargs["language"] = language
    try:
        with path.open("rb") as fh:
            resp = client.audio.transcriptions.create(file=fh, **kwargs)
    except UserFacingError:
        raise
    except Exception as exc:  # noqa: BLE001
        raise _map_openai_error(exc) from exc
    words = getattr(resp, "words", None) or []
    return [Word(w.word, float(w.start), float(w.end)) for w in words]


def transcribe_words(
    vocals: Path,
    language: str | None,
    duration: float,
    client_factory: Callable[[], Any] = make_client,
    prepare: Callable[[Path, Path], Path] = prepare_audio,
    split: Callable[[Path, Path, float], list[tuple[Path, float]]] = split_audio,
) -> list[Word]:
    client = client_factory()
    with tempfile.TemporaryDirectory(prefix="karaoke-whisper-") as tmp:
        work = Path(tmp)
        small = prepare(vocals, work)
        if small.stat().st_size <= MAX_UPLOAD_BYTES:
            return _transcribe_one(client, small, language)
        words: list[Word] = []
        for chunk, offset in split(small, work, duration):
            words += [Word(w.word, w.start + offset, w.end + offset) for w in _transcribe_one(client, chunk, language)]
        return words


# -- on-disk cache so re-aligning never pays for the same transcription twice ----------
def load_cached_words(folder: Path) -> list[Word] | None:
    path = folder / "words.json"
    if not path.exists():
        return None
    try:
        return [Word(**w) for w in json.loads(path.read_text())]
    except (ValueError, TypeError):
        return None


def save_cached_words(folder: Path, words: list[Word]) -> None:
    (folder / "words.json").write_text(json.dumps([w.__dict__ for w in words], ensure_ascii=False))
