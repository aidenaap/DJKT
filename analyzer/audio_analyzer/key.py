"""Global key from CQT chroma, scored against Krumhansl-Kessler and Temperley key profiles."""

import librosa
import numpy as np

from .audio import SR

# Coarse hop: a global key needs no fine time detail, and this keeps the CQT cheap.
HOP = 4096

# Krumhansl & Kessler (1982) probe-tone ratings; Temperley (1999) revised profiles. Index 0 is the tonic.
PROFILES = {
    'krumhansl': (
        [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88],
        [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17],
    ),
    'temperley': (
        [5.0, 2.0, 3.5, 2.0, 4.5, 4.0, 2.0, 4.5, 2.0, 3.5, 1.5, 4.0],
        [5.0, 2.0, 3.5, 4.5, 2.0, 4.0, 2.0, 4.5, 3.5, 2.0, 1.5, 4.0],
    ),
}

# Spellings DJ software uses; ID3 TKEY form (e.g. "F#m").
MAJOR = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']
MINOR = ['Cm', 'C#m', 'Dm', 'Ebm', 'Em', 'Fm', 'F#m', 'Gm', 'G#m', 'Am', 'Bbm', 'Bm']
# Camelot wheel number for each tonic pitch class.
CAMELOT_MAJOR = [8, 3, 10, 5, 12, 7, 2, 9, 4, 11, 6, 1]
CAMELOT_MINOR = [5, 12, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10]


def _templates() -> np.ndarray:
    """24 x 12: rows 0-11 major keys C..B, rows 12-23 minor keys, each the z-scored average of all profiles."""
    rows = []
    for mode in (0, 1):
        avg = np.mean([librosa.util.normalize(np.array(p[mode]), norm=2) for p in PROFILES.values()], axis=0)
        rows += [np.roll(avg, tonic) for tonic in range(12)]
    t = np.array(rows)
    return (t - t.mean(axis=1, keepdims=True)) / t.std(axis=1, keepdims=True)


TEMPLATES = _templates()


def _number(i: int) -> int:
    return (CAMELOT_MINOR if i >= 12 else CAMELOT_MAJOR)[i % 12]


def _compatible(camelot: int, minor: bool, i: int) -> bool:
    """Same Camelot number, or one step round the wheel in the same mode."""
    step = (_number(i) - camelot) % 12
    return step == 0 or (step in (1, 11) and (i >= 12) == minor)


def detect_key(y: np.ndarray) -> dict:
    chroma = librosa.feature.chroma_cqt(y=y, sr=SR, hop_length=HOP)
    profile = chroma.sum(axis=1)
    profile = (profile - profile.mean()) / (profile.std() + 1e-12)
    corr = TEMPLATES @ profile / 12  # Pearson correlation with every key
    best = int(np.argmax(corr))
    tonic, minor = best % 12, best >= 12
    camelot = (CAMELOT_MINOR if minor else CAMELOT_MAJOR)[tonic]
    # Confusing the relative key or a fifth (Camelot neighbours) still mixes well, so the margin is
    # measured against the best key that would clash, and scaled so a clear key scores near 1.
    rival = max(corr[i] for i in range(24) if not _compatible(camelot, minor, i))
    confidence = float(np.clip((corr[best] - rival) / 0.5, 0.0, 1.0))
    return {
        'key': MINOR[tonic] if minor else MAJOR[tonic],
        'camelot': f'{camelot}{"A" if minor else "B"}',
        'confidence': confidence,
    }
