"""Pitch contours for the Coach (issue #15): the singer's take and the original vocal, on a 10 ms grid."""
from __future__ import annotations

import logging
from dataclasses import dataclass
from pathlib import Path

import numpy as np

from ..pitch_analysis import hz_to_midi, segment_notes

log = logging.getLogger("karaoke.coach")

SR = 16000
HOP = 160  # 10 ms
FRAME_S = HOP / SR
FMIN_HZ = 65.0  # ~Dó2
FMAX_HZ = 1100.0  # ~Dó#6
REF_FILE = "contour.npz"
REF_VERSION = 1


@dataclass
class Contour:
    """MIDI per 10 ms frame (NaN = unvoiced) and RMS level, starting at song time `t0`."""

    t0: float
    midi: np.ndarray
    rms: np.ndarray

    def times(self) -> np.ndarray:
        return self.t0 + np.arange(len(self.midi)) * FRAME_S

    def window(self, start: float, end: float) -> tuple[np.ndarray, np.ndarray]:
        """(times, midi) of the frames inside [start, end)."""
        i0 = max(0, int(np.ceil((start - self.t0) / FRAME_S)))
        i1 = min(len(self.midi), int(np.ceil((end - self.t0) / FRAME_S)))
        if i1 <= i0:
            return np.empty(0), np.empty(0)
        return self.t0 + np.arange(i0, i1) * FRAME_S, self.midi[i0:i1]

    def at(self, t: float) -> float:
        i = int(round((t - self.t0) / FRAME_S))
        return float(self.midi[i]) if 0 <= i < len(self.midi) else float("nan")


def retime(contour: Contour, speed: float) -> Contour:
    """A take sung at `speed` x tempo, put back on the song's 10 ms grid (pitch is unchanged)."""
    if abs(speed - 1) < 1e-6 or len(contour.midi) == 0:
        return contour
    n = int(len(contour.midi) * speed)
    idx = np.minimum(np.round(np.arange(n) / speed).astype(int), len(contour.midi) - 1)
    return Contour(contour.t0, contour.midi[idx], contour.rms[idx])


def _median_smooth(midi: np.ndarray, size: int = 5) -> np.ndarray:
    """Median filter that keeps unvoiced frames unvoiced (removes single-frame octave blips)."""
    from scipy.ndimage import median_filter

    out = midi.copy()
    voiced = ~np.isnan(midi)
    if voiced.sum() >= size:
        filled = np.where(voiced, midi, np.interp(np.arange(len(midi)), np.flatnonzero(voiced), midi[voiced]))
        out[voiced] = median_filter(filled, size=size, mode="nearest")[voiced]
    return out


def contour_from_signal(y: np.ndarray, t0: float = 0.0) -> Contour:
    """pyin on a mono 16 kHz signal."""
    import librosa

    y = np.asarray(y, dtype=np.float32)
    if len(y) < 1024:
        return Contour(t0, np.full(0, np.nan), np.zeros(0))
    f0, voiced, _ = librosa.pyin(y, fmin=FMIN_HZ, fmax=FMAX_HZ, sr=SR, frame_length=1024, hop_length=HOP, center=True)
    midi = np.where(voiced & ~np.isnan(f0), hz_to_midi(np.nan_to_num(f0, nan=1.0)), np.nan)
    rms = librosa.feature.rms(y=y, frame_length=1024, hop_length=HOP, center=True)[0][: len(midi)]
    return Contour(t0, _median_smooth(midi), rms.astype(np.float32))


def contour_from_file(path: Path, t0: float = 0.0) -> Contour:
    import librosa

    y, _ = librosa.load(str(path), sr=SR, mono=True)
    return contour_from_signal(y, t0)


def reference(folder: Path) -> Contour:
    """Contour of the original vocal stem, computed once per song and cached next to it."""
    cache = folder / REF_FILE
    if cache.exists():
        try:
            data = np.load(cache)
            if int(data["version"]) == REF_VERSION:
                return Contour(0.0, data["midi"].astype(float), data["rms"].astype(float))
        except Exception:  # noqa: BLE001
            log.warning("Ignoring unreadable %s", cache)
    contour = contour_from_file(folder / "vocals.mp3")
    np.savez_compressed(cache, version=REF_VERSION, midi=contour.midi.astype(np.float32), rms=contour.rms)
    return contour


def notes_of(contour: Contour) -> list[dict]:
    """Stable notes of a contour, in song time: [{"t", "d", "midi"}]."""
    notes = segment_notes(contour.midi, FRAME_S, max_gap_frames=5)
    for n in notes:
        n["t"] = round(n["t"] + contour.t0, 3)
    return notes
