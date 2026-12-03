"""Entry point for the bundled analyzer (PyInstaller) and for running from source: python analyzer/main.py"""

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
    from audio_analyzer.server import main

    main()
