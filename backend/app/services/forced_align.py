"""Letter-level lyrics alignment on the vocals stem (karaoke sync, #11 follow-up).

Uses the multilingual MMS forced-alignment model (torchaudio `MMS_FA`, runs locally, no API key):
the vocals are turned into per-frame letter probabilities (50 frames/s) and the lyrics text is
forced through them with CTC alignment, giving a start/end time for every letter. The whole song
is aligned in one pass with a "*" wildcard between lines, which absorbs ad-libs, instrumental
parts and anything sung that is not in the lyrics.

Output (`align.json`), one entry per lyrics line (None for blank lines):
    {"s", "e", "conf", "words": [{"s", "e", "c": [[s, e] | None per character of the word]}]}
Words are the line's whitespace-separated tokens and `c` follows the token's characters, so the
frontend can time any substring (syllable) of a word. `conf` is the mean letter probability.
Lines the global pass got wrong (low confidence, or stretched far beyond their LRC slot) are aligned
again alone, in a window placed by the LRC timestamp corrected by the drift of trusted neighbours.
"""
from __future__ import annotations

import json
import logging
import unicodedata
from dataclasses import dataclass
from pathlib import Path

log = logging.getLogger("karaoke.align")

SR = 16000
HOP = 320  # samples per emission frame (wav2vec2 conv stride) -> 50 frames/s
FRAME_S = HOP / SR
CHUNK_S = 30
CONTEXT_S = 1.0
STAR = "*"
MIN_CONF = 0.35  # mean letter probability below this -> line re-aligned alone
DRIFT_NEIGHBOURS = 6
WINDOW_BEFORE_S = 1.5
WINDOW_AFTER_S = 0.3
STRETCH_FACTOR = 1.6
MIN_STRETCH_S = 6.0
DROP_CONF = 0.08  # even after the local pass: not trustworthy, use the LRC timestamp
OVERLAP_S = 0.2
VERSION = 1

_model = None
_device = "cpu"
_dictionary: dict[str, int] | None = None


def letter_key(ch: str) -> str | None:
    """The model letter for one lyric character (accents stripped), or None if it is not pronounced."""
    base = "".join(c for c in unicodedata.normalize("NFKD", ch.lower()) if not unicodedata.combining(c))
    if len(base) == 1 and ("a" <= base <= "z" or base == "'"):
        return base
    return None


@dataclass
class _Tok:
    line: int
    word: int
    char: int  # index in the word's characters; -1 for the star between lines


def build_targets(lines: list[str], dictionary: dict[str, int]) -> tuple[list[int], list[_Tok]]:
    targets: list[int] = [dictionary[STAR]]
    where: list[_Tok] = [_Tok(-1, -1, -1)]
    for li, text in enumerate(lines):
        for wi, word in enumerate(text.split()):
            for ci, ch in enumerate(word):
                key = letter_key(ch)
                if key is not None and key in dictionary:
                    targets.append(dictionary[key])
                    where.append(_Tok(li, wi, ci))
        targets.append(dictionary[STAR])
        where.append(_Tok(-1, -1, -1))
    return targets, where


def _load_model():  # noqa: ANN202
    """MMS_FA (~1.2 GB, downloaded to ~/.cache/torch on first use). Apple GPU (MPS) when available."""
    global _model, _dictionary, _device
    if _model is None:
        import torch
        from torchaudio.pipelines import MMS_FA

        model = MMS_FA.get_model(with_star=True).eval()
        if torch.backends.mps.is_available():
            try:
                model, _device = model.to("mps"), "mps"
            except Exception:  # noqa: BLE001
                log.warning("MPS unavailable for the aligner; using the CPU")
        _model = model
        _dictionary = MMS_FA.get_dict(star=STAR)
    return _model, _dictionary


def _run_model(model, chunk):  # noqa: ANN001, ANN202
    global _model, _device
    try:
        em, _ = model(chunk.to(_device))
        return em[0].cpu()
    except Exception:  # noqa: BLE001
        if _device == "cpu":
            raise
        log.warning("Aligner failed on %s; retrying on the CPU", _device)
        _model, _device = model.to("cpu"), "cpu"
        em, _ = _model(chunk)
        return em[0]


