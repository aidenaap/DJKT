"""Checks the analyzer against your own tracks with known BPM and key.

Usage (from analyzer/): python tests/validate.py known.csv
CSV columns: path,bpm,key   e.g.  C:/Music/track.mp3,128,Am   (key may also be Camelot, e.g. 8A)
"""

import csv
import os
import sys
from concurrent.futures import ProcessPoolExecutor

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from audio_analyzer.analyze import analyze_file  # noqa: E402
from audio_analyzer.key import CAMELOT_MAJOR, CAMELOT_MINOR, MAJOR, MINOR  # noqa: E402

CAMELOT = {k: f'{n}B' for k, n in zip(MAJOR, CAMELOT_MAJOR)} | {k: f'{n}A' for k, n in zip(MINOR, CAMELOT_MINOR)}


def camelot(key: str) -> str:
    key = key.strip().replace('min', 'm').replace(' ', '')
    return key.upper() if key[:-1].isdigit() else CAMELOT.get(key, key)


def neighbours(code: str) -> set[str]:
    n, mode = int(code[:-1]), code[-1]
    return {code, f'{n}{"B" if mode == "A" else "A"}', f'{n % 12 + 1}{mode}', f'{(n - 2) % 12 + 1}{mode}'}


def main(csv_path: str) -> None:
    with open(csv_path, newline='', encoding='utf-8') as f:
        rows = [r for r in csv.DictReader(f)]
    with ProcessPoolExecutor() as pool:
        results = list(pool.map(analyze_file, [r['path'] for r in rows]))
    bpm_ok = octave_ok = key_ok = key_near = 0
    for row, r in zip(rows, results):
        bpm, want = float(row['bpm']), camelot(row['key'])
        exact = abs(r['bpm'] - bpm) <= 0.05
        octave = exact or any(abs(r['bpm'] * m - bpm) <= 0.1 for m in (0.5, 2.0))
        bpm_ok += exact
        octave_ok += octave
        key_ok += r['camelot'] == want
        key_near += r['camelot'] in neighbours(want)
        flag = '' if exact and r['camelot'] == want else '  <--'
        print(f"{os.path.basename(row['path'])[:40]:40} bpm {r['bpm']:7.2f} (want {bpm:g})  key {r['camelot']:>3} (want {want}){' low' if r['lowConfidence'] else ''}{flag}")
    n = len(rows) or 1
    print(f'\nBPM within 0.05: {bpm_ok / n:.0%}   allowing half/double: {octave_ok / n:.0%}')
    print(f'Key exact: {key_ok / n:.0%}   exact or Camelot neighbour: {key_near / n:.0%}')


if __name__ == '__main__':
    main(sys.argv[1])
