"""Phrases, sections and cue points from the constant grid: downbeats grouped into 8-bar phrases, each phrase
scored by loudness and bass, then labeled intro, main, build, drop, breakdown or outro."""

import librosa
import numpy as np

from .audio import SR
from .rhythm import BEATS_PER_BAR, HOP

PHRASE_BARS = 8
# Bars on each side of a boundary when measuring how much the music changes there.
WINDOW_BARS = 4
HIGH, LOW = 0.6, 0.35
# Level a breakdown's last phrase must rise by to count as a build.
BUILD_RISE = 0.15
LOW_CUES = 0.45
BASS_HZ = 150


def _bar_features(power: np.ndarray, bars: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Per bar: loudness and bass level in dB, and mean MFCCs (timbre)."""
    bins = librosa.fft_frequencies(sr=SR, n_fft=2048)
    loud = 10 * np.log10(power.sum(axis=0) + 1e-10)
    bass = 10 * np.log10(power[bins < BASS_HZ].sum(axis=0) + 1e-10)
    mfcc = librosa.feature.mfcc(S=librosa.power_to_db(librosa.feature.melspectrogram(S=power, sr=SR)), n_mfcc=13)[1:]
    edges = np.minimum((bars * SR / HOP).round().astype(int), power.shape[1])
    spans = [(a, max(b, a + 1)) for a, b in zip(edges[:-1], edges[1:])]
    return (
        np.array([loud[a:b].mean() for a, b in spans]),
        np.array([bass[a:b].mean() for a, b in spans]),
        np.array([mfcc[:, a:b].mean(axis=1) for a, b in spans]),
    )


def _z(x: np.ndarray) -> np.ndarray:
    return (x - x.mean()) / (x.std() + 1e-9)


def _phrase_offset(features: np.ndarray) -> tuple[int, float]:
    """Which bar (0-7) phrases start on: the offset whose boundaries line up with the biggest changes, and the margin."""
    n = len(features)
    novelty = np.zeros(n)
    for i in range(WINDOW_BARS, n - WINDOW_BARS + 1):
        novelty[i] = np.linalg.norm(features[i : i + WINDOW_BARS].mean(axis=0) - features[i - WINDOW_BARS : i].mean(axis=0))
    by_offset = np.array([novelty[o::PHRASE_BARS].mean() for o in range(PHRASE_BARS)])
    best = int(np.argmax(by_offset))
    return best, float(np.clip((by_offset[best] - np.median(by_offset)) / (by_offset[best] + 1e-9), 0.0, 1.0))


def _label(levels: np.ndarray) -> list[str]:
    """intro and outro are the quieter runs at the ends; a high phrase after a quieter run in the middle is a drop."""
    n = len(levels)
    high = levels >= HIGH
    if not high.any():
        return ['main'] * n
    first, last = int(np.argmax(high)), n - 1 - int(np.argmax(high[::-1]))
    labels = ['intro'] * first + ['main'] * (last - first + 1) + ['outro'] * (n - 1 - last)
    i = first
    while i <= last:
        if high[i]:
            i += 1
            continue
        run_end = i
        while not high[run_end]:
            run_end += 1
        # A quiet run between two high parts: breakdown, with its last phrase as the build when it rises.
        for j in range(i, run_end):
            labels[j] = 'breakdown'
        if run_end - i >= 2 and levels[run_end - 1] - levels[run_end - 2] > BUILD_RISE:
            labels[run_end - 1] = 'build'
        quiet = levels[i:run_end].min() <= LOW
        i = run_end
        # The whole high run after a clearly quiet one is the drop.
        while i <= last and high[i]:
            if quiet:
                labels[i] = 'drop'
            i += 1
    return labels


HOT_CUES = [('A', 'Intro'), ('B', 'Main'), ('C', 'Drop'), ('D', 'Breakdown'), ('E', 'Drop 2'), ('F', 'Outro')]


def detect_cues(power: np.ndarray, first_downbeat: float, bpm: float, duration: float, downbeat_conf: float) -> dict:
    bar = BEATS_PER_BAR * 60.0 / bpm
    bars = np.arange(first_downbeat, duration, bar)
    if len(bars) < PHRASE_BARS * 2 + 1:
        point = {'name': 'Intro', 'kind': 'hot', 'slot': 0, 'startSec': round(first_downbeat, 4), 'section': 'intro', 'memory': True}
        return {'confidence': 0.0, 'lowConfidence': True, 'sections': [], 'points': [point]}

    loud, bass, mfcc = _bar_features(power, bars)
    level = 0.5 * _z(loud) + 0.5 * _z(bass)
    offset, align = _phrase_offset(np.column_stack([_z(loud), _z(bass), 0.5 * (mfcc - mfcc.mean(axis=0)) / (mfcc.std(axis=0) + 1e-9)]))

    # Phrase starts in bars. A lead-in shorter than a phrase stays its own section; a short tail joins the last phrase.
    starts = ([0] if offset else []) + list(range(offset, len(bars) - 1, PHRASE_BARS))
    if len(starts) > 1 and len(bars) - 1 - starts[-1] < PHRASE_BARS // 2:
        starts.pop()
    ends = starts[1:] + [len(bars) - 1]
    raw = np.array([level[a:b].mean() for a, b in zip(starts, ends)])
    levels = (raw - raw.min()) / (raw.max() - raw.min() + 1e-9)
    labels = _label(levels)

    # Consecutive phrases with one label form a section.
    sections = []
    for s, e, lab in zip(starts, ends, labels):
        if sections and sections[-1]['label'] == lab:
            sections[-1]['bars'] += e - s
        else:
            sections.append({'label': lab, 'startSec': round(float(bars[s]), 4), 'bars': e - s})

    first_of = lambda lab, n=0: [s for s in sections if s['label'] == lab][n:n + 1]  # noqa: E731
    main_start = next((s for s in sections if s['label'] != 'intro'), None)
    picks = {
        'A': {'startSec': round(first_downbeat, 4), 'label': 'intro'},
        'B': main_start if main_start and main_start['startSec'] > first_downbeat else None,
        'C': (first_of('drop') or [None])[0],
        'D': (first_of('breakdown') or [None])[0],
        'E': (first_of('drop', 1) or [None])[0],
        'F': (first_of('outro') or [None])[0],
    }
    points = []
    for slot, (letter, name) in enumerate(HOT_CUES):
        if picks[letter]:
            points.append({'name': name, 'kind': 'hot', 'slot': slot, 'startSec': picks[letter]['startSec'], 'section': picks[letter]['label'], 'memory': True})
    # Hot cues double as memory cues ('memory': True); other section starts get a memory-only cue, so CDJs
    # without hot cues can still jump between parts.
    hot_at = {p['startSec'] for p in points}
    for s in sections:
        if s['startSec'] in hot_at:
            continue
        points.append({'name': s['label'].capitalize(), 'kind': 'memory', 'slot': None, 'startSec': s['startSec'], 'section': s['label'], 'memory': True})

    contrast = float(np.ptp(loud[: ends[-1]]))
    confidence = float(np.clip(0.5 * align + 0.5 * min(contrast / 6.0, 1.0), 0.0, 1.0) * min(1.0, 0.5 + downbeat_conf))
    return {
        'confidence': round(confidence, 3),
        'lowConfidence': confidence < LOW_CUES or not any(s['label'] == 'drop' for s in sections),
        'sections': sections,
        'points': sorted(points, key=lambda p: (p['startSec'], p['kind'] != 'hot')),
    }
