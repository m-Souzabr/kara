import itertools

import numpy as np
import pytest

from app.services.ctc import viterbi


def collapse(path, blank=0):
    out, prev = [], None
    for p in path:
        if p != prev and p != blank:
            out.append(p)
        prev = p
    return out


def brute_force(lp, targets):
    """Best score over every frame labelling that collapses to `targets`."""
    best = -np.inf
    for path in itertools.product(range(lp.shape[1]), repeat=lp.shape[0]):
        if collapse(path) == targets:
            best = max(best, sum(lp[t, p] for t, p in enumerate(path)))
    return best


def path_score(lp, spans, targets):
    """Score of the path implied by the spans (blank elsewhere)."""
    labels = np.zeros(lp.shape[0], dtype=int)
    for span, tok in zip(spans, targets):
        labels[span.start:span.end] = tok
    return sum(lp[t, p] for t, p in enumerate(labels))


@pytest.mark.parametrize("seed", range(8))
def test_matches_brute_force(seed):
    rng = np.random.default_rng(seed)
    lp = np.log(rng.dirichlet(np.ones(3), size=6))
    targets = [int(x) for x in rng.integers(1, 3, size=rng.integers(1, 4))]
    spans = viterbi(lp, targets)
    assert [s.start < s.end for s in spans] == [True] * len(targets)
    assert all(a.end <= b.start for a, b in zip(spans, spans[1:]))
    assert path_score(lp, spans, targets) == pytest.approx(brute_force(lp, targets))


def test_peaky_letters_land_on_their_frames():
    """The case torchaudio got wrong: a wildcard first, letters as single-frame peaks."""
    lp = np.full((100, 29), -20.0)
    lp[:, 0] = 0.0
    for f, c in ((30, 5), (40, 12), (50, 1)):
        lp[f, :] = -20.0
        lp[f, c] = 0.0
    spans = viterbi(lp, [28, 5, 12, 1, 28])
    assert [s.start for s in spans[1:4]] == [30, 40, 50]


def test_repeated_letters_need_a_blank_between():
    lp = np.log(np.full((3, 2), 0.5))
    spans = viterbi(lp, [1, 1])
    assert spans[0].end < spans[1].start
    with pytest.raises(ValueError):
        viterbi(np.log(np.full((2, 2), 0.5)), [1, 1])
