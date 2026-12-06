"""Voice/song compatibility (plan 10.2). Pure logic plus a DB-aware helper."""
from __future__ import annotations

from typing import Any

SHIFT_RANGE = range(-12, 13)


def overflow(user_low: float, user_high: float, song_low: float, song_high: float, shift: int) -> float:
    """Semitones of the (shifted) song melody that fall outside the user's range."""
    return max(0.0, user_low - (song_low + shift)) + max(0.0, (song_high + shift) - user_high)


def best_shift(user_low: float, user_high: float, song_low: float, song_high: float) -> tuple[int, float]:
    """Shift with least overflow; ties -> smallest |shift|, then the lowest shift."""
    return min(
        ((s, overflow(user_low, user_high, song_low, song_high, s)) for s in SHIFT_RANGE),
        key=lambda pair: (pair[1], abs(pair[0]), pair[0]),
    )


def compute_match(user_low: float | None, user_high: float | None, song_low: float | None, song_high: float | None) -> dict[str, Any]:
    if user_low is None or user_high is None:
        return {"verdict": "unknown", "reason": "no_voice_profile"}
    if song_low is None or song_high is None:
        return {"verdict": "unknown", "reason": "no_song_pitch"}
    shift, over = best_shift(user_low, user_high, song_low, song_high)
    if over == 0:
        verdict = "ok" if shift == 0 else "shift"
    else:
        verdict = "out_of_range"
    return {
        "verdict": verdict,
        "suggested_shift": shift,
        "overflow": round(over, 2),
        "user_range": [user_low, user_high],
        "song_range": [round(song_low, 1), round(song_high, 1)],
    }


def match_for_song(session, song, profile_id: int | None = None) -> dict[str, Any] | None:  # noqa: ANN001
    """Match against a profile's voice range (default: first profile); None if it has none (no badge)."""
    from .profiles import voice_for

    profile = voice_for(session, profile_id)
    if profile is None:
        return None
    return compute_match(profile.low_midi, profile.high_midi, song.pitch_low_midi, song.pitch_high_midi)
