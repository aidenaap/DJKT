"""Decoding to mono float32 at the analysis rate, streamed in blocks so long files stay small in memory."""

import os
import subprocess

import numpy as np
import soundfile as sf
import soxr

SR = 22050
BLOCK = 1 << 16


class AnalysisError(Exception):
    """A failure whose message is shown to the user."""


def load_mono(path: str, ffmpeg: str | None = None) -> np.ndarray:
    """libsndfile (WAV, FLAC, AIFF, OGG, MP3) first; ffmpeg for anything else, such as M4A."""
    if not os.path.isfile(path):
        raise AnalysisError('The file has been moved or deleted.')
    try:
        return _load_soundfile(path)
    except sf.LibsndfileError:
        if not ffmpeg:
            raise AnalysisError('This audio format needs ffmpeg. Set up the download tools in Settings.') from None
        return _load_ffmpeg(path, ffmpeg)


def _load_soundfile(path: str) -> np.ndarray:
    with sf.SoundFile(path) as f:
        native = f.samplerate
        stream = soxr.ResampleStream(native, SR, 1, dtype='float32', quality='HQ') if native != SR else None
        parts = []
        for block in f.blocks(blocksize=BLOCK, dtype='float32', always_2d=True):
            mono = block.mean(axis=1)
            parts.append(stream.resample_chunk(mono) if stream else mono)
        if stream:
            parts.append(stream.resample_chunk(np.zeros(0, np.float32), last=True))
    return np.concatenate(parts) if parts else np.zeros(0, np.float32)


def _load_ffmpeg(path: str, ffmpeg: str) -> np.ndarray:
    args = [ffmpeg, '-nostdin', '-v', 'error', '-i', path, '-vn', '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-']
    try:
        done = subprocess.run(args, capture_output=True, timeout=600, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    except FileNotFoundError:
        raise AnalysisError('ffmpeg was not found. Set up the download tools in Settings.') from None
    if done.returncode != 0:
        lines = done.stderr.decode('utf-8', 'replace').strip().splitlines()
        raise AnalysisError(f'ffmpeg could not read this file. {lines[-1] if lines else ""}'.strip())
    return np.frombuffer(done.stdout, dtype=np.float32)