def emissions(path: Path, offset: float = 0.0, duration: float | None = None):  # noqa: ANN201
    """Per-frame log-probabilities [frames, letters] for the file (or a stretch of it), computed in 30 s chunks."""
    import librosa
    import torch

    model, _ = _load_model()
    wave, _ = librosa.load(str(path), sr=SR, mono=True, offset=offset, duration=duration)
    total = len(wave)
    out = []
    step = CHUNK_S * SR
    ctx = int(CONTEXT_S * SR)
    with torch.inference_mode():
        for start in range(0, total, step):
            lo, hi = max(0, start - ctx), min(total, start + step + ctx)
            em = _run_model(model, torch.from_numpy(wave[lo:hi]).float()[None])
            model = _model
            first = round((start - lo) / HOP)
            count = round((min(start + step, total) - start) / HOP)
            out.append(em[first:first + count])
    return torch.cat(out)


def _align_texts(texts: list[str], emission, frame_offset: int = 0) -> list[dict | None]:  # noqa: ANN001
    """One CTC pass of `texts` (in order, "*" between them) over `emission`."""
    from .ctc import viterbi

    _, dictionary = _load_model() if _dictionary is None else (None, _dictionary)
    targets, where = build_targets(texts, dictionary)
    result: list[dict | None] = [None] * len(texts)
    if len(targets) <= len(texts) + 1 or emission.shape[0] < len(targets) * 2:
        return result
    spans = viterbi(emission.numpy() if hasattr(emission, "numpy") else emission, targets, blank=0)

    words: dict[tuple[int, int], list] = {}
    conf: dict[int, list[float]] = {}
    word_conf: dict[tuple[int, int], list[float]] = {}
    for tok, span in zip(where, spans):
        if tok.line < 0:
            continue
        chars = words.setdefault((tok.line, tok.word), [None] * len(texts[tok.line].split()[tok.word]))
        chars[tok.char] = [round((span.start + frame_offset) * FRAME_S, 3), round((span.end + frame_offset) * FRAME_S, 3)]
        conf.setdefault(tok.line, []).append(float(span.score))
        word_conf.setdefault((tok.line, tok.word), []).append(float(span.score))

    for li, text in enumerate(texts):
        tokens = text.split()
        if not tokens:
            continue
        out_words = []
        for wi, token in enumerate(tokens):
            chars = words.get((li, wi), [None] * len(token))
            timed = [c for c in chars if c is not None]
            probs = word_conf.get((li, wi))
            out_words.append({
                "s": timed[0][0] if timed else None, "e": timed[-1][1] if timed else None, "c": chars,
                "p": round(sum(probs) / len(probs), 3) if probs else None,  # how clearly the letters were heard
            })
        _fill_untimed_words(out_words)
        if not any(w["s"] is not None for w in out_words):
            continue
        scores_ = conf.get(li, [0.0])
        result[li] = {
            "s": min(w["s"] for w in out_words if w["s"] is not None),
            "e": max(w["e"] for w in out_words if w["e"] is not None),
            "conf": round(sum(scores_) / len(scores_), 3),
            "words": out_words,
        }
    return result


def _slot(lines: list[dict], i: int) -> float:
    """Seconds the LRC gives line i (until the next timestamp)."""
    return lines[i + 1]["t"] - lines[i]["t"] if i + 1 < len(lines) else 10.0


def _too_long(line: dict, slot: float) -> bool:
    """Sung for much longer than the LRC slot: letters were stretched over other audio."""
    return line["e"] - line["s"] > max(slot * STRETCH_FACTOR + 1.0, MIN_STRETCH_S)


def _suspicious(line: dict | None, slot: float = 1e9) -> bool:
    return line is not None and (line["conf"] < MIN_CONF or _too_long(line, slot))


