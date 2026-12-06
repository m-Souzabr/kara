"""Coach diagnosis (issue #15): compare a sung take with the original vocal, note by note and phrase by phrase.

Everything here is pure (contours in, dict out) so it can be tested with synthetic takes.

Per reference note we measure:
- pitch: cents from the target (any octave; singing an octave lower is not an error), frame by frame;
- attack: scoop from below / overshoot from above in the first 100 ms, unless the original does the same;
- stability: wobble in the sustained part, compared with the original's own vibrato;
- end drift: pitch falling (or rising) at the end of long notes;
- timing: entry delay against the original, for notes that start after a rest;
- short: long notes released too early (often lack of breath).

Each note's lost points go to one cause, so the causes that cost the most become the main problems.
"""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from .contour import FRAME_S, Contour

PITCH_W, TIMING_W, STABILITY_W = 0.6, 0.25, 0.15
GOOD_CENTS = 30  # full credit inside ±30 cents
ZERO_CENTS = 100  # no credit beyond ±100 cents
GOOD_MS, ZERO_MS = 0.07, 0.32
ATTACK_S = 0.1
MISSED_VOICED = 0.25
REST_BEFORE_ONSET_S = 0.15
PHRASE_GAP_S = 0.8
CHART_STEP = 2  # chart curves every 20 ms


@dataclass(frozen=True)
class Phrase:
    index: int
    s: float
    e: float
    text: str


def _clip01(x: float) -> float:
    return float(min(1.0, max(0.0, x)))


def _pitch_credit(cents: np.ndarray) -> np.ndarray:
    return np.clip(1 - (np.abs(cents) - GOOD_CENTS) / (ZERO_CENTS - GOOD_CENTS), 0, 1)


def _timing_credit(dt: float) -> float:
    return _clip01(1 - (abs(dt) - GOOD_MS) / (ZERO_MS - GOOD_MS))


def smooth(contour: Contour, frames: int = 15) -> Contour:
    """Moving average over voiced frames (150 ms): removes vibrato so two singers can be compared."""
    midi = contour.midi
    voiced = ~np.isnan(midi)
    kernel = np.ones(frames)
    total = np.convolve(np.where(voiced, midi, 0.0), kernel, mode="same")
    count = np.convolve(voiced.astype(float), kernel, mode="same")
    out = np.where(voiced & (count > 0), total / np.maximum(count, 1), np.nan)
    return Contour(contour.t0, out, contour.rms)


def _aligned(user: Contour, ref: Contour, a: float, b: float, lag: float) -> tuple[np.ndarray, np.ndarray]:
    """Same-length frames: the reference on [a, b) and the singer on [a + lag, b + lag)."""
    _, r = ref.window(a, b)
    _, u = user.window(a + lag, b + lag)
    n = min(len(r), len(u))
    return u[:n], r[:n]


def entry_lag(user: Contour, ref: Contour, t: float, shift: int) -> float | None:
    """How late (s) the singer enters a note that starts after a rest, by sliding the singer's
    voicing/pitch pattern over the original's around the entry. None when there is no clear entry."""
    lead, tail = 0.2, 0.4
    _, r = ref.window(t - lead, t + tail)
    k = int(round(lead / FRAME_S))
    if len(r) < k + 20 or np.isnan(r[:k]).mean() < 0.6 or (~np.isnan(r[k : k + 20])).mean() < 0.6:
        return None
    best, best_lag = -1.0, 0
    for lag in range(-30, 46):
        _, u = user.window(t - lead + lag * FRAME_S, t + tail + lag * FRAME_S)
        if len(u) < len(r):
            continue
        u = u[: len(r)]
        uv, rv = ~np.isnan(u), ~np.isnan(r)
        both = uv & rv
        folded = np.abs(((u[both] - r[both] - shift) + 6) % 12 - 6)
        score = (np.sum(~uv & ~rv) + np.sum(folded < 1.0) + 0.5 * np.sum(folded >= 1.0)) / len(r)
        if score > best + 0.005 or (abs(score - best) <= 0.005 and abs(lag) < abs(best_lag)):
            best, best_lag = max(best, score), lag
    return best_lag * FRAME_S if best >= 0.7 else None


