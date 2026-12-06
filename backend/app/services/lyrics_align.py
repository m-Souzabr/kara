"""Align known lyrics to Whisper word timestamps (plan 6.7). Pure logic, no network."""
from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass
from difflib import SequenceMatcher

WEAK_COVERAGE = 0.30
WEAK_WARNING = "Alinhamento fraco; a letra pode estar fora de sincronia."
DEFAULT_WORD_DURATION = 0.4


@dataclass(frozen=True)
class Word:
    word: str
    start: float
    end: float


def normalize_token(text: str) -> str:
    """Lowercase, strip accents (NFKD) and punctuation."""
    decomposed = unicodedata.normalize("NFKD", text.lower())
    stripped = "".join(c for c in decomposed if not unicodedata.combining(c))
    return re.sub(r"[^\w]|_", "", stripped)


def split_lyrics(text: str) -> list[str]:
    """Non-empty trimmed lines (blank separator lines are dropped)."""
    return [ln.strip() for ln in (text or "").splitlines() if ln.strip()]


def tokenize_lines(lines: list[str]) -> list[tuple[str, int]]:
    """[(normalized_token, line_index)] keeping the line of each token."""
    out: list[tuple[str, int]] = []
    for i, line in enumerate(lines):
        for raw in line.split():
            tok = normalize_token(raw)
            if tok:
                out.append((tok, i))
    return out


def align_lines(lines: list[str], words: list[Word], fallback_duration: float = 0.0) -> tuple[list[dict], float]:
    """Return ([{"t": seconds, "text": line}], coverage 0..1)."""
    if not lines:
        return [], 0.0
    tokens = tokenize_lines(lines)
    total_tokens = len(tokens)
    heard = [(normalize_token(w.word), w) for w in words]
    heard = [(tok, w) for tok, w in heard if tok]

    # Lyric token index -> Whisper word, from SequenceMatcher anchors.
    anchor: dict[int, Word] = {}
    if tokens and heard:
        sm = SequenceMatcher(None, [t for t, _ in tokens], [t for t, _ in heard], autojunk=False)
        for a, b, size in sm.get_matching_blocks():
            for k in range(size):
                anchor[a + k] = heard[b + k][1]
    coverage = len(anchor) / total_tokens if total_tokens else 0.0

    # Per-line token positions.
    first_tok = [0] * len(lines)  # cumulative token count before each line
    line_tokens: list[list[int]] = [[] for _ in lines]
    for idx, (_, li) in enumerate(tokens):
        line_tokens[li].append(idx)
    running = 0
    for i, toks in enumerate(line_tokens):
        first_tok[i] = running
        running += len(toks)

    spoken = [w for _, w in heard]
    avg_dur = (sum(w.end - w.start for w in spoken) / len(spoken)) if spoken else DEFAULT_WORD_DURATION
    avg_dur = avg_dur if avg_dur > 0 else DEFAULT_WORD_DURATION
    span_start = spoken[0].start if spoken else 0.0
    span_end = spoken[-1].end if spoken else fallback_duration
    span = max(span_end - span_start, 1.0)
    rate = (len(spoken) / span) if spoken else (total_tokens / span)  # tokens per second
    rate = rate if rate > 0 else 2.0

    # Times for lines that have at least one anchored token.
    times: list[float | None] = [None] * len(lines)
    prev = 0.0
    for i, toks in enumerate(line_tokens):
        hit = next(((pos, t) for pos, t in enumerate(toks) if t in anchor), None)
        if hit is None:
            continue
        pos, t = hit
        times[i] = max(anchor[t].start - pos * avg_dur, prev, 0.0)
        prev = times[i]  # type: ignore[assignment]

    anchored = [i for i, t in enumerate(times) if t is not None]
    if not anchored:
        # Nothing matched: spread lines across the spoken span by token count.
        for i in range(len(lines)):
            times[i] = span_start + span * (first_tok[i] / max(total_tokens, 1))
    else:
        for i in range(len(lines)):
            if times[i] is not None:
                continue
            before = max((j for j in anchored if j < i), default=None)
            after = min((j for j in anchored if j > i), default=None)
            if before is not None and after is not None:
                span_t = times[after] - times[before]  # type: ignore[operator]
                span_n = max(first_tok[after] - first_tok[before], 1)
                times[i] = times[before] + span_t * (first_tok[i] - first_tok[before]) / span_n  # type: ignore[operator]
            elif before is not None:
                times[i] = times[before] + (first_tok[i] - first_tok[before]) / rate  # type: ignore[operator]
            else:
                times[i] = times[after] - (first_tok[after] - first_tok[i]) / rate  # type: ignore[index,operator]

    # Monotonic non-decreasing and >= 0.
    result: list[dict] = []
    last = 0.0
    for line, t in zip(lines, times):
        last = max(last, t or 0.0, 0.0)
        result.append({"t": round(last, 3), "text": line})
    return result, coverage


def words_to_lines(words: list[Word], max_words: int = 8, gap: float = 0.8) -> list[dict]:
    """Group transcribed words into display lines (for `whisper_only`)."""
    lines: list[dict] = []
    current: list[Word] = []

    def flush() -> None:
        if current:
            lines.append({"t": round(current[0].start, 3), "text": " ".join(w.word.strip() for w in current).strip()})
            current.clear()

    for w in words:
        if current and (w.start - current[-1].end > gap or len(current) >= max_words):
            flush()
        current.append(w)
        if re.search(r"[.!?]$", w.word.strip()):
            flush()
    flush()
    return lines
