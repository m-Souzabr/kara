"""YouTube helpers: URL validation, metadata preview, audio download, artist/title suggestion."""
from __future__ import annotations

import re
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlparse

from ..errors import UserFacingError

ALLOWED_HOSTS = {"youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "youtu.be"}

PLAYLIST_MSG = "Cole o link de um vídeo, não de uma playlist ou canal."
INVALID_MSG = "Link inválido. Cole o link de um vídeo do YouTube."


def validate_youtube_url(url: str) -> str:
    """Return the cleaned URL or raise UserFacingError. Rejects playlists/channels."""
    url = (url or "").strip()
    try:
        parsed = urlparse(url)
    except ValueError:
        raise UserFacingError(INVALID_MSG) from None
    if parsed.scheme not in ("http", "https") or (parsed.hostname or "").lower() not in ALLOWED_HOSTS:
        raise UserFacingError(INVALID_MSG)
    host = parsed.hostname.lower()
    query = parse_qs(parsed.query)
    path = parsed.path.rstrip("/")
    if host == "youtu.be":
        if not path.lstrip("/"):
            raise UserFacingError(INVALID_MSG)
        return url
    if path == "/watch":
        if "v" not in query:
            raise UserFacingError(PLAYLIST_MSG if "list" in query else INVALID_MSG)
        return url
    if path.startswith(("/shorts/", "/live/", "/embed/")):
        return url
    if path.startswith(("/playlist", "/channel", "/c/", "/user/", "/@")):
        raise UserFacingError(PLAYLIST_MSG)
    raise UserFacingError(INVALID_MSG)


_NOISE = re.compile(
    r"official|video|vídeo|audio|áudio|lyrics?|letra|clipe|clip|\bhd\b|\b4k\b|ao vivo|\blive\b|remaster",
    re.IGNORECASE,
)
_BRACKETS = re.compile(r"\s*[\(\[]([^\)\]]*)[\)\]]")


def _strip_noise(title: str) -> str:
    def repl(m: re.Match[str]) -> str:
        return "" if _NOISE.search(m.group(1)) else m.group(0)

    return re.sub(r"\s+", " ", _BRACKETS.sub(repl, title)).strip()


def _clean_uploader(uploader: str) -> str:
    uploader = re.sub(r"\s*-\s*Topic$", "", uploader, flags=re.IGNORECASE)
    uploader = re.sub(r"\s*VEVO$", "", uploader, flags=re.IGNORECASE)
    return uploader.strip()


def suggest_artist_title(info: dict[str, Any]) -> tuple[str, str]:
    """Suggest (artist, title) from yt-dlp info (plan 6.4)."""
    artist, track = info.get("artist"), info.get("track")
    if artist and track:
        return str(artist).split(",")[0].strip(), str(track).strip()
    raw = str(info.get("title") or "")
    cleaned = _strip_noise(raw)
    for sep in (" - ", " – ", " — ", "-"):
        if sep in cleaned:
            left, right = cleaned.split(sep, 1)
            if left.strip() and right.strip():
                return left.strip(), right.strip()
    return _clean_uploader(str(info.get("uploader") or "")), cleaned


def fetch_info(url: str) -> dict[str, Any]:
    """Fetch metadata without downloading (yt-dlp --dump-json --no-playlist)."""
    import yt_dlp

    opts = {"quiet": True, "no_warnings": True, "noplaylist": True, "skip_download": True}
    try:
        with yt_dlp.YoutubeDL(opts) as ydl:
            info = ydl.extract_info(url, download=False)
    except Exception as exc:  # noqa: BLE001
        raise map_ytdlp_error(exc) from exc
    if not info:
        raise UserFacingError("Não foi possível obter os dados do vídeo.")
    return info


def preview(url: str) -> dict[str, Any]:
    url = validate_youtube_url(url)
    info = fetch_info(url)
    if info.get("is_live") or info.get("live_status") in ("is_live", "is_upcoming"):
        raise UserFacingError("Vídeos ao vivo não são suportados.")
    duration = info.get("duration")
    if not duration:
        raise UserFacingError("O vídeo não tem duração definida.")
    artist, title = suggest_artist_title(info)
    return {
        "youtube_id": info["id"],
        "url": url,
        "raw_title": info.get("title") or "",
        "uploader": info.get("uploader") or "",
        "duration": float(duration),
        "thumbnail": info.get("thumbnail"),
        "artist": artist,
        "title": title,
    }


def map_ytdlp_error(exc: Exception) -> UserFacingError:
    text = str(exc).lower()
    if "private" in text:
        return UserFacingError("O vídeo é privado.")
    if "confirm your age" in text or "age-restricted" in text or "age restricted" in text:
        return UserFacingError("O vídeo tem restrição de idade e não pode ser baixado.")
    if "not available in your country" in text or "geo" in text:
        return UserFacingError("O vídeo não está disponível na sua região.")
    if "unavailable" in text or "removed" in text or "does not exist" in text:
        return UserFacingError("O vídeo está indisponível.")
    if "unable to download" in text or "urlopen error" in text or "network" in text or "timed out" in text:
        return UserFacingError("Falha de rede ao acessar o YouTube. Verifique sua conexão.")
    if "ffmpeg" in text or "ffprobe" in text:
        return UserFacingError("ffmpeg não encontrado. Instale o ffmpeg (veja o README).")
    return UserFacingError("Falha no yt-dlp. Atualize com: pip install -U yt-dlp (ou uv sync -U).")


def download_audio(url: str, dest_dir: Path) -> Path:
    """Download audio only and convert to mp3 at dest_dir/source.mp3."""
    import yt_dlp

    dest_dir.mkdir(parents=True, exist_ok=True)
    opts = {
        "format": "bestaudio/best",
        "outtmpl": str(dest_dir / "source.%(ext)s"),
        "noplaylist": True,
        "quiet": True,
        "no_warnings": True,
        "postprocessors": [{"key": "FFmpegExtractAudio", "preferredcodec": "mp3", "preferredquality": "0"}],
    }
    try:
        with yt_dlp.YoutubeDL(opts) as ydl:
            ydl.download([url])
    except Exception as exc:  # noqa: BLE001
        raise map_ytdlp_error(exc) from exc
    out = dest_dir / "source.mp3"
    if not out.exists() or out.stat().st_size == 0:
        raise UserFacingError("O download não gerou áudio. Tente novamente.")
    return out
