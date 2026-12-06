"""Coach progress (issue #15, phase 3)."""
from datetime import datetime, timedelta, timezone

from app.services.coach import progress

NOW = datetime(2026, 12, 6, 20, 0, tzinfo=timezone.utc)


def take(i, days_ago, score, song="a", problems=(), phrases=()):
    return {
        "id": i, "song_id": song, "song_title": song.upper(), "at": NOW - timedelta(days=days_ago, minutes=i),
        "start": 0.0, "end": 60.0, "speed": 1.0, "score": score,
        "skills": {"pitch": score, "timing": score - 10, "stability": 90},
        "problems": list(problems), "phrases": list(phrases),
    }


def test_skills_week_streak_and_records():
    takes = [take(1, 12, 50, problems=[{"kind": "flat", "points": 10}]), take(2, 9, 60, problems=[{"kind": "flat", "points": 8}])]
    takes += [take(3, 2, 70, problems=[{"kind": "flat", "points": 4}, {"kind": "late", "points": 2}]), take(4, 1, 80, song="b"), take(5, 0, 75)]
    takes.sort(key=lambda t: t["at"])
    runs = [{"kind": "breath", "level": 1, "score": 60, "passed": False, "at": NOW - timedelta(days=1)},
            {"kind": "interval", "level": 2, "score": 85, "passed": True, "at": NOW}]
    s = progress.summary(takes, runs, NOW)
    assert [p["score"] for p in s["timeline"]] == [50, 60, 70, 80, 75]
    assert s["skills"]["pitch"] == {"value": 67, "previous": None, "count": 5}
    assert s["skills"]["breath"]["value"] == 60 and s["skills"]["ear"]["value"] == 85
    w = s["week"]
    assert (w["takes"], w["takes_before"], w["exercises"]) == (3, 2, 2)
    assert w["minutes"] == 3 and w["score"] == 75 and w["score_before"] == 55
    assert w["streak"] == 3 and w["active_days"] == 3
    assert w["focus"] == {"kind": "flat", "points": 1.3, "before": 9.0}
    a = next(x for x in s["songs"] if x["song_id"] == "a")
    assert (a["first"], a["best"], a["best_take"], a["last"], a["gain"]) == (50, 75, 5, 75, 25)
    assert s["exercises"]["interval"]["level"] == 2
    assert s["plateau"] is False


def test_plateau_and_streak_gap():
    takes = [take(i, 10 - i, 70 + (i % 3)) for i in range(10)]
    takes.sort(key=lambda t: t["at"])
    assert progress.summary(takes, [], NOW)["plateau"] is True
    assert progress.streak({"2026-12-05", "2026-12-04", "2026-12-02"}, NOW) == 2  # yesterday counts
    assert progress.streak({"2026-12-03"}, NOW) == 0


def test_phrase_history_first_and_best():
    takes = [take(1, 3, 60, phrases=[{"index": 2, "score": 50, "text": "x"}, {"index": 4, "score": 70}]),
             take(2, 2, 70, phrases=[{"index": 2, "score": 80, "text": "x"}]),
             take(3, 1, 65, phrases=[{"index": 2, "score": 75, "text": "x"}, {"index": 4, "score": None}])]
    takes.sort(key=lambda t: t["at"])
    h = progress.phrase_history(takes)
    assert list(h) == ["2", "4"]
    assert [x["score"] for x in h["2"]["scores"]] == [50, 80, 75]
    assert (h["2"]["first_take"], h["2"]["best_take"], h["2"]["best"]) == (1, 2, 80)
    assert len(h["4"]["scores"]) == 1
