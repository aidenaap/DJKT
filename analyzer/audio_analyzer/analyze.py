"""One track in, one JSON-ready result out."""

from . import ANALYZER_VERSION
from .audio import SR, AnalysisError, load_mono
from .cues import detect_cues
from .energy import energy_and_danceability
from .key import detect_key
from .log import log
from .rhythm import BEATS_PER_BAR, BPM_RANGE, beat_grid, downbeat, onset_envelopes

MIN_SECONDS = 10
# Below these, the track is flagged for the user to check.
LOW_GRID = 0.6
LOW_KEY = 0.1


def analyze_file(path: str, ffmpeg: str | None = None, bpm_range: tuple[float, float] = BPM_RANGE) -> dict:
    y = load_mono(path, ffmpeg)
    duration = len(y) / SR
    if duration < MIN_SECONDS:
        raise AnalysisError('The audio is too short to analyze.')
    log(f'decoded {duration:.0f} s; finding the tempo')
    full, bass, power = onset_envelopes(y)
    grid = beat_grid(full, bass, bpm_range)
    first_downbeat, downbeat_conf = downbeat(grid, bass, power, duration)
    log('finding the key')
    key = detect_key(y)
    log('finding cues')
    cues = detect_cues(power, first_downbeat, grid['bpm'], duration, downbeat_conf)
    log('scoring energy and danceability')
    feel = energy_and_danceability(y, full, bass, power, grid, duration)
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
        # 1-10. Energy: loudness, kick, onsets, spectral change, few quiet stretches. Danceability: steady grid, kick on the beat, repeating bars.
        'energy': feel['energy'],
        'danceability': feel['danceability'],
        'lowConfidence': grid['confidence'] < LOW_GRID or key['confidence'] < LOW_KEY,
        # Detected phrases, sections and cue points. User edits are stored apart from this, so re-analysis never replaces them.
        'cues': cues,
    }
