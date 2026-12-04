"""Long-lived helper: JSON requests on stdin, one JSON line per reply on stdout, tracks analyzed in parallel worker processes.

Request: {"id": 1, "path": "C:/Music/a.mp3", "ffmpeg": "C:/tools/ffmpeg.exe" | null, "bpmRange": [70, 140]}
Reply:   {"id": 1, "ok": true, "result": {...}} or {"id": 1, "ok": false, "error": "readable message"}
On start it prints {"ready": true, "version": N, "workers": N}, or {"ready": false, "error": "..."} and exits if it cannot run.
"""

import json
import os
import shutil
import sys
import threading
import time
from concurrent.futures import Future, ProcessPoolExecutor
from concurrent.futures.process import BrokenProcessPool

from . import ANALYZER_VERSION
from .log import log as _log

# Compiling librosa's functions from scratch takes about 10 seconds; far longer means the process is stuck.
WARM_TIMEOUT_SEC = 45
# Workers that have not all answered by then are given up on; the helper analyzes in its own process instead.
WORKER_START_SEC = 30


def _exit_with_parent() -> None:
    """Ends this worker soon after the helper that started it is gone. Windows does not end child processes with
    their parent, so without this a closed or crashed app would leave every worker running. Polls the parent's
    handle with a zero timeout, so no native call blocks while the worker runs."""
    import multiprocessing

    parent = multiprocessing.parent_process()
    if parent is None:
        return

    def watch() -> None:
        while parent.is_alive():
            time.sleep(2)
        os._exit(0)

    threading.Thread(target=watch, daemon=True).start()


def _no_crash_dialogs() -> None:
    """Windows: a crashed process exits at once instead of waiting on a hidden error dialog, which would stall the run."""
    if os.name == 'nt':
        import ctypes

        ctypes.windll.kernel32.SetErrorMode(0x0001 | 0x0002 | 0x8000)  # FAILCRITICALERRORS, NOGPFAULTERRORBOX, NOOPENFILEERRORBOX


def _warm() -> None:
    """Runs every librosa/numba code path once on noise, so compiled functions are cached before tracks arrive."""
    import numpy as np

    from .energy import energy_and_danceability
    from .key import detect_key
    from .rhythm import beat_grid, onset_envelopes

    y = np.random.default_rng(0).standard_normal(22050 * 30).astype(np.float32) * 0.1
    full, bass, power = onset_envelopes(y)
    grid = beat_grid(full, bass)
    detect_key(y)
    energy_and_danceability(y, full, bass, power, grid, 30.0)


def _clear_compiled_cache() -> None:
    """A worker crash is most often a damaged numba cache (from a killed run); the next start compiles afresh."""
    cache = os.environ.get('NUMBA_CACHE_DIR')
    if cache:
        shutil.rmtree(cache, ignore_errors=True)


def _warm_process() -> None:
    _no_crash_dialogs()
    _log('compiling')
    _warm()
    _log('compiled')


def _stop_pool(pool: ProcessPoolExecutor) -> None:
    """Ends a pool now, stuck workers included."""
    processes = list((pool._processes or {}).values())  # noqa: SLF001 - no public API ends the workers
    pool.shutdown(wait=False, cancel_futures=True)
    for process in processes:
        process.terminate()


def _warm_cache() -> bool:
    """Compiles into the cache in one separate process before the workers start: several workers compiling at once can
    damage it. A crash there (a damaged cache) clears the cache and tries once more. False if both attempts failed."""
    for attempt in range(2):
        pool = ProcessPoolExecutor(max_workers=1)
        try:
            pool.submit(_warm_process).result(timeout=WARM_TIMEOUT_SEC)
            pool.shutdown()
            return True
        except BrokenProcessPool:
            _log(f'compile process crashed (attempt {attempt + 1}); clearing the cache')
        except TimeoutError:
            _log(f'compile process took over {WARM_TIMEOUT_SEC} s (attempt {attempt + 1}); clearing the cache')
        except Exception as e:  # noqa: BLE001 - logged; the helper falls back to analyzing in its own process
            _log(f'compile process failed (attempt {attempt + 1}): {type(e).__name__}: {e}')
        _stop_pool(pool)
        _clear_compiled_cache()
    return False


def _ping() -> int:
    time.sleep(0.2)  # held briefly, so each ping needs its own worker and every worker is started
    return os.getpid()


def _start_pool(workers: int) -> ProcessPoolExecutor | None:
    """Starts every worker and waits until each answers. None if they do not all answer within WORKER_START_SEC,
    so the helper analyzes in its own process instead of waiting forever."""
    pool = ProcessPoolExecutor(max_workers=workers, initializer=_init_worker)
    try:
        pings = [pool.submit(_ping) for _ in range(workers)]
        deadline = time.monotonic() + WORKER_START_SEC
        pids = {f.result(timeout=max(0.1, deadline - time.monotonic())) for f in pings}
        _log(f'{len(pids)} workers answered')
        return pool
    except Exception as e:  # noqa: BLE001 - TimeoutError, BrokenProcessPool, ...: fall back instead of stalling
        _log(f'workers did not start ({type(e).__name__}: {e}); analyzing in this process instead')
        _stop_pool(pool)
        return None


