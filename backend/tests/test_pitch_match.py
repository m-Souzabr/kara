import pytest

from app.services.pitch_match import best_shift, compute_match


def test_inside_range_is_ok_with_zero_shift():
    m = compute_match(55, 72, 60, 67)
    assert (m["verdict"], m["suggested_shift"], m["overflow"]) == ("ok", 0, 0)


def test_needs_to_go_up():
    m = compute_match(60, 72, 55, 67)  # exactly +5 fits
    assert (m["verdict"], m["suggested_shift"], m["overflow"]) == ("shift", 5, 0)


def test_needs_to_go_down():
    m = compute_match(50, 62, 55, 67)  # exactly -5 fits
    assert (m["verdict"], m["suggested_shift"], m["overflow"]) == ("shift", -5, 0)


def test_melody_wider_than_voice_is_out_of_range_with_best_effort():
    m = compute_match(60, 67, 50, 70)  # 20 semitones vs 7
    assert m["verdict"] == "out_of_range" and m["overflow"] == 13


def test_tie_prefers_smaller_absolute_shift():
    # excess is 5 for every shift in [0, 5]; smallest |s| wins -> 0
    assert best_shift(60, 67, 55, 67) == (0, 5)
    # also tied across [-2, 2] (excess 4): 0 wins over -2 and +2
    assert best_shift(60, 64, 58, 66) == (0, 4)


def test_several_zero_excess_shifts_pick_the_closest_to_zero():
    # song 58..66 fits user 60..72 for any shift in [2, 6] -> +2 is the smallest
    assert best_shift(60, 72, 58, 66) == (2, 0)
    # and for a downward interval [-8, -4] -> -4
    assert best_shift(50, 62, 58, 66) == (-4, 0)


def test_unknown_reasons():
    assert compute_match(None, None, 50, 60) == {"verdict": "unknown", "reason": "no_voice_profile"}
    assert compute_match(50, 60, None, None) == {"verdict": "unknown", "reason": "no_song_pitch"}


def test_response_shape():
    m = compute_match(50, 70, 55.26, 65.04)
    assert set(m) == {"verdict", "suggested_shift", "overflow", "user_range", "song_range"}
    assert m["song_range"] == [55.3, 65.0] and m["user_range"] == [50, 70]


@pytest.mark.parametrize("shift_limit", [12])
def test_shift_is_bounded_to_one_octave(shift_limit):
    s, over = best_shift(100, 108, 30, 40)  # far away: best effort stays within +-12
    assert abs(s) <= shift_limit and over > 0
