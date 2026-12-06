from app.services.lyrics_align import (
    WEAK_COVERAGE, Word, align_lines, normalize_token, split_lyrics, tokenize_lines, words_to_lines,
)

LYRICS = ["Is this the real life", "Is this just fantasy", "Caught in a landslide", "No escape from reality"]


def speak(text: str, start: float = 10.0, per_word: float = 0.5, gap_between_lines: float = 1.0) -> list[Word]:
    """Simulated Whisper output: one word every `per_word` seconds."""
    words, t = [], start
    for line in split_lyrics(text):
        for w in line.split():
            words.append(Word(w, t, t + per_word * 0.9))
            t += per_word
        t += gap_between_lines
    return words


def times(result):
    return [e["t"] for e in result]


def test_normalize_strips_accents_case_punctuation():
    assert normalize_token("Coração,") == "coracao"
    assert normalize_token("DON'T!") == "dont"
    assert normalize_token("...") == ""


def test_split_and_tokenize_keep_line_index():
    lines = split_lyrics("a b\n\n  c  \n")
    assert lines == ["a b", "c"]
    assert tokenize_lines(lines) == [("a", 0), ("b", 0), ("c", 1)]


def test_identical_lyrics_align_exactly():
    text = "\n".join(LYRICS)
    result, cov = align_lines(LYRICS, speak(text))
    assert cov == 1.0
    assert times(result)[0] == 10.0
    # each line starts when its first word is spoken
    assert times(result) == [10.0, 10.0 + 5 * 0.5 + 1, 10.0 + 9 * 0.5 + 2, 10.0 + 13 * 0.5 + 3]
    assert [e["text"] for e in result] == LYRICS


def test_swapped_words_still_anchor_by_other_tokens():
    heard = "Is this the real life\nIs this just fantasy\nCaught in a landslide\nNo escape from reality".replace("real", "reel").replace("fantasy", "fantasia")
    result, cov = align_lines(LYRICS, speak(heard))
    assert 0.8 <= cov < 1.0
    assert times(result) == sorted(times(result))
    assert abs(times(result)[2] - (10.0 + 9 * 0.5 + 2)) < 0.01


def test_missing_section_is_interpolated_between_neighbours():
    # Whisper missed line 2 entirely ("Is this just fantasy").
    heard = "\n".join([LYRICS[0], LYRICS[2], LYRICS[3]])
    result, cov = align_lines(LYRICS, speak(heard))
    t = times(result)
    assert cov < 1.0
    assert t[0] < t[1] < t[2] < t[3]


def test_repeated_chorus_stays_in_order():
    lyrics = ["verse one words here", "chorus la la la", "verse two words there", "chorus la la la"]
    result, cov = align_lines(lyrics, speak("\n".join(lyrics)))
    t = times(result)
    assert cov == 1.0
    assert t == sorted(t) and len(set(t)) == 4


def test_unmatched_start_and_end_are_extrapolated():
    # Whisper only heard the middle two lines.
    heard = "\n".join(LYRICS[1:3])
    result, _ = align_lines(LYRICS, speak(heard))
    t = times(result)
    assert t[0] >= 0 and t[0] <= t[1] <= t[2] <= t[3]
    assert t[3] > t[2]


def test_no_overlap_at_all_spreads_lines_and_reports_weak_coverage():
    result, cov = align_lines(LYRICS, speak("completely different words spoken here now"))
    assert cov < WEAK_COVERAGE
    assert times(result) == sorted(times(result))


def test_no_words_falls_back_to_duration_and_stays_monotonic():
    result, cov = align_lines(LYRICS, [], fallback_duration=100.0)
    assert cov == 0.0
    t = times(result)
    assert t == sorted(t) and t[-1] <= 100.0 and t[0] >= 0


def test_times_never_negative_even_when_first_word_is_early():
    words = [Word("hello", 0.1, 0.4), Word("world", 0.5, 0.8)]
    result, _ = align_lines(["we say hello world"], words)
    assert result[0]["t"] >= 0


def test_empty_lyrics():
    assert align_lines([], speak("a b")) == ([], 0.0)


def test_words_to_lines_breaks_on_gap_punctuation_and_length():
    words = [Word("Hello", 0, 0.4), Word("there.", 0.5, 0.9), Word("New", 3, 3.3), Word("line", 3.4, 3.7)]
    lines = words_to_lines(words)
    assert lines == [{"t": 0, "text": "Hello there."}, {"t": 3, "text": "New line"}]
    long = [Word(f"w{i}", i * 0.3, i * 0.3 + 0.2) for i in range(10)]
    assert [len(l["text"].split()) for l in words_to_lines(long)] == [8, 2]
