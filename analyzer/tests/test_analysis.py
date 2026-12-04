"""Synthetic tracks with exact BPM, beat phase, downbeat and key. Run from analyzer/: python -m unittest discover -s tests"""

import os
import sys
import tempfile
import unittest

import soundfile as sf

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from audio_analyzer.analyze import analyze_file  # noqa: E402
from audio_analyzer.audio import AnalysisError  # noqa: E402
from synth import CLUB_LAYOUT, SR, make_structured_track, make_track  # noqa: E402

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

    def analyze(self, y, name='t.flac', bpm_range=(70.0, 140.0)):
        path = os.path.join(self.dir.name, name)
        sf.write(path, y, SR)
        return analyze_file(path, bpm_range=bpm_range)

    def test_known_tracks(self):
        for bpm, tonic, minor, key, camelot in CASES:
            with self.subTest(bpm=bpm, key=key):
                # The preset range that holds this tempo.
                r = self.analyze(make_track(bpm, tonic, minor), bpm_range=(70.0, 140.0) if bpm < 140 else (88.0, 176.0))
                period = 60 / bpm
                self.assertAlmostEqual(r['bpm'], bpm, delta=0.01)
                self.assertGreater(r['bpmConfidence'], 0.9)
                # Within 15 ms of a true beat, and of the true downbeat (bar = 4 beats).
                self.assertLess(abs((r['grid']['firstBeatSec'] - OFFSET + period / 2) % period - period / 2), 0.015)
                bar = 4 * period
                self.assertLess(abs((r['grid']['firstDownbeatSec'] - OFFSET + bar / 2) % bar - bar / 2), 0.015)
                self.assertEqual((r['key'], r['camelot']), (key, camelot))
                self.assertFalse(r['lowConfidence'])

    def test_tempo_folds_into_range(self):
        # Half and double tempos are one track's answer in a one-octave range.
        for bpm, bpm_range, expected in [(150.0, (70.0, 140.0), 75.0), (74.0, (78.0, 156.0), 148.0), (174.0, (70.0, 140.0), 87.0)]:
            with self.subTest(bpm=bpm, bpm_range=bpm_range):
                r = self.analyze(make_track(bpm, 0, False), bpm_range=bpm_range)
                self.assertAlmostEqual(r['bpm'], expected, delta=0.01)
                period = 60 / bpm
                self.assertLess(abs((r['grid']['firstBeatSec'] - OFFSET + period / 2) % period - period / 2), 0.015)

    def test_mp3_decodes(self):
        r = self.analyze(make_track(124.0, 9, True, seconds=60), 't.mp3')
        self.assertAlmostEqual(r['bpm'], 124.0, delta=0.01)

    def test_unsteady_tempo_is_flagged(self):
        # Two halves at different tempos cannot share one grid.
        import numpy as np

        y = np.concatenate([make_track(120.0, 0, False, seconds=60), make_track(127.0, 0, False, seconds=60, seed=1)])
        self.assertTrue(self.analyze(y)['lowConfidence'])

    def test_cues_follow_sections(self):
        bpm = 126.0
        bar = 4 * 60 / bpm
        r = self.analyze(make_structured_track(bpm))
        cues = r['cues']
        starts, at = {}, 0
        for label, bars, *_ in CLUB_LAYOUT:
            starts.setdefault(label, OFFSET + at * bar)
            at += bars
        self.assertEqual([s['label'] for s in cues['sections']], ['intro', 'main', 'breakdown', 'drop', 'outro'])
        hot = {p['name']: p['startSec'] for p in cues['points'] if p['kind'] == 'hot'}
        expected = {'Intro': OFFSET, 'Main': starts['main'], 'Drop': starts['drop'], 'Breakdown': starts['breakdown'], 'Outro': starts['outro']}
        for name, sec in expected.items():
            with self.subTest(cue=name):
                self.assertAlmostEqual(hot[name], sec, delta=0.03)
        self.assertNotIn('Drop 2', hot)
        self.assertFalse(cues['lowConfidence'])

    def test_build_and_second_drop(self):
        layout = [('intro', 16, True, False, 0.5), ('main', 16, True, True, 0.85), ('breakdown', 8, False, False, 0.3), ('build', 8, True, False, 0.55),
                  ('drop', 16, True, True, 1.0), ('breakdown', 16, False, False, 0.35), ('drop', 16, True, True, 1.0), ('outro', 16, True, False, 0.45)]
        cues = self.analyze(make_structured_track(124.0, layout))['cues']
        self.assertEqual([s['label'] for s in cues['sections']], [s[0] for s in layout])
        bar = 4 * 60 / 124.0
        hot = {p['name']: p['startSec'] for p in cues['points'] if p['kind'] == 'hot'}
        self.assertAlmostEqual(hot['Drop 2'], OFFSET + 80 * bar, delta=0.03)

    def test_flat_track_cues_are_flagged(self):
        self.assertTrue(self.analyze(make_track(128.0, 9, True))['cues']['lowConfidence'])

    def test_energy_and_danceability(self):
        import numpy as np

        club = self.analyze(make_track(128.0, 9, True), 'club.flac')
        t = np.arange(SR * 60) / SR
        # Loud sustained chord with a slow swell: no kick, no beat, no repeating bars.
        pad = sum(np.sin(2 * np.pi * f * t) for f in (220, 277, 330)) * (0.6 + 0.4 * np.sin(2 * np.pi * t / 8))
        calm = self.analyze((pad / np.abs(pad).max() * 0.9).astype(np.float32), 'pad.flac')
        for r in (club, calm):
            self.assertIn(r['energy'], range(1, 11))
            self.assertIn(r['danceability'], range(1, 11))
        self.assertGreaterEqual(club['energy'] - calm['energy'], 2)
        self.assertGreaterEqual(club['danceability'], 8)
        self.assertLessEqual(calm['danceability'], 4)

    def test_errors_are_readable(self):
        with self.assertRaisesRegex(AnalysisError, 'moved or deleted'):
            analyze_file(os.path.join(self.dir.name, 'missing.mp3'))
        with self.assertRaisesRegex(AnalysisError, 'too short'):
            self.analyze(make_track(120.0, 0, False, seconds=12)[: SR * 5])


if __name__ == '__main__':
    unittest.main()