def _drift(cents: np.ndarray) -> float | None:
    if len(cents) < 20:
        return None
    half, quarter = len(cents) // 2, max(1, len(cents) // 4)
    return float(np.mean(cents[-quarter:]) - np.mean(cents[:half]))


def _voiced(x: np.ndarray) -> np.ndarray:
    return x[~np.isnan(x)]


def evaluate_note(note: dict, user: Contour, ref: Contour, user_s: Contour, ref_s: Contour, shift: int, lag: float) -> dict:
    """One reference note against the singer, who is compared `lag` seconds later (their phrase timing)."""
    t, d, m = float(note["t"]), float(note["d"]), float(note["midi"])
    out: dict = {"t": round(t, 3), "d": round(d, 3), "midi": round(m + shift, 2)}
    if note.get("dt") is not None:
        out["dt"] = note["dt"]
        out["timing"] = round(_timing_credit(note["dt"]), 3)

    u, r = _aligned(user_s, ref_s, t, t + d, lag)
    rv = ~np.isnan(r)
    vf = float((~np.isnan(u) & rv).sum() / max(1, rv.sum()))
    out["voiced"] = round(vf, 2)
    if vf < MISSED_VOICED:
        out.update(missed=True, score=0.0, cents=None)
        return out

    both = ~np.isnan(u) & rv
    octave = int(round(float(np.median(u[both] - r[both] - shift)) / 12))
    out["octave"] = octave
    diff = (u - r - shift - 12 * octave) * 100  # cents from the original singer, frame by frame
    attack = min(int(round(ATTACK_S / FRAME_S)), len(diff) // 3)
    steady = _voiced(np.where(both, diff, np.nan)[attack:])
    if len(steady) < 3:
        steady = _voiced(np.where(both, diff, np.nan))
    out["cents"] = round(float(np.median(steady)), 1)
    flags: list[str] = []

    # Attack (raw contours, vibrato included): scoop / overshoot the original does not do.
    if note.get("dt") is not None:
        ua, ra = _aligned(user, ref, t, t + min(d, 0.4), lag)
        ua, ra = ua - shift - 12 * octave, ra
        if len(_voiced(ua[:4])) >= 3 and len(_voiced(ua[attack:])) >= 3:
            a = 100 * (float(np.nanmean(ua[:4])) - float(np.nanmedian(ua[attack:])))
            ref_a = 100 * (float(np.nanmean(ra[:4])) - float(np.nanmedian(ra[attack:]))) if len(_voiced(ra[:4])) >= 3 and len(_voiced(ra[attack:])) >= 3 else 0.0
            if a < -60 and a - ref_a < -40:
                flags.append("scoop")
            elif a > 60 and a - ref_a > 40:
                flags.append("overshoot")
            out["attack"] = round(a, 1)
    # The attack counts only when it is a defect (a scoop the original also does is style).
    scored = _voiced(np.where(both, diff, np.nan)) if {"scoop", "overshoot"} & set(flags) else steady
    score = float(np.mean(_pitch_credit(scored))) * min(1.0, vf / 0.6)

    # Sustained part (raw contours): wobble and end drift, relative to the original.
    stability = None
    if d >= 0.4:
        ub, rb = _aligned(user, ref, t + 0.1, t + d - 0.08, lag)
        body, rbody = 100 * _voiced(ub), 100 * _voiced(rb)
        if len(body) >= 15:
            std, rstd = float(np.std(body)), float(np.std(rbody)) if len(rbody) >= 15 else 0.0
            stability = _clip01(1 - (std - max(25.0, rstd + 10)) / 50)
            if std > 35 and std > rstd + 15:
                flags.append("unstable")
            drift, rdrift = _drift(body), _drift(rbody) or 0.0
            if drift is not None and d >= 0.6:
                if drift < -35 and drift - rdrift < -25:
                    flags.append("flat_end")
                    stability = min(stability, _clip01(1 + (drift - rdrift + 25) / 60))
                elif drift > 35 and drift - rdrift > 25:
                    flags.append("sharp_end")
                    stability = min(stability, _clip01(1 - (drift - rdrift - 25) / 60))
                out["drift"] = round(drift - rdrift, 1)
            out["wobble"] = round(std, 1)
    if stability is not None:
        out["stability"] = round(stability, 3)

    # Released too early: the original still sings, the singer stopped.
    if d >= 0.5:
        ua, ra = _aligned(user, ref, t, t + d, lag)
        uv = np.flatnonzero(~np.isnan(ua))
        rv_idx = np.flatnonzero(~np.isnan(ra))
        if len(uv) and len(rv_idx) and uv[-1] < 0.7 * rv_idx[-1] and rv_idx[-1] > 0.8 * len(ra):
            flags.append("short")

    out["score"] = round(score, 3)
    out["flags"] = flags
    return out


def _pitch_cause(n: dict) -> str:
    if n.get("missed"):
        return "missed"
    flags = n.get("flags", [])
    for f in ("short", "scoop", "overshoot", "unstable", "flat_end", "sharp_end"):
        if f in flags:
            return f
    return "flat" if (n.get("cents") or 0) < 0 else "sharp"


def phrases_from_notes(notes: list[dict]) -> list[Phrase]:
    """Fallback phrases (no lyrics): notes separated by rests of PHRASE_GAP_S or more."""
    out: list[Phrase] = []
    group: list[dict] = []
    for n in notes:
        if group and float(n["t"]) - (float(group[-1]["t"]) + float(group[-1]["d"])) >= PHRASE_GAP_S:
            out.append(Phrase(len(out), float(group[0]["t"]), float(group[-1]["t"]) + float(group[-1]["d"]), ""))
            group = []
        group.append(n)
    if group:
        out.append(Phrase(len(out), float(group[0]["t"]), float(group[-1]["t"]) + float(group[-1]["d"]), ""))
    return out


def _phrase_of(t: float, phrases: list[Phrase]) -> int | None:
    best = None
    for p in phrases:
        if p.s - 0.25 <= t:
            best = p.index
        if t < p.e + 0.1 and p.s - 0.25 <= t:
            return p.index
    return best


def _score(parts: list[tuple[float, float | None]]) -> int | None:
    have = [(w, v) for w, v in parts if v is not None]
    if not have:
        return None
    return int(round(sum(w * v for w, v in have) / sum(w for w, _ in have)))


def _curve(contour: Contour, start: float, end: float, shift: float) -> list:
    times, midi = contour.window(start, end)
    return [[round(float(t), 2), None if np.isnan(v) else round(float(v) + shift, 2)] for t, v in zip(times[::CHART_STEP], midi[::CHART_STEP])]


def analyze(
    user: Contour,
    ref: Contour,
    notes: list[dict],
    phrases: list[Phrase],
    *,
    start: float,
    end: float,
    shift: int = 0,
    voice: tuple[float, float] | None = None,
) -> dict:
    """Full diagnosis of a take covering song time [start, end)."""
    notes = sorted((n for n in notes if start <= float(n["t"]) and float(n["t"]) + float(n["d"]) <= end + 0.05), key=lambda n: n["t"])
    if not phrases:
        phrases = phrases_from_notes(notes)
    phrases = [p for p in phrases if p.e > start and p.s < end]

    # Pass 1: entries after rests (timing), grouped by phrase.
    entries: list[float | None] = []
    for i, n in enumerate(notes):
        prev = notes[i - 1] if i else None
        after_rest = prev is None or float(prev["t"]) + float(prev["d"]) < float(n["t"]) - REST_BEFORE_ONSET_S
        entries.append(entry_lag(user, ref, float(n["t"]), shift) if after_rest else None)
    phrase_of = [_phrase_of(float(n["t"]), phrases) for n in notes]
    all_dts = [e for e in entries if e is not None]
    global_lag = float(np.median(all_dts)) if all_dts else 0.0
    phrase_lag: dict = {}
    for ph, e in zip(phrase_of, entries):
        if e is not None:
            phrase_lag.setdefault(ph, []).append(e)

    # Pass 2: pitch etc., comparing each phrase at the singer's own timing (no double penalty).
    user_s, ref_s = smooth(user), smooth(ref)
    evaluated: list[dict] = []
    for n, ph, e in zip(notes, phrase_of, entries):
        lag = float(np.median(phrase_lag[ph])) if ph in phrase_lag else global_lag
        ev = evaluate_note({**n, "dt": None if e is None else round(e, 3)}, user, ref, user_s, ref_s, shift, lag)
        ev["phrase"] = ph
        evaluated.append(ev)

    total_d = sum(n["d"] for n in evaluated) or 1.0
    timed = [n for n in evaluated if "timing" in n]
    stab = [n for n in evaluated if "stability" in n]
    voiced_notes = [n for n in evaluated if not n.get("missed")]
    sung = sum(n["d"] * n["voiced"] for n in evaluated) / total_d

    pitch = 100 * sum(n["score"] * n["d"] for n in evaluated) / total_d if evaluated else None
    timing = 100 * float(np.mean([n["timing"] for n in timed])) if len(timed) >= 2 else None
    stability = 100 * float(np.mean([n["stability"] for n in stab])) if stab else None
    skills = {
        "pitch": None if pitch is None else int(round(pitch)),
        "timing": None if timing is None else int(round(timing)),
        "stability": None if stability is None else int(round(stability)),
    }
    overall = _score([(PITCH_W, pitch), (TIMING_W, timing), (STABILITY_W, stability)])

    # Register: where on the scale the singer loses points.
    targets = np.array([n["midi"] for n in evaluated]) if evaluated else np.empty(0)
    high_from = float(np.percentile(targets, 75)) if len(targets) >= 8 else None
    low_to = float(np.percentile(targets, 25)) if len(targets) >= 8 else None

    # Points lost per cause (in points of the overall score).
    weights = {"pitch": PITCH_W, "timing": TIMING_W, "stability": STABILITY_W}
    active = sum(w for k, w in weights.items() if skills[k] is not None) or 1.0
    causes: dict[str, dict] = {}

    def charge(kind: str, points: float, note: dict) -> None:
        c = causes.setdefault(kind, {"kind": kind, "points": 0.0, "notes": 0, "phrases": {}, "worst": None, "items": []})
        c["points"] += points
        c["notes"] += 1
        c["items"].append(note)
        if note.get("phrase") is not None:
            c["phrases"][note["phrase"]] = c["phrases"].get(note["phrase"], 0.0) + points
        if c["worst"] is None or points > c["worst"][0]:
            c["worst"] = (points, note["t"])

    for n in evaluated:
        lost = (1 - n["score"]) * n["d"] / total_d * 100 * PITCH_W / active
        if lost > 0.01:
            kind = _pitch_cause(n)
            if kind in ("flat", "sharp") and high_from is not None and n["midi"] >= high_from:
                kind += "_high"
            elif kind in ("flat", "sharp") and low_to is not None and n["midi"] <= low_to:
                kind += "_low"
            charge(kind, lost, n)
        if "stability" in n and stab:
            lost = (1 - n["stability"]) / len(stab) * 100 * STABILITY_W / active
            if lost > 0.01:
                flags = n.get("flags", [])
                charge(next((f for f in ("flat_end", "sharp_end") if f in flags), "unstable"), lost, n)
        if "timing" in n and len(timed) >= 2:
            lost = (1 - n["timing"]) / len(timed) * 100 * TIMING_W / active
            if lost > 0.01:
                charge("late" if n["dt"] > 0 else "early", lost, n)

    # Merge the register split back when it is not what matters (keeps advice simple).
    for base in ("flat", "sharp"):
        parts = [causes.get(base), causes.get(base + "_high"), causes.get(base + "_low")]
        if sum(1 for p in parts if p) > 1:
            biggest = max((p for p in parts if p), key=lambda p: p["points"])
            if biggest["points"] < 0.6 * sum(p["points"] for p in parts if p):
                merged = {"kind": base, "points": 0.0, "notes": 0, "phrases": {}, "worst": None, "items": []}
                for p in parts:
                    if not p:
                        continue
                    causes.pop(p["kind"], None)
                    merged["points"] += p["points"]
                    merged["notes"] += p["notes"]
                    merged["items"] += p["items"]
                    for k, v in p["phrases"].items():
                        merged["phrases"][k] = merged["phrases"].get(k, 0.0) + v
                    if merged["worst"] is None or p["worst"][0] > merged["worst"][0]:
                        merged["worst"] = p["worst"]
                causes[base] = merged

    problems = []
    for c in sorted(causes.values(), key=lambda c: -c["points"]):
        if c["points"] < 1.0:
            continue
        kind = c["kind"]
        related = c["items"]
        problem = {
            "kind": kind,
            "points": round(c["points"], 1),
            "notes": c["notes"],
            "phrases": [k for k, _ in sorted(c["phrases"].items(), key=lambda kv: -kv[1])][:4],
            "at": round(c["worst"][1], 2) if c["worst"] else None,
        }
        if kind in ("late", "early"):
            dts = [n["dt"] for n in related if "dt" in n]
            problem["ms"] = int(round(1000 * float(np.median(dts)))) if dts else None
        elif kind.startswith(("flat", "sharp")) and not kind.endswith("_end"):
            cents = [n["cents"] for n in related if n.get("cents") is not None]
            problem["cents"] = int(round(float(np.median(cents)))) if cents else None
        elif kind.endswith("_end"):
            drifts = [n["drift"] for n in related if "drift" in n]
            problem["cents"] = int(round(float(np.median(drifts)))) if drifts else None
        if kind.endswith("_high") and high_from is not None:
            problem["from_midi"] = round(high_from)
        if kind.endswith("_low") and low_to is not None:
            problem["to_midi"] = round(low_to)
        problems.append(problem)

    phrase_out = []
    for p in phrases:
        mine = [n for n in evaluated if n.get("phrase") == p.index]
        if not mine:
            continue
        d = sum(n["d"] for n in mine)
        ppitch = 100 * sum(n["score"] * n["d"] for n in mine) / d
        ptimed = [n["timing"] for n in mine if "timing" in n]
        pscore = _score([(0.75, ppitch), (0.25, 100 * float(np.mean(ptimed)) if ptimed else None)])
        lost: dict[str, float] = {}
        for n in mine:
            if n["score"] < 0.9 or n.get("flags") or n.get("missed"):
                penalty = max(1 - n["score"], 0.1 if n.get("flags") else 0.0)
                lost[_pitch_cause(n)] = lost.get(_pitch_cause(n), 0.0) + penalty * n["d"]
            if n.get("timing", 1) < 0.7:
                k = "late" if n["dt"] > 0 else "early"
                lost[k] = lost.get(k, 0.0) + (1 - n["timing"]) * 0.3
        cents = [n["cents"] for n in mine if n.get("cents") is not None]
        dts = [n["dt"] for n in mine if "dt" in n]
        phrase_out.append({
            "index": p.index, "s": round(p.s, 2), "e": round(p.e, 2), "text": p.text, "score": pscore,
            "cause": max(lost, key=lost.get) if lost else None,
            "cents": int(round(float(np.median(cents)))) if cents else None,
            "ms": int(round(1000 * float(np.median(dts)))) if dts else None,
        })

    octaves = [n["octave"] for n in voiced_notes]
    above = below = 0
    if voice:
        above = sum(1 for n in evaluated if n["midi"] > voice[1])
        below = sum(1 for n in evaluated if n["midi"] < voice[0])
    dts_all = [n["dt"] for n in timed]
    return {
        "score": overall,
        "skills": skills,
        "sung": round(sung, 2),
        "notes_total": len(evaluated),
        "notes_missed": sum(1 for n in evaluated if n.get("missed")),
        "octave": int(np.median(octaves)) if octaves else 0,
        "timing_bias_ms": int(round(1000 * float(np.median(dts_all)))) if len(dts_all) >= 3 else None,
        "range": {"above": above, "below": below} if voice else None,
        "problems": problems,
        "phrases": phrase_out,
        "notes": evaluated,
        "frame_s": FRAME_S * CHART_STEP,
        "curves": {"user": _curve(user, start, end, 0), "ref": _curve(ref, start, end, shift)},
    }
