"""Energy and danceability, 1-10, from features the BPM pass already computed. Ranges are first guesses, to be
calibrated against hand-labeled tracks; each feature is scaled to 0-1 between the values in its range."""

import librosa
import numpy as np

from .audio import SR
from .rhythm import BEATS_PER_BAR, FPS, HOP

STEPS_PER_BEAT = 4
# Below this RMS (dBFS) a frame is silence (lead-in, fade-out) and is left out.
SILENT_DB = -50.0
# (low, high) for each feature.
LOUDNESS_DB = (-24.0, -7.0)
LOW_SHARE = (0.03, 0.4)
ONSETS_PER_SEC = (1.0, 7.0)
FLUX = (0.3, 2.0)
LOUDNESS_RANGE_DB = (4.0, 18.0)
BEAT_PULSE = (1.0, 3.5)
GRID = (0.4, 0.95)
ENERGY_WEIGHTS = {'loudness': 0.25, 'kick': 0.2, 'onsets': 0.15, 'flux': 0.25, 'steady': 0.15}
DANCE_WEIGHTS = {'grid': 0.3, 'pulse': 0.3, 'repetition': 0.3, 'tempo': 0.1}


def _scale(x: float, bounds: tuple[float, float]) -> float:
    lo, hi = bounds
    return float(np.clip((x - lo) / (hi - lo), 0.0, 1.0))


def _to_ten(parts: dict[str, float], weights: dict[str, float]) -> int:
    return int(round(1 + 9 * sum(weights[k] * parts[k] for k in weights)))


def _tempo_feel(bpm: float) -> float:
    """1 from 110 to 130 BPM, falling off an octave away either side (half and double time feel less steady to dance to)."""
    if 110.0 <= bpm <= 130.0:
        return 1.0
    edge = 110.0 if bpm < 110.0 else 130.0
    return float(np.clip(1.0 - abs(np.log2(bpm / edge)), 0.0, 1.0))


def _repetition(full: np.ndarray, beats: np.ndarray) -> float:
    """How alike consecutive bars' onset patterns are (16 steps per bar), weighted by bar loudness so breakdowns count less."""
    period = beats[1] - beats[0]
    steps = np.arange(beats[0], beats[-1], period / STEPS_PER_BEAT)
    frames = np.minimum((steps * FPS).round().astype(int), len(full) - 1)
    per_bar = STEPS_PER_BEAT * BEATS_PER_BAR
    bars = len(frames) // per_bar
    if bars < 4:
        return 0.0
    pattern = full[frames[: bars * per_bar]].reshape(bars, per_bar)
    pattern = pattern - pattern.mean(axis=1, keepdims=True)
    norm = np.linalg.norm(pattern, axis=1) + 1e-9
    similarity = np.sum(pattern[1:] * pattern[:-1], axis=1) / (norm[1:] * norm[:-1])
    weight = np.minimum(norm[1:], norm[:-1])
    return float(np.clip(np.sum(weight * similarity) / (weight.sum() + 1e-9), 0.0, 1.0))


def energy_and_danceability(y: np.ndarray, full: np.ndarray, bass: np.ndarray, power: np.ndarray, grid: dict, duration: float) -> dict:
    rms_db = librosa.amplitude_to_db(librosa.feature.rms(y=y, frame_length=2048, hop_length=HOP)[0], ref=1.0)
    active = rms_db > SILENT_DB
    if active.sum() < FPS:  # under a second of sound
        return {'energy': 1, 'danceability': 1}
    n = min(len(full), len(rms_db), power.shape[1])
    active, rms_db, full, bass, power = active[:n], rms_db[:n], full[:n], bass[:n], power[:, :n]
    low = librosa.fft_frequencies(sr=SR, n_fft=2048) < 150
    low_share = float(power[low][:, active].sum() / (power[:, active].sum() + 1e-12))

    # Energy: loud alone is not enough; it also needs drive (kick, onsets, spectral change) and few quiet stretches.
    loud = rms_db[active]
    sound_sec = active.sum() / FPS
    onsets = librosa.onset.onset_detect(onset_envelope=full, sr=SR, hop_length=HOP, units='frames')
    period = 60.0 / grid['bpm']
    beats = np.arange(grid['firstBeatSec'], duration, period)
    frames = np.minimum((beats * FPS).round().astype(int), n - 1)
    offbeat = np.minimum(((beats + period / 2) * FPS).round().astype(int), n - 1)
    on = np.array([bass[max(0, f - 2) : f + 3].max() for f in frames])
    off = np.array([bass[max(0, f - 2) : f + 3].max() for f in offbeat])
    pulse = _scale(float(np.mean(on) / (np.mean(off) + 1e-9)), BEAT_PULSE)
    energy_parts = {
        'loudness': _scale(float(np.mean(loud)), LOUDNESS_DB),
        # Low end that hits on the beat: a sub-bass drone alone does not count.
        'kick': _scale(low_share, LOW_SHARE) * (0.4 + 0.6 * pulse),
        'onsets': _scale(int(active[onsets].sum()) / sound_sec, ONSETS_PER_SEC),
        'flux': _scale(float(np.mean(full[active])), FLUX),
        'steady': 1.0 - _scale(float(np.percentile(loud, 95) - np.percentile(loud, 10)), LOUDNESS_RANGE_DB),
    }

    # Danceability: a steady grid, a clear kick on the beat and bars that repeat.
    dance_parts = {
        'grid': _scale(grid['confidence'], GRID),
        'pulse': pulse,
        'repetition': _repetition(full, beats) if len(beats) > 1 else 0.0,
        'tempo': _tempo_feel(grid['bpm']),
    }
    return {'energy': _to_ten(energy_parts, ENERGY_WEIGHTS), 'danceability': _to_ten(dance_parts, DANCE_WEIGHTS)}
