"""Tempo, constant beat grid and downbeats for 4/4 music."""

import librosa
import numpy as np
from scipy.signal import zoom_fft

from .audio import SR

HOP = 256
FPS = SR / HOP
# Default tempo range: one octave, so half and double tempos fold into it and each track has one answer.
BPM_RANGE = (70.0, 140.0)
HARMONICS = 4
BEATS_PER_BAR = 4
SEGMENT_SEC = 20.0


def onset_envelopes(y: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Full-band and kick/bass (< 150 Hz) onset strength, plus the STFT power reused for downbeat chroma."""
    power = np.abs(librosa.stft(y, n_fft=2048, hop_length=HOP)) ** 2
    mel_db = librosa.power_to_db(librosa.feature.melspectrogram(S=power, sr=SR, n_mels=128))
    low = librosa.mel_frequencies(n_mels=128, fmax=SR / 2) < 150
    full = librosa.onset.onset_strength(S=mel_db, sr=SR)
    bass = librosa.onset.onset_strength(S=mel_db[low], sr=SR)
    return full, bass, power


def _spectrum(env: np.ndarray, bpms: np.ndarray) -> np.ndarray:
    """Summed DFT magnitude of the envelope at each BPM and its first harmonics (a comb over the whole track).
    Evenly spaced BPMs let a chirp-z zoom FFT evaluate the whole band at once."""
    score = np.zeros(len(bpms))
    for h in range(1, HARMONICS + 1):
        band = [bpms[0] * h / 60.0, bpms[-1] * h / 60.0]
        score += np.abs(zoom_fft(env, band, m=len(bpms), fs=FPS, endpoint=True))
    return score


def _search(env: np.ndarray, center: float, half_width: float, step: float) -> float:
    bpms = np.arange(center - half_width, center + half_width + step / 2, step)
    score = _spectrum(env, bpms)
    i = int(np.argmax(score))
    if 0 < i < len(bpms) - 1:  # parabolic peak interpolation
        a, b, c = score[i - 1 : i + 2]
        denom = a - 2 * b + c
        if denom < 0:
            return float(bpms[i] + 0.5 * step * (a - c) / denom)
    return float(bpms[i])


def _phase(env: np.ndarray, t: np.ndarray, f: float) -> tuple[float, float]:
    """Beat position from the envelope's phase at the beat frequency, and how well evenly sized parts of the track
    agree on it. Each part's vote is weighted by its onset energy, so quiet breakdowns count little but a part at
    another tempo counts in full."""
    phasors = (env - env.mean()) * np.exp(-2j * np.pi * f * t)
    first_beat = float((-np.angle(phasors.sum()) / (2 * np.pi * f)) % (1.0 / f))
    n = int(t[-1] // SEGMENT_SEC)
    if n < 2:
        return first_beat, 0.5
    votes = np.array([p.sum() for p in np.array_split(phasors, n)])
    weights = np.array([e.sum() for e in np.array_split(env, n)])
    agreement = np.abs(np.sum(weights * votes / (np.abs(votes) + 1e-12)))
    return first_beat, float(agreement / (weights.sum() + 1e-12))


def beat_grid(full: np.ndarray, bass: np.ndarray, bpm_range: tuple[float, float] = BPM_RANGE) -> dict:
    """Constant grid fitted to the whole track: BPM to about ±0.01, first beat, and grid confidence.
    bpm_range is the user's [min, max) tempo range; a tempo outside it is reported at its half or double."""
    t = np.arange(len(full)) / FPS
    env = full - full.mean()
    lo, hi = bpm_range
    # Weighted like librosa's tempo prior (log-normal around the range's middle, one octave wide) to settle near-ties.
    bpms = np.arange(lo, hi, 0.05)
    rough = float(bpms[np.argmax(_spectrum(env, bpms) * np.exp(-0.5 * np.log2(bpms / np.sqrt(lo * hi)) ** 2))])
    bpm = _search(env, rough, 0.1, 0.005)
    bpm = _search(env, bpm, 0.01, 0.0005)
    first_beat, confidence = _grid_phase(full, bass, t, bpm / 60.0)
    # A tempo folded down from double has every other beat missing from the grid, which blurs its phase. The double
    # tempo's phase is sharp: snap to its nearest beat when that is a small correction.
    half = 30.0 / bpm
    double_beat, double_confidence = _grid_phase(full, bass, t, bpm / 30.0)
    shift = (double_beat - first_beat + half / 2) % half - half / 2
    if double_confidence >= 0.6 and abs(shift) < half / 4:
        first_beat = (first_beat + shift) % (2 * half)
    return {'bpm': bpm, 'firstBeatSec': first_beat, 'confidence': confidence}


def _grid_phase(full: np.ndarray, bass: np.ndarray, t: np.ndarray, f: float) -> tuple[float, float]:
    # Kicks sit on the beat while off-beat hi-hats often dominate the full band, so the phase comes from the bass when it is steady.
    first_beat, confidence = _phase(bass, t, f)
    if confidence < 0.6:
        first_beat, confidence = max((first_beat, confidence), _phase(full, t, f), key=lambda p: p[1])
    return first_beat, confidence


def downbeat(grid: dict, bass: np.ndarray, power: np.ndarray, duration: float) -> tuple[float, float]:
    """Picks which beat of four starts the bar: kick/bass hits and chord changes land there most often."""
    period = 60.0 / grid['bpm']
    beats = np.arange(grid['firstBeatSec'], duration, period)
    frames = np.minimum((beats * FPS).round().astype(int), len(bass) - 1)
    if len(frames) < BEATS_PER_BAR * 4:
        return grid['firstBeatSec'], 0.0

    bass_at = np.array([bass[max(0, f - 2) : f + 3].max() for f in frames])
    # Column j spans beat j to beat j + 1.
    chroma = librosa.util.sync(librosa.feature.chroma_stft(S=power, sr=SR), np.r_[frames, len(bass)], aggregate=np.median, pad=False)
    chroma = librosa.util.normalize(chroma, norm=2, axis=0)
    change = np.r_[0.0, 1.0 - np.sum(chroma[:, 1:] * chroma[:, :-1], axis=0)]
    z = lambda x: (x - x.mean()) / (x.std() + 1e-9)  # noqa: E731
    score = z(bass_at) + z(change)
    by_offset = np.array([score[o::BEATS_PER_BAR].mean() for o in range(BEATS_PER_BAR)])
    best = int(np.argmax(by_offset))
    margin = by_offset[best] - np.sort(by_offset)[-2]
    return float(beats[best]), float(np.clip(margin, 0.0, 1.0))
