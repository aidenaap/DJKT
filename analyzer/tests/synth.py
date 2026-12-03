"""Synthetic 4/4 tracks with exact BPM, first beat, downbeat and key, for tests."""

import numpy as np

SR = 44100
# Semitones above the tonic of the i-iv-i-V (minor) and I-IV-V-I (major) progressions, one chord per bar.
MINOR_CHORDS = [(0, 3, 7), (5, 8, 12), (0, 3, 7), (7, 11, 14)]
MAJOR_CHORDS = [(0, 4, 7), (5, 9, 12), (7, 11, 14), (0, 4, 7)]


def _tone(freq: float, n: int) -> np.ndarray:
    t = np.arange(n) / SR
    return sum(np.sin(2 * np.pi * freq * k * t) / k for k in (1, 2, 3)) * np.exp(-t * 0.5)


def make_track(bpm: float, tonic: int, minor: bool, seconds: float = 120.0, offset: float = 0.37, seed: int = 0) -> np.ndarray:
    """tonic: pitch class (0 = C). Beats start at `offset` seconds and every fourth beat is a downbeat."""
    rng = np.random.default_rng(seed)
    n = int(seconds * SR)
    y = np.zeros(n)
    period = 60.0 / bpm
    kick_len = int(0.15 * SR)
    kt = np.arange(kick_len) / SR
    kick = np.sin(2 * np.pi * (50 + 80 * np.exp(-kt * 30)) * kt) * np.exp(-kt * 20)
    hat = rng.standard_normal(int(0.03 * SR)) * np.exp(-np.arange(int(0.03 * SR)) / SR * 150) * 0.15
    chords = MINOR_CHORDS if minor else MAJOR_CHORDS
    beat = 0
    while (start := offset + beat * period) < seconds - 1:
        i = int(round(start * SR))
        y[i : i + kick_len] += kick[: n - i]
        j = int(round((start + period / 2) * SR))
        y[j : j + len(hat)] += hat[: max(0, n - j)]
        if beat % 4 == 0:
            bar_len = min(int(4 * period * SR), n - i)
            for semis in chords[(beat // 4) % 4]:
                y[i : i + bar_len] += 0.12 * _tone(130.81 * 2 ** ((tonic + semis) / 12), bar_len)
            bass = 65.41 * 2 ** (((tonic + chords[(beat // 4) % 4][0]) % 12) / 12)
            y[i : i + bar_len] += 0.25 * np.sin(2 * np.pi * bass * np.arange(bar_len) / SR) * np.exp(-np.arange(bar_len) / SR * 0.8)
        beat += 1
    y += rng.standard_normal(n) * 0.003
    return (y / np.abs(y).max() * 0.9).astype(np.float32)
