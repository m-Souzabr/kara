"""Coach diagnosis on synthetic takes (issue #15): each defect must be found, measured and placed."""
import numpy as np
import pytest

from app.services.coach import analysis, contour
from app.services.coach.analysis import Phrase
from app.services.coach.contour import FRAME_S, Contour

# Four phrases of four notes (0.6 s each, 0.2 s rest between notes, 1.5 s between phrases).
MELODY = [60, 62, 64, 67, 64, 65, 67, 72, 59, 60, 62, 64, 67, 69, 71, 72]
DURATION = 30.0


def melody_notes():
    notes, t = [], 1.0
    for i, m in enumerate(MELODY):
        notes.append({"t": round(t, 3), "d": 0.6, "midi": float(m)})
        t += 0.8 + (1.5 if i % 4 == 3 else 0)
    return notes


NOTES = melody_notes()
PHRASES = [Phrase(i, NOTES[4 * i]["t"], NOTES[4 * i + 3]["t"] + 0.6, f"frase {i}") for i in range(4)]


def render(notes, *, delay=0.0, cents=0.0, octave=0, scoop=(), wobble=(), flat_end=(), missing=(), short=(), high_flat=0.0):
    """A frame contour as the singer would produce it."""
    midi = np.full(int(DURATION / FRAME_S), np.nan)
    for i, n in enumerate(notes):
        if i in missing:
            continue
        start = n["t"] + delay
        d = n["d"] * (0.5 if i in short else 1.0)
        i0, i1 = int(round(start / FRAME_S)), int(round((start + d) / FRAME_S))
        k = np.arange(i1 - i0)
        base = n["midi"] + 12 * octave + cents / 100
        if n["midi"] >= 69:
            base += high_flat / 100
        values = np.full(len(k), base)
        if i in scoop:
            values[:10] = base - np.linspace(1.5, 0, 10)
        if i in wobble:
            values += 0.7 * np.sin(2 * np.pi * 2.3 * k * FRAME_S) * np.sign(np.sin(k * 0.9))
        if i in flat_end:
            tail = len(k) * 3 // 5
            values[tail:] -= np.linspace(0, 1.2, len(k) - tail)
        midi[i0:i1] = values
    return Contour(0.0, midi, np.zeros(len(midi)))


REF = render(NOTES)


def run(user, **kw):
    return analysis.analyze(user, REF, NOTES, PHRASES, start=0, end=DURATION, **kw)


def kinds(result):
    return [p["kind"] for p in result["problems"]]


def test_perfect_take_scores_high_and_has_no_problems():
    r = run(render(NOTES))
    assert r["score"] >= 98
    assert r["problems"] == []
    assert r["skills"]["timing"] == 100
    assert r["timing_bias_ms"] == 0
    assert [p["score"] for p in r["phrases"]] == [100, 100, 100, 100]


def test_octave_lower_is_not_an_error():
    r = run(render(NOTES, octave=-1))
    assert r["score"] >= 98 and r["octave"] == -1


def test_flat_singer_is_measured_in_cents():
    r = run(render(NOTES, cents=-60))
    assert kinds(r)[0] == "flat"
    assert r["problems"][0]["cents"] == pytest.approx(-60, abs=3)
    assert r["skills"]["pitch"] < 75


def test_late_entries_are_measured_in_ms():
    r = run(render(NOTES, delay=0.18))
    assert r["timing_bias_ms"] == pytest.approx(180, abs=15)
    assert "late" in kinds(r)
    late = next(p for p in r["problems"] if p["kind"] == "late")
    assert late["ms"] == pytest.approx(180, abs=15)


def test_early_entries():
    r = run(render(NOTES, delay=-0.15))
    assert "early" in kinds(r)


def test_scoop_is_found_on_the_right_phrase():
    r = run(render(NOTES, scoop=(4, 5, 6, 7)))  # phrase 1: every note
    scoop = next(p for p in r["problems"] if p["kind"] == "scoop")
    assert scoop["phrases"][0] == 1
    assert r["phrases"][1]["cause"] == "scoop"


def test_scoop_copied_from_the_original_is_not_flagged():
    ref = render(NOTES, scoop=(4, 5, 6, 7))
    r = analysis.analyze(render(NOTES, scoop=(4, 5, 6, 7)), ref, NOTES, PHRASES, start=0, end=DURATION)
    assert "scoop" not in kinds(r)


def test_wobble_and_flat_endings():
    r = run(render(NOTES, wobble=(8, 9, 10, 11)))
    assert "unstable" in kinds(r)
    assert r["skills"]["stability"] < 90
    r = run(render(NOTES, flat_end=tuple(range(16))))
    assert "flat_end" in kinds(r)
    assert next(p for p in r["problems"] if p["kind"] == "flat_end")["cents"] < -35


def test_missed_and_short_notes():
    r = run(render(NOTES, missing=(12, 13, 14, 15)))
    assert kinds(r)[0] == "missed" and r["notes_missed"] == 4
    assert r["phrases"][3]["score"] < 30 and r["phrases"][3]["cause"] == "missed"
    r = run(render(NOTES, short=tuple(range(16))))
    assert "short" in kinds(r)


def test_problems_only_on_high_notes_are_reported_as_register():
    r = run(render(NOTES, high_flat=-70))
    assert kinds(r)[0] == "flat_high"
    assert r["problems"][0]["from_midi"] >= 67


def test_range_and_partial_takes():
    r = analysis.analyze(render(NOTES), REF, NOTES, PHRASES, start=6.0, end=13.0, voice=(55, 70))
    assert 0 < r["notes_total"] < 16
    assert {p["index"] for p in r["phrases"]} <= {1, 2}
    assert r["range"] == {"above": sum(1 for n in r["notes"] if n["midi"] > 70), "below": 0}
    assert r["curves"]["user"][0][0] >= 6.0


def test_phrases_from_notes_without_lyrics():
    r = analysis.analyze(render(NOTES), REF, NOTES, [], start=0, end=DURATION)
    assert len(r["phrases"]) == 4


def test_pyin_contour_of_a_sine_is_accurate():
    sr = contour.SR
    t = np.arange(int(sr * 1.5)) / sr
    y = 0.3 * np.sin(2 * np.pi * 220.0 * t)  # A3 = MIDI 57
    c = contour.contour_from_signal(y, t0=10.0)
    voiced = c.midi[~np.isnan(c.midi)]
    assert len(voiced) > 100
    assert float(np.median(voiced)) == pytest.approx(57.0, abs=0.05)  # within 5 cents
    assert c.times()[0] == 10.0
