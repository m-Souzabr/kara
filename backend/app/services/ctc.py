"""Exact CTC forced alignment (Viterbi) in numpy.

Replaces `torchaudio.functional.forced_align`, which is deprecated (removed in torchaudio 2.9)
and was seen returning a non-optimal path (every letter shifted by one) on simple inputs.
"""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np

NEG = -1e30


@dataclass(frozen=True)
class Span:
    start: int  # first frame
    end: int  # one past the last frame
    score: float  # mean probability of the token on its frames


def viterbi(log_probs: np.ndarray, targets: list[int], blank: int = 0) -> list[Span]:
    """Best CTC path of `targets` through `log_probs` [frames, classes]; one Span per target."""
    lp = np.asarray(log_probs, dtype=np.float64)
    frames, n = lp.shape[0], len(targets)
    if n == 0:
        return []
    ext = np.full(2 * n + 1, blank, dtype=np.int64)
    ext[1::2] = targets
    states = len(ext)
    # A skip (s-2 -> s) is allowed into a label that differs from the label two states back.
    skip = np.zeros(states, dtype=bool)
    skip[3::2] = ext[3::2] != ext[1:-2:2]
    if frames < n + int(np.sum(~skip[3::2])):
        raise ValueError("not enough frames for the targets")

    back = np.zeros((frames, states), dtype=np.int8)
    dp = np.full(states, NEG)
    dp[0] = lp[0, ext[0]]
    dp[1] = lp[0, ext[1]]
    for t in range(1, frames):
        stay = dp
        step = np.concatenate(([NEG], dp[:-1]))
        jump = np.where(skip, np.concatenate(([NEG, NEG], dp[:-2])), NEG)
        best = np.maximum(stay, np.maximum(step, jump))
        back[t] = np.where(best == stay, 0, np.where(best == step, 1, 2))
        dp = best + lp[t, ext]

    s = states - 1 if dp[states - 1] >= dp[states - 2] else states - 2
    path = np.empty(frames, dtype=np.int64)
    for t in range(frames - 1, -1, -1):
        path[t] = s
        s -= int(back[t, s])

    spans: list[Span] = []
    for k in range(n):
        hit = np.nonzero(path == 2 * k + 1)[0]
        probs = np.exp(lp[hit, targets[k]])
        spans.append(Span(int(hit[0]), int(hit[-1]) + 1, float(probs.mean())))
    return spans
