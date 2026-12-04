"""Progress on stderr, which the app prints in its terminal as [analyzer] lines, so a stall shows where it stopped."""

import os
import sys
import time


def log(message: str) -> None:
    print(f'{time.strftime("%H:%M:%S")} pid {os.getpid()}: {message}', file=sys.stderr, flush=True)
