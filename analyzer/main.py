"""Entry point for the bundled analyzer (PyInstaller) and for running from source: python analyzer/main.py
Diagnostic for one file: python analyzer/main.py --check "C:/Music/song.mp3" """

import multiprocessing
import os
import tempfile

# One BLAS/numba thread per worker; parallelism comes from the worker processes.
for name in ('OMP_NUM_THREADS', 'OPENBLAS_NUM_THREADS', 'MKL_NUM_THREADS', 'NUMBA_NUM_THREADS'):
    os.environ.setdefault(name, '1')
# librosa caches compiled numba functions; the install folder may be read-only.
os.environ.setdefault('NUMBA_CACHE_DIR', os.path.join(tempfile.gettempdir(), 'audio-analyzer-numba'))

if __name__ == '__main__':
    multiprocessing.freeze_support()
    import sys

    from audio_analyzer.server import check, main

    if len(sys.argv) > 2 and sys.argv[1] == '--check':
        check(sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else None)
    else:
        main()
