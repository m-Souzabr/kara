from app.services.lrc_parser import parse_lrc


def test_basic_lines_and_fraction_formats():
    out = parse_lrc("[00:12.34] a\n[01:02.345] b\n[00:05.5] c\n[00:07] d")
    assert [(e["t"], e["text"]) for e in out] == [(5.5, "c"), (7.0, "d"), (12.34, "a"), (62.345, "b")]


def test_multiple_stamps_on_one_line():
    out = parse_lrc("[00:10.00][00:50.00] chorus")
    assert [(e["t"], e["text"]) for e in out] == [(10.0, "chorus"), (50.0, "chorus")]


def test_metadata_ignored():
    assert parse_lrc("[ar:Artist]\n[ti:Title]\n[al:Album]\n[by:me]\n[00:01.00] x") == [{"t": 1.0, "text": "x"}]


def test_offset_positive_makes_lyrics_earlier():
    out = parse_lrc("[offset:+500]\n[00:10.00] x")
    assert out == [{"t": 9.5, "text": "x"}]
    assert parse_lrc("[offset:-500]\n[00:10.00] x") == [{"t": 10.5, "text": "x"}]


def test_offset_never_goes_negative():
    assert parse_lrc("[offset:5000]\n[00:01.00] x")[0]["t"] == 0.0


def test_empty_text_kept_for_instrumental_gaps():
    assert parse_lrc("[00:30.00]") == [{"t": 30.0, "text": ""}]


def test_malformed_lines_skipped():
    text = "garbage\n[xx:yy] nope\n[00:99.00] bad seconds\n[00:01.00] ok\n[00:0"
    assert parse_lrc(text) == [{"t": 1.0, "text": "ok"}]


def test_empty_and_none():
    assert parse_lrc("") == []
    assert parse_lrc(None) == []  # type: ignore[arg-type]


def test_sorted_by_time():
    out = parse_lrc("[00:20.00] b\n[00:10.00] a")
    assert [e["text"] for e in out] == ["a", "b"]
