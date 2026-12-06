"""Coach diction (issue #15, phase 4): which words of the lyrics were hard to understand in the take.

The take is aligned with the lyrics, phrase by phrase, by the same local model that syncs the
karaoke (MMS forced alignment). For each word we get how clearly its letters were heard (mean
letter probability). Singing always lowers it, so each word is compared with the same word sung
by the original singer: "unclear" means much less clear than the original (and not clear in
absolute terms), with at least 3 letters.
"""
from __future__ import annotations

from collections.abc import Callable

import numpy as np

from .. import forced_align
from .analysis import Phrase

MIN_LETTERS = 3
RELATIVE = 0.45  # below this fraction of the original's clarity
CLEAR_ENOUGH = 0.35  # at or above this it is never "unclear"
MAX_WORDS = 12


def _letters(word: str) -> int:
    return sum(1 for ch in word if forced_align.letter_key(ch))


def _words(emission, phrases: list[Phrase], start: float, end: float, speed: float, align_fn: Callable) -> list[dict]:  # noqa: ANN001
    """Every word (>= MIN_LETTERS letters) of the phrases inside [start, end): clarity and song time."""
    frames = int(emission.shape[0])
    fs = forced_align.FRAME_S
    words: list[dict] = []
    for p in phrases:
        if p.e <= start or p.s >= end or not p.text.strip():
            continue
        a, b = (max(start, p.s - 0.4) - start) / speed, (min(end, p.e + 0.6) - start) / speed
        lo, hi = max(0, int(a / fs)), min(frames, int(b / fs))
        if hi - lo < 10:
            continue
        line = align_fn([p.text], emission[lo:hi], lo)[0]
        if line is None:
            continue
        for wi, (token, w) in enumerate(zip(p.text.split(), line["words"])):
            if w.get("p") is None or w.get("s") is None or _letters(token) < MIN_LETTERS:
                continue
            words.append({"phrase": p.index, "i": wi, "word": token.strip(".,!?;:\"'()"), "p": float(w["p"]), "at": round(start + w["s"] * speed, 2)})
    return words


def diction(
    emission,  # noqa: ANN001  [frames, letters] log-probs of the take
    phrases: list[Phrase],
    *,
    start: float,
    end: float,
    speed: float = 1.0,
    ref_emission=None,  # noqa: ANN001  the original vocal over the same song stretch [start, end)
    align_fn: Callable | None = None,
) -> dict | None:
    """Unclear words of the take (song time), the clarity score (0-100) and a problem entry, or None."""
    align_fn = align_fn or forced_align._align_texts  # noqa: SLF001
    words = _words(emission, phrases, start, end, speed, align_fn)
    if len(words) < 4:
        return None
    ref = {(w["phrase"], w["i"]): w["p"] for w in _words(ref_emission, phrases, start, end, 1.0, align_fn)} if ref_emission is not None else {}
    median = float(np.median([w["p"] for w in words]))

    def unclear_word(w: dict) -> bool:
        if w["p"] >= CLEAR_ENOUGH:
            return False
        base = ref.get((w["phrase"], w["i"]))
        # Without the original, fall back to the singer's own median clarity.
        return w["p"] < RELATIVE * (base if base is not None else median)

    unclear = sorted((w for w in words if unclear_word(w)), key=lambda w: w["p"])
    clarity = int(round(100 * (1 - len(unclear) / len(words))))
    by_phrase: dict[int, int] = {}
    for w in unclear:
        by_phrase[w["phrase"]] = by_phrase.get(w["phrase"], 0) + 1
    problem = None
    if clarity < 90 and unclear:
        problem = {
            "kind": "diction", "points": round((100 - clarity) / 5, 1), "notes": len(unclear),
            "phrases": [k for k, _ in sorted(by_phrase.items(), key=lambda kv: -kv[1])][:4],
            "at": unclear[0]["at"], "words": [w["word"] for w in unclear[:6]],
        }
    return {
        "clarity": clarity, "total": len(words),
        "unclear": [{k: (round(v, 3) if k == "p" else v) for k, v in w.items() if k != "i"} for w in unclear[:MAX_WORDS]],
        "problem": problem,
    }
