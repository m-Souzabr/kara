import numpy as np
import pytest
import soundfile as sf

from app.services import pitch_analysis as pa
from app.services.pitch_analysis import PitchRange, hz_to_midi, key_from_chroma, summarize_pitch

SR = 22050


def tone(freq, seconds):
    t = np.arange(int(SR * seconds)) / SR
    return 0.5 * np.sin(2 * np.pi * freq * t)


def test_hz_to_midi():
    assert hz_to_midi(440.0) == pytest.approx(69)
    assert hz_to_midi(261.6256) == pytest.approx(60, abs=1e-3)


def test_summarize_percentiles_and_too_little_voice():
    midi = np.concatenate([np.full(50, 57.0), np.full(50, 69.0)])
    r = summarize_pitch(midi, voiced_seconds=10)
    assert r.low == pytest.approx(57) and r.high == pytest.approx(69) and 57 <= r.median <= 69
    assert summarize_pitch(midi, voiced_seconds=2.0) is None
    assert summarize_pitch(np.array([]), voiced_seconds=10) is None


def test_median_filter_removes_octave_glitch():
    midi = np.full(100, 60.0)
    midi[50] = 72.0  # one-frame octave jump
    r = summarize_pitch(midi, 10)
    assert r.high == pytest.approx(60)


def test_key_from_chroma_major_and_minor():
    c_major = np.zeros(12)
    c_major[[0, 4, 7]] = [1.0, 0.8, 0.9]
    c_major[[2, 5, 9, 11]] = 0.2
    assert key_from_chroma(c_major) == "Dó maior"
    a_minor = np.zeros(12)
    a_minor[[9, 0, 4]] = [1.0, 0.8, 0.9]
    a_minor[[11, 2, 5, 7]] = 0.2
    assert key_from_chroma(a_minor) == "Lá menor"
    assert key_from_chroma(np.zeros(12)) == ""
    assert key_from_chroma(np.ones(12)) == ""


def test_analyze_vocals_finds_range_of_synthetic_melody(tmp_path):
    melody = np.concatenate([tone(220.0, 3), tone(440.0, 3)])  # MIDI 57 and 69
    path = tmp_path / "vocals.wav"
    sf.write(path, melody, SR)
    r = pa.analyze_vocals(path)
    assert isinstance(r, PitchRange)
    assert r.low == pytest.approx(57, abs=1.0) and r.high == pytest.approx(69, abs=1.0)


def test_analyze_vocals_returns_none_for_silence(tmp_path):
    path = tmp_path / "silence.wav"
    sf.write(path, np.zeros(SR * 5), SR)
    assert pa.analyze_vocals(path) is None


def test_estimate_key_from_synthetic_c_major_chord(tmp_path):
    chord = sum(tone(f, 4) for f in (261.63, 329.63, 392.0)) / 3
    sf.write(tmp_path / "bass.wav", tone(130.81, 4), SR)
    sf.write(tmp_path / "other.wav", chord, SR)
    assert pa.estimate_key(tmp_path / "bass.wav", tmp_path / "other.wav") == "Dó maior"
