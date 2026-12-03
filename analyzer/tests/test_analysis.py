"""Synthetic tracks with exact BPM, beat phase, downbeat and key. Run from analyzer/: python -m unittest discover -s tests"""

import os
import sys
import tempfile
import unittest

import soundfile as sf

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from audio_analyzer.analyze import analyze_file  # noqa: E402
from audio_analyzer.audio import AnalysisError  # noqa: E402
from synth import SR, make_track  # noqa: E402

OFFSET = 0.37
# (bpm, tonic pitch class, minor, expected key, expected Camelot)
CASES = [
    (128.0, 9, True, 'Am', '8A'),
    (127.95, 0, False, 'C', '8B'),
    (174.0, 4, True, 'Em', '9A'),
    (122.5, 7, False, 'G', '9B'),
    (140.0, 2, True, 'Dm', '7A'),
    (95.3, 10, False, 'Bb', '6B'),
    (150.0, 1, False, 'Db', '3B'),
    (126.0, 5, True, 'Fm', '4A'),
]


class AnalysisTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.dir = tempfile.TemporaryDirectory()

    @classmethod
    def tearDownClass(cls):
        cls.dir.cleanup()

    def analyze(self, y, name='t.flac'):
        path = os.path.join(self.dir.name, name)
        sf.write(path, y, SR)
        return analyze_file(path)

    def test_known_tracks(self):
        for bpm, tonic, minor, key, camelot in CASES:
            with self.subTest(bpm=bpm, key=key):
                r = self.analyze(make_track(bpm, tonic, minor))
                period = 60 / bpm
                self.assertAlmostEqual(r['bpm'], bpm, delta=0.01)
                self.assertGreater(r['bpmConfidence'], 0.9)
                # Within 15 ms of a true beat, and of the true downbeat (bar = 4 beats).
                self.assertLess(abs((r['grid']['firstBeatSec'] - OFFSET + period / 2) % period - period / 2), 0.015)
                bar = 4 * period
                self.assertLess(abs((r['grid']['firstDownbeatSec'] - OFFSET + bar / 2) % bar - bar / 2), 0.015)
                self.assertEqual((r['key'], r['camelot']), (key, camelot))
                self.assertFalse(r['lowConfidence'])

    def test_mp3_decodes(self):
        r = self.analyze(make_track(124.0, 9, True, seconds=60), 't.mp3')
        self.assertAlmostEqual(r['bpm'], 124.0, delta=0.01)

    def test_unsteady_tempo_is_flagged(self):
        # Two halves at different tempos cannot share one grid.
        import numpy as np

        y = np.concatenate([make_track(120.0, 0, False, seconds=60), make_track(127.0, 0, False, seconds=60, seed=1)])
        self.assertTrue(self.analyze(y)['lowConfidence'])

    def test_errors_are_readable(self):
        with self.assertRaisesRegex(AnalysisError, 'moved or deleted'):
            analyze_file(os.path.join(self.dir.name, 'missing.mp3'))
        with self.assertRaisesRegex(AnalysisError, 'too short'):
            self.analyze(make_track(120.0, 0, False, seconds=12)[: SR * 5])


if __name__ == '__main__':
    unittest.main()