def _local_drift(lines: list[dict], result: list[dict | None], i: int) -> float:
    """How far the audio is from the LRC timestamps around line i (median over trusted neighbours)."""
    near = [
        result[j]["s"] - lines[j]["t"]  # type: ignore[index]
        for j in sorted(range(len(lines)), key=lambda j: abs(j - i))[1:DRIFT_NEIGHBOURS + 1]
        if result[j] is not None and not _suspicious(result[j], _slot(lines, j))
    ]
    if not near:
        return 0.0
    near.sort()
    return near[len(near) // 2]


def align(lines: list[dict], emission) -> list[dict | None]:  # noqa: ANN001
    """Align the lyrics (`[{"t", "text"}]`): one global pass, then suspicious lines alone in a local window."""
    texts = [ln["text"] for ln in lines]
    result = _align_texts(texts, emission)
    frames = emission.shape[0]
    suspect = [_suspicious(r, _slot(lines, i)) for i, r in enumerate(result)]
    for i, line in enumerate(result):
        if not suspect[i]:
            continue
        drift = _local_drift(lines, result, i)
        start = lines[i]["t"] + drift - WINDOW_BEFORE_S
        nxt = next((result[j] for j in range(i + 1, len(lines)) if result[j] is not None and not suspect[j]), None)
        next_lrc = lines[i + 1]["t"] + drift if i + 1 < len(lines) else frames * FRAME_S
        end = (nxt["s"] if nxt else next_lrc) + WINDOW_AFTER_S
        prev = next((result[j] for j in range(i - 1, -1, -1) if result[j] is not None and not suspect[j]), None)
        if prev:
            start = max(start, prev["e"] - 0.1)
        lo, hi = max(0, int(start / FRAME_S)), min(frames, int(end / FRAME_S))
        if hi - lo < 10:
            continue
        local = _align_texts([texts[i]], emission[lo:hi], frame_offset=lo)[0]
        if local is None:
            continue
        old_bad = _too_long(line, _slot(lines, i))  # type: ignore[arg-type]
        new_bad = _too_long(local, _slot(lines, i))
        if (old_bad and not new_bad) or (old_bad == new_bad and local["conf"] > line["conf"]):  # type: ignore[index]
            result[i] = local
    return _keep_consistent(lines, result)


def _keep_consistent(lines: list[dict], result: list[dict | None]) -> list[dict | None]:
    """Drop (-> LRC timing in the player) lines that are still unreliable or out of order."""
    out = list(result)
    for i, line in enumerate(out):
        if line is not None and (line["conf"] < DROP_CONF or _too_long(line, _slot(lines, i))):
            out[i] = None
    last_end = 0.0
    for i, line in enumerate(out):
        if line is None:
            continue
        if line["s"] < last_end - OVERLAP_S:
            out[i] = None
            continue
        last_end = line["e"]
    return out


def _fill_untimed_words(words: list[dict]) -> None:
    """Words without any alignable letter (e.g. "2") take the gap between their neighbours."""
    for i, w in enumerate(words):
        if w["s"] is not None:
            continue
        prev = next((words[j]["e"] for j in range(i - 1, -1, -1) if words[j]["e"] is not None), None)
        nxt = next((words[j]["s"] for j in range(i + 1, len(words)) if words[j]["s"] is not None), None)
        if prev is None and nxt is None:
            continue
        s = prev if prev is not None else nxt
        e = nxt if nxt is not None else prev
        w["s"], w["e"] = s, max(s, e)


def align_song(vocals: Path, lines: list[dict]) -> dict:
    result = align(lines, emissions(vocals))
    return {"version": VERSION, "lines": result}


def save(folder: Path, data: dict | None) -> None:
    path = folder / "align.json"
    if data is None:
        path.unlink(missing_ok=True)
    else:
        path.write_text(json.dumps(data, ensure_ascii=False))


def load(folder: Path) -> dict | None:
    path = folder / "align.json"
    if not path.exists():
        return None
    try:
        data = json.loads(path.read_text())
    except ValueError:
        return None
    return data if data.get("version") == VERSION else None
