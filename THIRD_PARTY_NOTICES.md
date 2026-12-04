# Third-party notices

Local Playlist Matcher includes the open-source software below. Each component keeps its own license; full license
texts ship with each package: in `resources/analyzer/_internal/*.dist-info` for the analyzer (the LGPL-2.1 text is
`soxr-*.dist-info/licenses/COPYING.LGPL`), and in each package's folder for the app. No GPL, AGPL or non-commercial audio analysis libraries (such as Essentia, aubio or madmom) are used.

## Audio analyzer (`resources/analyzer`)

| Component | License | Use |
| --- | --- | --- |
| [librosa](https://github.com/librosa/librosa) | ISC | STFT, mel spectrogram, onset strength, chroma (CQT and STFT) |
| [NumPy](https://numpy.org) | BSD-3-Clause (bundled parts: 0BSD, MIT, Zlib, CC0) | Numerics |
| [SciPy](https://scipy.org) | BSD-3-Clause | FFT, chirp-z (zoom FFT) |
| [OpenBLAS](https://www.openblas.net), bundled with NumPy/SciPy | BSD-3-Clause | Linear algebra |
| GCC runtime (libgfortran, libquadmath), bundled with SciPy | GPL-3.0 with GCC Runtime Library Exception | Runtime support |
| [Numba](https://numba.pydata.org) / [llvmlite](https://github.com/numba/llvmlite) | BSD-2-Clause; LLVM: Apache-2.0 WITH LLVM-exception | JIT used inside librosa |
| [python-soundfile](https://github.com/bastibe/python-soundfile) | BSD-3-Clause | Audio decoding |
| [libsndfile](https://libsndfile.github.io/libsndfile/) (with libmpg123, LAME, FLAC, Ogg, Vorbis, Opus) | LGPL-2.1-or-later (FLAC, Ogg, Vorbis, Opus: BSD-3-Clause) | WAV, FLAC, OGG, MP3 decoding |
| [python-soxr](https://github.com/dofuuz/python-soxr) / libsoxr | LGPL-2.1-or-later | Resampling to 22.05 kHz |
| lazy_loader, pooch, joblib, threadpoolctl, pycparser | BSD-3-Clause | librosa dependencies |
| decorator | BSD-2-Clause | librosa dependency |
| msgpack, requests | Apache-2.0 | librosa dependencies |
| packaging | Apache-2.0 OR BSD-2-Clause | librosa dependency |
| platformdirs, charset-normalizer, urllib3 | MIT | librosa dependencies |
| idna | BSD-3-Clause | librosa dependency |
| certifi | MPL-2.0 | librosa dependency |
| cffi | MIT-0 | soundfile dependency |
| typing_extensions, Python 3.13 | PSF-2.0 | Runtime |
| [PyInstaller](https://pyinstaller.org) bootloader | GPL-2.0 with bootloader exception (allows any license for the bundled app) | Packaging |

The LGPL libraries (libsndfile, libsoxr and the codecs inside libsndfile) are dynamically linked and ship as separate
files in `resources/analyzer/_internal`, so they can be replaced with compatible builds. Their source is available from
the project links above.

ffmpeg is not bundled. The analyzer only calls the ffmpeg you install yourself (Settings › Download tools) to read
formats libsndfile cannot, such as M4A.

## App (`resources/app.asar`)

| Component | License |
| --- | --- |
| [Electron](https://www.electronjs.org) (Chromium notices in `LICENSES.chromium.html`) | MIT |
| [node-id3](https://github.com/Zazama/node-id3), iconv-lite | MIT |
| [yazl](https://github.com/thejoshwolfe/yazl), buffer-crc32 | MIT |
| [Zod](https://zod.dev) | MIT |

## Key profiles

Key detection uses the published Krumhansl–Kessler (1982) and Temperley (1999) key profiles.
