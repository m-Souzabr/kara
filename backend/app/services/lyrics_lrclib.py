"""LRCLIB client (https://lrclib.net) for time-synced lyrics."""
from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import httpx

BASE = "https://lrclib.net/api"
USER_AGENT = "karaoke-personal/0.1 (personal local app)"
MAX_SEARCH_DIFF_S = 5


@dataclass
class LrcResult:
    synced: str | None = None
    plain: str | None = None
    instrumental: bool = False
    duration: float | None = None


class LrclibUnavailable(Exception):
    """Network/server failure (distinct from 'not found')."""


def _to_result(item: dict[str, Any]) -> LrcResult:
    return LrcResult(
        synced=item.get("syncedLyrics") or None,
        plain=item.get("plainLyrics") or None,
        instrumental=bool(item.get("instrumental")),
        duration=item.get("duration"),
    )


def pick_candidate(items: list[dict[str, Any]], duration: int) -> dict[str, Any] | None:
    """Candidate with syncedLyrics whose duration is within 5 s; closest wins."""
    ok = [i for i in items if i.get("syncedLyrics") and i.get("duration") is not None and abs(i["duration"] - duration) <= MAX_SEARCH_DIFF_S]
    return min(ok, key=lambda i: abs(i["duration"] - duration)) if ok else None


def find_lyrics(artist: str, title: str, duration_sec: float, client: httpx.Client | None = None) -> LrcResult | None:
    """Look up lyrics; returns None when nothing is found. Raises LrclibUnavailable on network errors."""
    http = client or httpx.Client(timeout=15.0, headers={"User-Agent": USER_AGENT})
    duration = int(round(duration_sec))
    try:
        res = http.get(f"{BASE}/get", params={"artist_name": artist, "track_name": title, "duration": duration})
        if res.status_code == 200:
            result = _to_result(res.json())
            if result.synced or result.instrumental:
                return result
            fallback_plain = result
        elif res.status_code == 404:
            fallback_plain = None
        else:
            raise LrclibUnavailable(f"LRCLIB respondeu {res.status_code}")

        res = http.get(f"{BASE}/search", params={"track_name": title, "artist_name": artist})
        if res.status_code != 200:
            raise LrclibUnavailable(f"LRCLIB respondeu {res.status_code}")
        items = res.json()
        best = pick_candidate(items, duration)
        if best:
            return _to_result(best)
        if fallback_plain and fallback_plain.plain:
            return fallback_plain
        plain = next((i for i in items if i.get("plainLyrics") and not i.get("instrumental")), None)
        return _to_result(plain) if plain else None
    except httpx.HTTPError as exc:
        raise LrclibUnavailable(str(exc)) from exc
    finally:
        if client is None:
            http.close()
