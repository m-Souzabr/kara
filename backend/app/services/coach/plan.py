"""Coach daily plan (issue #15, phase 4): spaced repetition of phrases plus focused exercises.

A phrase comes back after a gap that grows with each good take in a row (score >= GOOD):
0 -> today, 1 -> 1 day, 2 -> 3 days, 3 -> 7 days, 4 -> 14 days, 5+ -> 30 days. A weak take
(score < WEAK) brings it back today. The plan for a session of N minutes is: warm-up, one exercise
for the problem that costs the most this week, the phrases that are due (weakest first) and, in
longer sessions, a challenge (a phrase sung without the guide voice).
"""
from __future__ import annotations

from datetime import datetime, timedelta

GOOD = 85
WEAK = 70
INTERVALS = [0, 1, 3, 7, 14, 30]
PHRASES_FOR = {10: 1, 15: 2, 20: 3}
FOCUSED = 3  # phrases in a take that counts as practising them

# Problem -> exercise that trains it.
DRILL_FOR = {
    "scoop": "attack", "overshoot": "attack",
    "unstable": "long_note", "flat_end": "long_note", "sharp_end": "long_note", "short": "breath",
    "flat": "interval", "sharp": "interval", "flat_low": "long_note", "sharp_low": "long_note",
    "flat_high": "passaggio", "sharp_high": "passaggio",
    "late": "ear", "early": "ear", "missed": "ear",
}
EXERCISE_SKILL_KINDS = {"attack": "attack", "ear": "ear", "breath": "breath"}


def schedule(takes: list[dict], now: datetime) -> list[dict]:
    """Every phrase ever sung, with when it is due. takes: ready takes, oldest first (see progress.summary)."""
    phrases: dict[tuple[str, int], dict] = {}
    for t in takes:
        for p in t["phrases"]:
            if p.get("score") is None:
                continue
            key = (t["song_id"], p["index"])
            h = phrases.setdefault(key, {"song_id": t["song_id"], "song_title": t["song_title"], "index": p["index"], "text": p.get("text", ""), "scores": []})
            h["scores"].append((t["at"], p["score"]))
    out = []
    for h in phrases.values():
        scores = h.pop("scores")
        last_at, last = scores[-1]
        streak = 0
        for _, s in reversed(scores):
            if s < GOOD:
                break
            streak += 1
        gap = 0 if last < WEAK else INTERVALS[min(streak, len(INTERVALS) - 1)]
        due_at = last_at + timedelta(days=gap)
        out.append({
            **h, "last": last, "last_at": last_at.isoformat(), "times": len(scores), "streak": streak,
            "due_at": due_at.isoformat(), "due": due_at.date() <= now.date(),
        })
    out.sort(key=lambda x: (not x["due"], x["last"], x["due_at"]))
    return out


def _mode(last: int) -> str:
    return "slow" if last < WEAK else "fade" if last < GOOD else "challenge"


def daily_plan(takes: list[dict], runs: list[dict], focus: dict | None, plateau: bool, minutes: int, now: datetime) -> dict:
    minutes = min(PHRASES_FOR, key=lambda m: abs(m - minutes))
    today = now.date()
    runs_today = {r["kind"] for r in runs if r["at"].date() == today}
    # A phrase counts as practised today only in a focused take (a few phrases), not in a full run-through.
    sung_today = {(t["song_id"], p["index"]) for t in takes if t["at"].date() == today and len(t["phrases"]) <= FOCUSED for p in t["phrases"]}

    steps: list[dict] = [{"kind": "drill", "drill": "warmup", "minutes": 2, "reason": "warmup", "done": "warmup" in runs_today}]

    # The exercise for this week's most expensive problem; else the weakest exercise skill.
    drill, reason = None, None
    if focus:
        drill, reason = DRILL_FOR.get(focus["kind"]), focus["kind"]
    if drill is None:
        last_scores: dict[str, int] = {}
        for r in runs:
            if r["kind"] in EXERCISE_SKILL_KINDS:
                last_scores[r["kind"]] = r["score"]
        drill = min(last_scores, key=last_scores.get) if last_scores else "long_note"
        reason = "weakest"
    steps.append({"kind": "drill", "drill": drill, "minutes": 3, "reason": reason, "done": drill in runs_today})

    sched = schedule(takes, now)
    due = [p for p in sched if p["due"]]
    count = PHRASES_FOR[minutes]
    for p in due[:count]:
        mode = "slow" if plateau else _mode(p["last"])
        steps.append({
            "kind": "phrase", "song_id": p["song_id"], "song_title": p["song_title"], "index": p["index"], "text": p["text"],
            "last": p["last"], "mode": mode, "minutes": 3, "reason": "due", "done": (p["song_id"], p["index"]) in sung_today,
        })
    if minutes >= 15:
        # Challenge: the best-known phrase not already in the plan, sung without the guide.
        planned = {(s.get("song_id"), s.get("index")) for s in steps}
        strong = [p for p in sched if p["last"] >= GOOD and (p["song_id"], p["index"]) not in planned]
        if strong:
            p = max(strong, key=lambda x: (x["streak"], x["last"]))
            steps.append({
                "kind": "phrase", "song_id": p["song_id"], "song_title": p["song_title"], "index": p["index"], "text": p["text"],
                "last": p["last"], "mode": "challenge", "minutes": 2, "reason": "challenge", "done": (p["song_id"], p["index"]) in sung_today,
            })
    return {
        "minutes": minutes, "steps": steps, "done": sum(1 for s in steps if s["done"]),
        "due_total": len(due), "next_due": next((p["due_at"] for p in sched if not p["due"]), None), "plateau": plateau,
    }
