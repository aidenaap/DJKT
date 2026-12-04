"""Entry point for the bundled analyzer (PyInstaller) and for running from source: python analyzer/main.py"""

import multiprocessing
import os
import tempfile

# One BLAS/numba thread per worker; parallelism comes from the worker processes.
for name in ('OMP_NUM_THREADS', 'OPENBLAS_NUM_THREADS', 'MKL_NUM_THREADS', 'NUMBA_NUM_THREADS'):
    os.environ.setdefault(name, '1')
# librosa caches compiled numba functions; the install folder may be read-only. One folder per analyzer version, so a
# cache left by older code, or damaged by a killed run, is never loaded by new code.
from audio_analyzer import ANALYZER_VERSION  # noqa: E402 - only the version; librosa loads later

os.environ.setdefault('NUMBA_CACHE_DIR', os.path.join(tempfile.gettempdir(), 'synthetic-dj-numba', f'v{ANALYZER_VERSION}'))

if __name__ == '__main__':
    multiprocessing.freeze_support()
    from audio_analyzer.server import main

    main()
