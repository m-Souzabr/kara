"""LRC parser (plan 6.6).

`[offset:+N]` follows the LRC spec: a positive value makes lyrics appear
*earlier*, so the effective time is `t - N/1000`.
"""
from __future__ import annotations

import re

_TS = re.compile(r"\[(\d+):(\d{1,2})(?:[.:](\d{1,3}))?\]")
_META = re.compile(r"^\[([A-Za-z][A-Za-z0-9_]*):(.*)\]\s*$")


def _fraction(raw: str | None) -> float:
    if not raw:
        return 0.0
    # 1 digit = tenths, 2 = centiseconds, 3 = milliseconds
    return int(raw) / (10 ** len(raw))


def parse_lrc(text: str) -> list[dict]:
    """Return `[{"t": seconds, "text": str}]` sorted by `t`. Malformed lines are skipped."""
    offset_s = 0.0
    entries: list[dict] = []
    for raw_line in (text or "").splitlines():
        line = raw_line.strip()
        if not line:
            continue
        meta = _META.match(line)
        if meta and not _TS.match(line):
            if meta.group(1).lower() == "offset":
                try:
                    offset_s = int(meta.group(2).strip()) / 1000
                except ValueError:
                    pass
            continue
        stamps = []
        pos = 0
        while (m := _TS.match(line, pos)) is not None:
            minutes, seconds = int(m.group(1)), int(m.group(2))
            if seconds < 60:
                stamps.append(minutes * 60 + seconds + _fraction(m.group(3)))
            pos = m.end()
        if not stamps:
            continue
        lyric = line[pos:].strip()
        entries.extend({"t": t, "text": lyric} for t in stamps)
    for e in entries:
        e["t"] = round(max(0.0, e["t"] - offset_s), 3)
    entries.sort(key=lambda e: e["t"])
    return entries
