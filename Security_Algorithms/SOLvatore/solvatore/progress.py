"""Progress lines with an estimated time of arrival, written to standard error."""

from __future__ import annotations

import sys
import time
from typing import TextIO


def format_duration(seconds: float) -> str:
    seconds = int(round(seconds))
    if seconds < 60:
        return f"{seconds}s"
    minutes, seconds = divmod(seconds, 60)
    if minutes < 60:
        return f"{minutes}m{seconds:02d}s"
    hours, minutes = divmod(minutes, 60)
    return f"{hours}h{minutes:02d}m"


class Progress:
    """``update(done, total)`` prints ``label: done/total (p%), elapsed, eta`` at most once per
    ``interval`` seconds. On a terminal the line is rewritten in place."""

    def __init__(self, label: str, enabled: bool, stream: TextIO | None = None, interval: float = 2.0) -> None:
        self.label, self.enabled, self.interval = label, enabled, interval
        self.stream = stream if stream is not None else sys.stderr
        self.started = time.monotonic()
        self._last = 0.0
        self._dirty = False
        self._inplace = bool(getattr(self.stream, "isatty", lambda: False)())

    def update(self, done: int, total: int) -> None:
        if not self.enabled:
            return
        now = time.monotonic()
        if now - self._last < self.interval and done < total:
            return
        self._last = now
        elapsed = now - self.started
        total = max(total, done)
        eta = elapsed * (total - done) / done if done else 0.0
        line = (f"{self.label}: {done}/{total} ({100 * done / max(total, 1):.0f}%), "
                f"elapsed {format_duration(elapsed)}, eta {format_duration(eta)}")
        if self._inplace:
            self.stream.write("\r" + line + "\x1b[K")
            self._dirty = True
        else:
            self.stream.write(line + "\n")
        self.stream.flush()

    def clear(self) -> None:
        """Erase the line on a terminal, so that other output can follow."""
        if self._dirty:
            self.stream.write("\r\x1b[K")
            self.stream.flush()
            self._dirty = False
