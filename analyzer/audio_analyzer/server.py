"""Long-lived helper: JSON requests on stdin, one JSON line per reply on stdout, tracks analyzed in parallel worker processes.

Request: {"id": 1, "path": "C:/Music/a.mp3", "ffmpeg": "C:/tools/ffmpeg.exe" | null}
Reply:   {"id": 1, "ok": true, "result": {...}} or {"id": 1, "ok": false, "error": "readable message"}
On start it prints {"ready": true, "version": N, "workers": N}, or {"ready": false, "error": "..."} and exits if it cannot run.
"""

import json
import os
import sys
import threading
import time
from concurrent.futures import Future, ProcessPoolExecutor
from concurrent.futures.process import BrokenProcessPool

from . import ANALYZER_VERSION


def _init_worker() -> None:
    # Pays librosa's import and first-call costs once per worker, not on the first track.
    import numpy as np

    from .key import detect_key
    from .rhythm import beat_grid, onset_envelopes

    y = np.random.default_rng(0).standard_normal(22050 * 30).astype(np.float32) * 0.1
    full, bass, _ = onset_envelopes(y)
    beat_grid(full, bass)
    detect_key(y)


def _analyze(path: str, ffmpeg: str | None) -> dict:
    from .analyze import analyze_file
    from .audio import AnalysisError

    try:
        return {'ok': True, 'result': analyze_file(path, ffmpeg)}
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


def log(message: str) -> None:
    """Progress for the app's log; stderr only, so it never mixes with replies."""
    print(f'{time.strftime("%H:%M:%S")} {message}', file=sys.stderr, flush=True)


def check(path: str, ffmpeg: str | None = None) -> None:
    """Diagnostic: python analyzer/main.py --check "C:/Music/song.mp3" [ffmpeg.exe]. Analyzes one file here, without workers."""
    log(f'Python {sys.version.split()[0]} at {sys.executable}')
    missing = _missing_dependency()
    if missing:
        log(missing)
        sys.exit(1)
    from .analyze import analyze_file

    log(f'Analyzing {path}')
    started = time.monotonic()
    result = analyze_file(path, ffmpeg)
    log(f'Done in {time.monotonic() - started:.1f} s')
    print(json.dumps(result, indent=2), file=sys.__stdout__)


def main() -> None:
    # Only replies go to stdout; anything a library prints goes to stderr.
    out = os.fdopen(os.dup(sys.stdout.fileno()), 'w', encoding='utf-8', buffering=1)
    sys.stdout = sys.stderr
    sys.stdin.reconfigure(encoding='utf-8')  # the app writes UTF-8; Windows defaults to the ANSI code page
    lock = threading.Lock()

    def send(message: dict) -> None:
        with lock:
            out.write(json.dumps(message) + '\n')

    log(f'Python {sys.version.split()[0]} at {sys.executable}')
    missing = _missing_dependency()
    if missing:
        log(missing)
        send({'ready': False, 'error': missing})
        return

    def reply(request_id: object, future: Future, started: float) -> None:
        try:
            message = future.result()
            log(f'#{request_id} {"done" if message["ok"] else "failed: " + message["error"]} in {time.monotonic() - started:.1f} s')
            send({'id': request_id, **message})
        except BrokenProcessPool:
            # A worker died (e.g. out of memory). Exit so the app restarts a fresh helper.
            send({'id': request_id, 'ok': False, 'error': 'The analyzer stopped unexpectedly. Try again.'})
            os._exit(1)

    workers = max(1, min(4, (os.cpu_count() or 2) - 1))  # leave a core free for the app
    # Worker processes must not inherit stdin: on Windows a child touching a pipe the parent is blocked reading can hang.
    os.set_inheritable(sys.stdin.fileno(), False)
    with ProcessPoolExecutor(max_workers=workers, initializer=_init_worker) as pool:
        log(f'Starting {workers} workers (the first start compiles librosa and can take a minute or two)')
        started = time.monotonic()
        try:
            # Start and warm every worker before reading requests, so a broken worker is reported here, not per track.
            for future in [pool.submit(int) for _ in range(workers)]:
                future.result()
        except BrokenProcessPool:
            send({'ready': False, 'error': 'The analyzer workers could not start. See the [analyzer] lines in the terminal.'})
            os._exit(1)
        log(f'Ready in {time.monotonic() - started:.1f} s')
        send({'ready': True, 'version': ANALYZER_VERSION, 'workers': workers})
        for line in sys.stdin:
            try:
                request = json.loads(line)
                request_id = request['id']
                log(f'#{request_id} {request["path"]}')
                future = pool.submit(_analyze, str(request['path']), request.get('ffmpeg'))
            except (ValueError, KeyError, TypeError):
                send({'id': None, 'ok': False, 'error': 'Invalid request.'})
                continue
            future.add_done_callback(lambda f, i=request_id, t=time.monotonic(): reply(i, f, t))
        # stdin closed: the app quit. Queued work is dropped.
        pool.shutdown(wait=False, cancel_futures=True)