def _requests_stream():
    """Reads requests from a private copy of stdin and gives fd 0 to NUL. On Windows a read waiting on a pipe blocks
    any other process that touches the same pipe, so worker processes that inherited it hung while starting."""
    private = os.dup(sys.stdin.fileno())  # not inherited by child processes
    null = os.open(os.devnull, os.O_RDONLY)
    os.dup2(null, 0)
    os.close(null)
    if os.name == 'nt':
        import ctypes
        import msvcrt

        ctypes.windll.kernel32.SetStdHandle(-10, msvcrt.get_osfhandle(0))  # STD_INPUT_HANDLE
    sys.stdin = open(os.devnull, encoding='utf-8')  # noqa: SIM115 - lives as long as the process
    return os.fdopen(private, 'r', encoding='utf-8')  # the app writes UTF-8; Windows defaults to the ANSI code page


def _init_worker() -> None:
    # No warm-up here: the helper already compiled into the cache, and four workers loading it at once gained nothing.
    _log('worker started')
    _no_crash_dialogs()
    _exit_with_parent()


def _analyze(path: str, ffmpeg: str | None, bpm_range: tuple[float, float]) -> dict:
    from .analyze import analyze_file
    from .audio import AnalysisError

    _log(f'analyzing {os.path.basename(path)}')
    try:
        result = analyze_file(path, ffmpeg, bpm_range)
        _log(f'done {os.path.basename(path)}')
        return {'ok': True, 'result': result}
    except AnalysisError as e:
        return {'ok': False, 'error': str(e)}
    except Exception as e:  # noqa: BLE001 - one bad file must not stop the helper
        return {'ok': False, 'error': f'Could not analyze this file. {type(e).__name__}: {e}'}


def _missing_dependency() -> str | None:
    """Imports what the workers need here first, so a broken environment is reported once instead of per track."""
    for module in ('numpy', 'scipy', 'soundfile', 'soxr', 'librosa'):
        try:
            __import__(module)
        except Exception as e:  # noqa: BLE001 - ImportError, or a DLL that fails to load
            return f'Python package "{module}" could not be loaded ({type(e).__name__}: {e}).'
    return None


def _worker_count() -> int:
    """SYNTHETIC_DJ_ANALYZER_WORKERS=1 forces analysis in the helper's own process (slower, but no worker processes)."""
    forced = os.environ.get('SYNTHETIC_DJ_ANALYZER_WORKERS', '').strip()
    if forced.isdigit() and int(forced) >= 1:
        return min(int(forced), 8)
    return max(1, min(4, (os.cpu_count() or 2) - 1))  # leave a core free for the app


def _parse(line: str) -> tuple[object, tuple] | None:
    try:
        request = json.loads(line)
        lo, hi = (float(b) for b in request['bpmRange'])
        return request['id'], (str(request['path']), request.get('ffmpeg'), (lo, hi))
    except (ValueError, KeyError, TypeError):
        return None


def main() -> None:
    # Only replies go to stdout; anything a library prints goes to stderr.
    out = os.fdopen(os.dup(sys.stdout.fileno()), 'w', encoding='utf-8', buffering=1)
    sys.stdout = sys.stderr
    requests = _requests_stream()
    lock = threading.Lock()

    def send(message: dict) -> None:
        with lock:
            out.write(json.dumps(message) + '\n')

    _log(f'helper starting (Python {sys.version.split()[0]}, cache {os.environ.get("NUMBA_CACHE_DIR")})')
    missing = _missing_dependency()
    if missing:
        print(missing, file=sys.stderr)
        send({'ready': False, 'error': missing})
        return
    _no_crash_dialogs()

    workers = _worker_count()
    pool = _start_pool(workers) if workers > 1 and _warm_cache() else None
    if pool is None:
        _run_in_process(requests, send)
    else:
        _run_pool(pool, workers, requests, send)


def _run_in_process(requests, send) -> None:
    """One track at a time in this process: no worker processes to start or lose."""
    send({'ready': True, 'version': ANALYZER_VERSION, 'workers': 1})
    _log('ready, analyzing in this process')
    for line in requests:
        parsed = _parse(line)
        if parsed is None:
            send({'id': None, 'ok': False, 'error': 'Invalid request.'})
            continue
        request_id, args = parsed
        send({'id': request_id, **_analyze(*args)})
    os._exit(0)  # stdin closed: the app quit


def _run_pool(pool: ProcessPoolExecutor, workers: int, requests, send) -> None:
    def reply(request_id: object, future: Future) -> None:
        try:
            send({'id': request_id, **future.result()})
        except BrokenProcessPool:
            # A worker died (e.g. out of memory). Exit so the app restarts a fresh helper.
            _log('a worker process crashed; clearing the compiled-code cache')
            _clear_compiled_cache()
            send({'id': request_id, 'ok': False, 'error': 'The analyzer stopped unexpectedly. Try again.'})
            os._exit(1)

    send({'ready': True, 'version': ANALYZER_VERSION, 'workers': workers})
    _log(f'ready with {workers} workers')
    for line in requests:
        parsed = _parse(line)
        if parsed is None:
            send({'id': None, 'ok': False, 'error': 'Invalid request.'})
            continue
        request_id, args = parsed
        future = pool.submit(_analyze, *args)
        _log(f'queued request {request_id}')
        future.add_done_callback(lambda f, i=request_id: reply(i, f))
    # stdin closed: the app quit. Drop queued work and end the workers now instead of waiting for their tracks.
    _stop_pool(pool)
    os._exit(0)
