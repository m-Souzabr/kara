"""Coach daily plan and spaced repetition (issue #15, phase 4)."""
from datetime import datetime, timedelta, timezone

from app.services.coach import plan

NOW = datetime(2026, 12, 6, 20, 0, tzinfo=timezone.utc)


def take(i, days_ago, phrases, song="a"):
    return {"id": i, "song_id": song, "song_title": song.upper(), "at": NOW - timedelta(days=days_ago, hours=i % 3),
            "start": 0, "end": 30, "speed": 1, "score": 80, "skills": {}, "problems": [], "phrases": phrases}


def ph(index, score):
    return {"index": index, "score": score, "text": f"linha {index}"}


def test_intervals_grow_with_good_takes_and_weak_comes_back():
    takes = [
        take(1, 10, [ph(0, 90), ph(1, 60), ph(2, 90)]),
        take(2, 5, [ph(0, 92), ph(2, 90)]),
        take(3, 2, [ph(0, 95), ph(2, 72)]),
    ]
    s = {p["index"]: p for p in plan.schedule(takes, NOW)}
    assert s[1]["due"] and s[1]["streak"] == 0  # weak (60): today
    assert s[0]["streak"] == 3 and not s[0]["due"]  # 3 good in a row: 7 days after the last
    assert s[0]["due_at"].startswith((NOW - timedelta(days=2) + timedelta(days=7)).date().isoformat())
    assert s[2]["streak"] == 0 and s[2]["due"]  # 72: not good, not weak -> gap 0
    assert [p["index"] for p in plan.schedule(takes, NOW)][:2] == [1, 2]  # due first, weakest first


def test_daily_plan_steps_and_done_marks():
    takes = [take(1, 3, [ph(0, 60), ph(1, 75), ph(2, 95), ph(3, 90)]), take(2, 0, [ph(1, 80)]), take(3, 0, [ph(i, 95) for i in range(5)], song="b")]
    runs = [{"kind": "warmup", "level": 1, "score": 70, "passed": True, "at": NOW - timedelta(hours=1)}]
    p = plan.daily_plan(takes, runs, {"kind": "flat_high", "points": 5, "before": None}, False, 15, NOW)
    kinds = [(s["kind"], s.get("drill") or s.get("mode")) for s in p["steps"]]
    assert kinds[:2] == [("drill", "warmup"), ("drill", "passaggio")]
    assert p["steps"][0]["done"] and not p["steps"][1]["done"]
    phrases = [s for s in p["steps"] if s["kind"] == "phrase"]
    assert [(s["index"], s["mode"]) for s in phrases[:2]] == [(0, "slow"), (1, "fade")]
    assert phrases[1]["done"]  # phrase 1 sung today
    assert phrases[-1]["mode"] == "challenge" and phrases[-1]["index"] in (2, 3)
    assert p["done"] == 2 and p["minutes"] == 15


def test_plan_without_history_and_plateau():
    p = plan.daily_plan([], [], None, False, 10, NOW)
    assert [s.get("drill") for s in p["steps"]] == ["warmup", "long_note"]
    takes = [take(1, 1, [ph(0, 80)])]
    p = plan.daily_plan(takes, [], None, True, 12, NOW)
    assert p["minutes"] == 10 and p["steps"][-1]["mode"] == "slow"
