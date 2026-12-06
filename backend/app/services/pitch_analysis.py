"""Pitch range and key estimation of a song (plan 6.8). Uses librosa; runs in the pipeline thread."""
from __future__ import annotations

import logging
from dataclasses import dataclass
from pathlib import Path

import numpy as np

log = logging.getLogger("karaoke.pitch")

SR = 22050
MIN_VOICED_SECONDS = 3.0
MEDIAN_FILTER_SIZE = 5
NOTE_NAMES_PT = ["Dó", "Dó#", "Ré", "Ré#", "Mi", "Fá", "Fá#", "Sol", "Sol#", "Lá", "Lá#", "Si"]

# Krumhansl-Schmuckler key profiles (tonic first).
KS_MAJOR = np.array([6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88])
KS_MINOR = np.array([6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17])


@dataclass(frozen=True)
class PitchRange:
    low: float
    high: float
    median: float


def hz_to_midi(freq: np.ndarray | float) -> np.ndarray | float:
    return 69 + 12 * np.log2(np.asarray(freq, dtype=float) / 440.0)


def _median_filter(values: np.ndarray, size: int = MEDIAN_FILTER_SIZE) -> np.ndarray:
    if len(values) < size:
        return values
    from scipy.ndimage import median_filter

    return median_filter(values, size=size, mode="nearest")


def summarize_pitch(midi: np.ndarray, voiced_seconds: float) -> PitchRange | None:
    """p5 / p95 / median of the voiced melody; None when there is too little voice."""
    if voiced_seconds < MIN_VOICED_SECONDS or len(midi) == 0:
        return None
    smooth = _median_filter(np.asarray(midi, dtype=float))
    return PitchRange(
        low=float(np.percentile(smooth, 5)),
        high=float(np.percentile(smooth, 95)),
        median=float(np.median(smooth)),
    )


def analyze_vocals(path: Path) -> PitchRange | None:
    import librosa

    y, sr = librosa.load(str(path), sr=SR, mono=True)
    hop = 512
    f0, voiced, _ = librosa.pyin(
        y, fmin=librosa.note_to_hz("C2"), fmax=librosa.note_to_hz("C6"), sr=sr, frame_length=2048, hop_length=hop
    )
    keep = voiced & ~np.isnan(f0)
    midi = hz_to_midi(f0[keep])
    return summarize_pitch(midi, voiced_seconds=float(keep.sum()) * hop / sr)


def key_from_chroma(chroma: np.ndarray) -> str:
    """Best Krumhansl-Schmuckler match, e.g. 'Fá# menor' (approximate)."""
    chroma = np.asarray(chroma, dtype=float)
    if chroma.shape != (12,) or not np.any(chroma) or np.std(chroma) == 0:
        return ""
    best, best_score = "", -2.0
    for tonic in range(12):
        for profile, mode in ((KS_MAJOR, "maior"), (KS_MINOR, "menor")):
            score = float(np.corrcoef(chroma, np.roll(profile, tonic))[0, 1])
            if score > best_score:
                best, best_score = f"{NOTE_NAMES_PT[tonic]} {mode}", score
    return best


def estimate_key(bass: Path, other: Path) -> str:
    import librosa

    yb, _ = librosa.load(str(bass), sr=SR, mono=True)
    yo, _ = librosa.load(str(other), sr=SR, mono=True)
    n = min(len(yb), len(yo))
    chroma = librosa.feature.chroma_cqt(y=yb[:n] + yo[:n], sr=SR).mean(axis=1)
    return key_from_chroma(chroma)
