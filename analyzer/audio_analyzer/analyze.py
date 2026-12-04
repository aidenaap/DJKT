"""One track in, one JSON-ready result out."""

from . import ANALYZER_VERSION
from .audio import SR, AnalysisError, load_mono
from .cues import detect_cues
from .key import detect_key
from .rhythm import BEATS_PER_BAR, beat_grid, downbeat, onset_envelopes

MIN_SECONDS = 10
# Below these, the track is flagged for the user to check.
LOW_GRID = 0.6
LOW_KEY = 0.1


def analyze_file(path: str, ffmpeg: str | None = None) -> dict:
    y = load_mono(path, ffmpeg)
    duration = len(y) / SR
    if duration < MIN_SECONDS:
        raise AnalysisError('The audio is too short to analyze.')
    full, bass, power = onset_envelopes(y)
    grid = beat_grid(full, bass)
    first_downbeat, downbeat_conf = downbeat(grid, bass, power, duration)
    key = detect_key(y)
    cues = detect_cues(power, first_downbeat, grid['bpm'], duration, downbeat_conf)
    return {
        'analyzerVersion': ANALYZER_VERSION,
        'durationSec': round(duration, 3),
        'bpm': round(grid['bpm'], 2),
        'bpmConfidence': round(grid['confidence'], 3),
        # Constant grid: beat n is at firstBeatSec + n * 60 / bpm. Cue points and Rekordbox TEMPO entries build on this.
        'grid': {
            'firstBeatSec': round(grid['firstBeatSec'], 4),
            'firstDownbeatSec': round(first_downbeat, 4),
            'beatsPerBar': BEATS_PER_BAR,
            'downbeatConfidence': round(downbeat_conf, 3),
        },
        'key': key['key'],
        'camelot': key['camelot'],
        'keyConfidence': round(key['confidence'], 3),
        'lowConfidence': grid['confidence'] < LOW_GRID or key['confidence'] < LOW_KEY,
        # Detected phrases, sections and cue points. User edits are stored apart from this, so re-analysis never replaces them.
        'cues': cues,
    }
