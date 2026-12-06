"""Coach progress (issue #15, phase 3): skills over time, weekly report, records, phrase history.

Pure functions over plain dicts (built from the database by the router) so they are easy to test.
"""
from __future__ import annotations

from collections import Counter, defaultdict
from datetime import datetime, timedelta

import numpy as np

TAKE_SKILLS = ("pitch", "timing", "stability")
# Skills measured by exercises: kind(s) that feed them.
EXERCISE_SKILLS = {"attack": ("attack",), "ear": ("ear", "interval"), "breath": ("breath",)}
WINDOW = 5
PLATEAU_TAKES = 8


def _mean(values: list[float]) -> int | None:
    return int(round(float(np.mean(values)))) if values else None


def _skill(values: list[float]) -> dict:
    """Current level = mean of the last WINDOW values; previous = the WINDOW before them."""
    cur, prev = values[-WINDOW:], values[-2 * WINDOW : -WINDOW]
    return {"value": _mean(cur), "previous": _mean(prev), "count": len(values)}


def _day(dt: datetime) -> str:
    return dt.date().isoformat()


def streak(days: set[str], today: datetime) -> int:
    """Consecutive days with practice, ending today (or yesterday, so the streak survives until tonight)."""
    d = today.date()
    if d.isoformat() not in days:
        d -= timedelta(days=1)
    n = 0
    while d.isoformat() in days:
        n += 1
        d -= timedelta(days=1)
    return n


def summary(takes: list[dict], runs: list[dict], now: datetime) -> dict:
    """takes: ready takes, oldest first: {id, song_id, song_title, at, start, end, speed, score, skills, problems, phrases}.
    runs: exercise runs, oldest first: {kind, level, score, passed, at}."""
    timeline = [
        {"id": t["id"], "at": t["at"].isoformat(), "song_id": t["song_id"], "song_title": t["song_title"], "score": t["score"],
         **{k: (t["skills"] or {}).get(k) for k in TAKE_SKILLS}}
        for t in takes if t["score"] is not None
    ]

    skills = {k: _skill([p[k] for p in timeline if p[k] is not None]) for k in TAKE_SKILLS}
    for skill, kinds in EXERCISE_SKILLS.items():
        skills[skill] = _skill([r["score"] for r in runs if r["kind"] in kinds])

    week_ago, two_weeks = now - timedelta(days=7), now - timedelta(days=14)

    def window(items: list[dict], a: datetime, b: datetime) -> list[dict]:
        return [x for x in items if a <= x["at"] < b]

    def minutes(ts: list[dict]) -> int:
        return int(round(sum(max(0.0, (t["end"] - t["start"]) / (t["speed"] or 1)) for t in ts) / 60))

    this_t, prev_t = window(takes, week_ago, now + timedelta(seconds=1)), window(takes, two_weeks, week_ago)
    this_r, prev_r = window(runs, week_ago, now + timedelta(seconds=1)), window(runs, two_weeks, week_ago)

    # What costs the most points lately, and whether it is getting better.
    def costs(ts: list[dict]) -> Counter:
        c: Counter = Counter()
        for t in ts:
            for p in t["problems"]:
                c[p["kind"]] += p["points"]
        return c

    now_costs, before_costs = costs(this_t), costs(prev_t)
    focus = None
    if now_costs:
        kind, pts = now_costs.most_common(1)[0]
        per_take_now = pts / max(1, len(this_t))
        per_take_before = before_costs.get(kind, 0.0) / len(prev_t) if prev_t else None
        focus = {"kind": kind, "points": round(per_take_now, 1), "before": None if per_take_before is None else round(per_take_before, 1)}

    days = {_day(x["at"]) for x in [*takes, *runs]}
    week = {
        "takes": len(this_t), "takes_before": len(prev_t),
        "exercises": len(this_r), "exercises_before": len(prev_r),
        "minutes": minutes(this_t), "minutes_before": minutes(prev_t),
        "score": _mean([t["score"] for t in this_t if t["score"] is not None]),
        "score_before": _mean([t["score"] for t in prev_t if t["score"] is not None]),
        "active_days": len({_day(x["at"]) for x in [*this_t, *this_r]}),
        "streak": streak(days, now),
        "focus": focus,
    }

    # Records and gains per song (first take -> best take).
    by_song: dict[str, list[dict]] = defaultdict(list)
    for t in takes:
        if t["score"] is not None:
            by_song[t["song_id"]].append(t)
    songs = []
    for song_id, ts in by_song.items():
        best = max(ts, key=lambda t: (t["score"], t["at"]))
        songs.append({
            "song_id": song_id, "song_title": ts[-1]["song_title"], "takes": len(ts),
            "first": ts[0]["score"], "best": best["score"], "best_take": best["id"], "last": ts[-1]["score"],
            "gain": best["score"] - ts[0]["score"], "last_at": ts[-1]["at"].isoformat(),
        })
    songs.sort(key=lambda s: s["last_at"], reverse=True)

    # Plateau: the last takes stopped improving although the singer keeps practising.
    recent = [t["score"] for t in takes if t["score"] is not None and t["at"] >= now - timedelta(days=21)][-PLATEAU_TAKES:]
    plateau = False
    if len(recent) >= PLATEAU_TAKES:
        slope = float(np.polyfit(np.arange(len(recent)), recent, 1)[0])
        plateau = slope < 0.3 and (max(recent) - min(recent)) <= 12

    levels: dict[str, dict] = {}
    for r in runs:
        levels[r["kind"]] = {"level": r["level"], "score": r["score"], "passed": r["passed"], "at": r["at"].isoformat()}

    return {"timeline": timeline, "skills": skills, "week": week, "songs": songs, "plateau": plateau, "exercises": levels}


def phrase_history(takes: list[dict]) -> dict:
    """Per lyrics line: every score it got (oldest first), its first and best take. takes: one song, oldest first."""
    out: dict[int, dict] = {}
    for t in takes:
        for p in t["phrases"]:
            if p.get("score") is None:
                continue
            h = out.setdefault(p["index"], {"index": p["index"], "text": p.get("text", ""), "scores": [], "first_take": t["id"], "best_take": t["id"], "best": p["score"]})
            h["scores"].append({"take_id": t["id"], "at": t["at"].isoformat(), "score": p["score"]})
            if p["score"] >= h["best"]:
                h["best"], h["best_take"] = p["score"], t["id"]
    return {str(k): v for k, v in sorted(out.items())}
