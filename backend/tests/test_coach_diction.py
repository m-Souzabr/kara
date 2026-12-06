"""Coach diction (issue #15, phase 4): unclear words relative to the singer's own clarity."""
import numpy as np

from app.services.coach.analysis import Phrase
from app.services.coach.diction import diction

CLARITY = {"amor": 0.6, "coração": 0.05, "você": 0.55, "quero": 0.5, "mais": 0.6, "sempre": 0.1}


def fake_align(texts, emission, offset):
    words = texts[0].split()
    return [{"s": 0, "e": 1, "conf": 0.5, "words": [{"s": (offset + i * 10) * 0.02, "e": 0, "p": CLARITY.get(w, 0.5)} for i, w in enumerate(words)]}]


def test_unclear_words_and_problem():
    em = np.zeros((2000, 32))
    phrases = [Phrase(0, 1.0, 4.0, "meu amor coração"), Phrase(1, 5.0, 8.0, "eu quero mais você"), Phrase(3, 9, 12, "pra sempre amor")]
    r = diction(em, phrases, start=0.0, end=20.0, align_fn=fake_align)
    assert [w["word"] for w in r["unclear"]] == ["coração", "sempre"]
    assert r["total"] == 9 and r["clarity"] == 78
    assert r["problem"]["kind"] == "diction" and set(r["problem"]["phrases"]) == {0, 3}
    assert r["problem"]["words"] == ["coração", "sempre"]


def test_slow_take_times_and_too_few_words():
    em = np.zeros((2000, 32))
    r = diction(em, [Phrase(0, 1.0, 4.0, "meu amor coração você mais quero")], start=0.5, end=10.0, speed=0.5, align_fn=fake_align)
    assert r["unclear"][0]["word"] == "coração"
    assert r["unclear"][0]["at"] > 0.5
    assert diction(em, [Phrase(0, 1.0, 4.0, "amor")], start=0, end=10, align_fn=fake_align) is None


def test_compared_with_the_original_singer():
    em = np.zeros((2000, 32))
    ref = np.ones((2000, 32))  # marks the reference pass for the fake aligner below
    original = {"coração": 0.06, "sempre": 0.5}

    def align(texts, emission, offset):
        clear = original if emission.size and emission[0, 0] == 1 else CLARITY
        words = texts[0].split()
        return [{"words": [{"s": (offset + i * 10) * 0.02, "p": clear.get(w, CLARITY.get(w, 0.5))} for i, w in enumerate(words)]}]

    phrases = [Phrase(0, 1.0, 4.0, "meu amor coração"), Phrase(1, 5.0, 8.0, "eu quero mais você"), Phrase(3, 9, 12, "pra sempre amor")]
    r = diction(em, phrases, start=0.0, end=20.0, ref_emission=ref, align_fn=align)
    # "coração" is as muddy as in the original (style, not a fault); "sempre" is much worse than the original.
    assert [w["word"] for w in r["unclear"]] == ["sempre"]
