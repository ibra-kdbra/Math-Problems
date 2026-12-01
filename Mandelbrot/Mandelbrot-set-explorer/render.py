"""Escape-time maths and rendering for the Mandelbrot set explorer (no GUI code).

A view is a centre x + iy, a radius (half the shorter side of the visible rectangle of the complex
plane), an image size in pixels and an iteration limit. `escape_times(view)` returns the escape
count of every pixel as a NumPy array; `smooth_escape_times(view)` returns a continuous version of
it. `Renderer` computes either in one process or split into horizontal bands that a pool of worker
processes computes in parallel, in the foreground (`render`) or as a background job (`submit`).
"""

from __future__ import annotations

import math
import os
import threading
from concurrent.futures import Executor, Future, ProcessPoolExecutor, ThreadPoolExecutor
from dataclasses import dataclass, replace
from itertools import pairwise

import numpy as np

# Points that did not escape within the iteration limit (and so are taken to be in the set) get
# this value; escape counts start at 1.
INSIDE = -1
# |z| > 2 is tested as x^2 + y^2 > 4.
ESCAPE_RADIUS_SQUARED = 4.0
BAILOUT = ESCAPE_RADIUS_SQUARED
# The smooth count keeps iterating to |z| > 256, where log|z| is accurate.
SMOOTH_RADIUS_SQUARED = 65536.0
# An orbit that comes back this close (in |dx| + |dy|) to an earlier point has settled on a cycle.
CYCLE_TOLERANCE = 1e-14
CYCLE_CHECK_FROM = 48  # exterior points are gone by now; only the long-lived ones are tested (and kept track of from step 32)
CYCLE_CHECK_EVERY = 8  # a cycle of any period is still found, at most 8 times its length later
ZOOM_FACTOR = 10.0
MAX_PIXELS = 40_000_000  # the largest image a view may describe


@dataclass(frozen=True)
class View:
    """The part of the plane on screen and how finely it is sampled."""

    x: float = -0.75
    y: float = 0.0
    radius: float = 1.5
    width: int = 800
    height: int = 800
    iterations: int = 200

    @property
    def step(self) -> float:
        """Distance between neighbouring pixel centres in the complex plane."""
        return 2.0 * self.radius / min(self.width, self.height)

    def point(self, px: float, py: float) -> tuple[float, float]:
        """The plane point at window position (px, py); row 0 is the top, so y grows upwards."""
        return (self.x + (px - self.width / 2) * self.step,
                self.y - (py - self.height / 2) * self.step)

    def bounds(self) -> tuple[float, float, float, float]:
        """(left, right, bottom, top) edges of the visible rectangle."""
        left, top = self.point(0, 0)
        right, bottom = self.point(self.width, self.height)
        return left, right, bottom, top

    def centred_on(self, px: float, py: float) -> View:
        x, y = self.point(px, py)
        return replace(self, x=x, y=y)

    def zoomed_in(self, px: float, py: float, factor: float = ZOOM_FACTOR) -> View:
        """Centre on the point under (px, py) and magnify by `factor`."""
        return replace(self.centred_on(px, py), radius=self.radius / factor)

    def zoomed_out(self, px: float, py: float, factor: float = ZOOM_FACTOR) -> View:
        return replace(self.centred_on(px, py), radius=self.radius * factor)

    def zoomed_at(self, px: float, py: float, factor: float) -> View:
        """Magnify by `factor` (< 1 zooms out) keeping the point under (px, py) where it is."""
        x, y = self.point(px, py)
        radius = self.radius / factor
        step = 2.0 * radius / min(self.width, self.height)
        return replace(self, radius=radius, x=x - (px - self.width / 2) * step,
                       y=y + (py - self.height / 2) * step)

    def panned(self, dx: float, dy: float) -> View:
        """The view after dragging the picture by (dx, dy) pixels: what was under the pointer
        follows it (dragging right shows more of the left)."""
        return replace(self, x=self.x - dx * self.step, y=self.y + dy * self.step)

    def boxed(self, left: float, top: float, right: float, bottom: float) -> View:
        """The view that just shows the pixel box (left, top)-(right, bottom): centred on the
        box, magnified so that the whole box fits."""
        left, right = sorted((left, right))
        top, bottom = sorted((top, bottom))
        box_w, box_h = max(right - left, 1e-9), max(bottom - top, 1e-9)
        x, y = self.point((left + right) / 2, (top + bottom) / 2)
        scale = max(box_w / self.width, box_h / self.height)
        return replace(self, x=x, y=y, radius=self.radius * scale)

    def sized(self, width: int, height: int) -> View:
        """The same centre and radius (half the shorter side) at another image size."""
        return replace(self, width=int(width), height=int(height))

    def valid(self) -> bool:
        """Whether every field is a sensible number (finite, positive sizes within limits)."""
        numbers = (self.x, self.y, self.radius)
        return (all(math.isfinite(v) for v in numbers) and self.radius > 0
                and self.width >= 1 and self.height >= 1 and self.width * self.height <= MAX_PIXELS
                and self.iterations >= 1)


def escape_time(c_re: float, c_im: float, limit: int) -> int:
    """Escape count of one point: the first n >= 1 with |z_n| > 2, where z_0 = 0 and
    z_{n+1} = z_n^2 + c, or INSIDE if there is none up to n = limit.

    This plain loop is the reference for the vectorised renderer, which performs exactly the
    same floating-point operations in the same order and so gives identical counts.
    """
    zr = zi = 0.0
    zr2 = zi2 = 0.0  # zr^2 and zi^2, reused by the next step
    for n in range(1, limit + 1):
        zi = (zr + zr) * zi + c_im  # Im(z^2 + c) = 2 zr zi + c_im
        zr = zr2 - zi2 + c_re  # Re(z^2 + c) = zr^2 - zi^2 + c_re
        zr2 = zr * zr
        zi2 = zi * zi
        if zr2 + zi2 > ESCAPE_RADIUS_SQUARED:
            return n
    return INSIDE


def known_inside(c_re: np.ndarray, c_im: np.ndarray) -> np.ndarray:
    """True for points of the main cardioid or the period-2 disc, which never escape.

    The cardioid is the set of c = w/2 - w^2/4 with |w| <= 1; with q = (x - 1/4)^2 + y^2 it is
    q (q + x - 1/4) <= y^2 / 4. The disc |c + 1| <= 1/4 holds the points with an attracting
    2-cycle. Skipping them saves the full iteration limit for a large share of most views.
    """
    shifted = c_re - 0.25
    q = shifted * shifted + c_im * c_im
    cardioid = q * (q + shifted) <= 0.25 * c_im * c_im
    disc = (c_re + 1.0) ** 2 + c_im * c_im <= 0.0625
    return cardioid | disc


def _axes(view: View, row_start: int, row_stop: int) -> tuple[np.ndarray, np.ndarray]:
    """The flattened real and imaginary parts of the pixel-centre points of rows [row_start, row_stop)."""
    columns = np.arange(view.width, dtype=np.float64) + 0.5
    rows = np.arange(row_start, row_stop, dtype=np.float64) + 0.5
    re_axis = view.x + (columns - view.width / 2) * view.step
    im_axis = view.y - (rows - view.height / 2) * view.step
    shape = (rows.size, columns.size)
    return (np.broadcast_to(re_axis, shape).ravel(), np.broadcast_to(im_axis[:, None], shape).ravel())


def _iterate(c_re: np.ndarray, c_im: np.ndarray, limit: int, smooth: bool) -> tuple[np.ndarray, np.ndarray | None]:
    """Escape counts (int32, INSIDE where there is none) of the points c, and with `smooth` their
    continuous counts (float32, INSIDE where there is none).

    All points are iterated together as NumPy arrays; a point leaves the arrays as soon as it
    escapes (or, with `smooth`, as soon as it has passed |z| = 256), so each step only costs as
    much as the number of points still in play. Points that return to within CYCLE_TOLERANCE of
    an earlier point of their orbit (checked every CYCLE_CHECK_EVERY steps against the point at
    the last power-of-two step, Brent's method) are on an attracting cycle: they never escape and leave the arrays as INSIDE.
    """
    counts = np.full(c_re.size, INSIDE, dtype=np.int32)
    nu = np.full(c_re.size, INSIDE, dtype=np.float32) if smooth else None
    todo = np.flatnonzero(~known_inside(c_re, c_im))
    c_re, c_im = c_re[todo], c_im[todo]
    zr = np.zeros(todo.size)
    zi = np.zeros(todo.size)
    zr2 = np.zeros(todo.size)
    zi2 = np.zeros(todo.size)
    saved_r = saved_i = None  # the orbit's point at the last power-of-two step (from step 32 on)
    next_save = CYCLE_CHECK_FROM - 16
    past_two = np.zeros(todo.size, dtype=bool) if smooth else None  # smooth mode: |z| > 2 seen (count recorded)
    bailout = SMOOTH_RADIUS_SQUARED if smooth else ESCAPE_RADIUS_SQUARED
    top = max(limit - 1, 0)
    for n in range(1, limit + 1):
        if todo.size == 0:
            break
        zi = (zr + zr) * zi + c_im
        zr = zr2 - zi2 + c_re
        zr2 = zr * zr
        zi2 = zi * zi
        r2 = zr2 + zi2
        if smooth:
            first = (r2 > ESCAPE_RADIUS_SQUARED) & ~past_two
            if first.any():
                counts[todo[first]] = n
                past_two |= first
        escaped = r2 > bailout
        any_escaped = escaped.any()
        leaving, any_leaving = escaped, any_escaped
        if n >= CYCLE_CHECK_FROM and n % CYCLE_CHECK_EVERY == 0:
            leaving = escaped | ((np.abs(zr - saved_r) + np.abs(zi - saved_i)) < CYCLE_TOLERANCE)
            any_leaving = leaving.any()
        if n == next_save:  # Brent: remember the point at every power-of-two step
            saved_r, saved_i = zr.copy(), zi.copy()
            next_save *= 2
        if any_leaving:
            if any_escaped:
                index = todo[escaped]
                if smooth:
                    nu[index] = np.clip(n - np.log2(0.5 * np.log(r2[escaped])), 0.0, top)
                else:
                    counts[index] = n
            stay = ~leaving  # cycling points stay INSIDE, which is what they were initialised to
            todo, c_re, c_im = todo[stay], c_re[stay], c_im[stay]
            zr, zi, zr2, zi2 = zr[stay], zi[stay], zr2[stay], zi2[stay]
            if saved_r is not None:
                saved_r, saved_i = saved_r[stay], saved_i[stay]
            if smooth:
                past_two = past_two[stay]
    if smooth and past_two.any():
        # past |z| = 2 but not past 256 when the limit came: use the value reached
        r2 = zr2[past_two] + zi2[past_two]
        nu[todo[past_two]] = np.clip(limit - np.log2(0.5 * np.log(r2)), 0.0, top)
    return counts, nu


def escape_times(view: View, row_start: int = 0, row_stop: int | None = None) -> np.ndarray:
    """Escape counts of the pixels in rows [row_start, row_stop) of `view`, sampled at pixel
    centres, as an int32 array of shape (rows, width); INSIDE for points that did not escape."""
    row_stop = view.height if row_stop is None else row_stop
    c_re, c_im = _axes(view, row_start, row_stop)
    counts, _ = _iterate(c_re, c_im, view.iterations, False)
    return counts.reshape(row_stop - row_start, view.width)


def smooth_escape_times(view: View, row_start: int = 0, row_stop: int | None = None) -> np.ndarray:
    """Continuous escape counts n - log2(ln|z_n|) (float32, shape (rows, width), INSIDE inside).

    Each step squares |z|, so ln|z_{n+1}| is about 2 ln|z_n| and one more step subtracts exactly 1
    from log2(ln|z|): the value does not depend on the bailout radius and has no jumps between
    neighbouring counts. It is within a few steps of the integer count.
    """
    row_stop = view.height if row_stop is None else row_stop
    c_re, c_im = _axes(view, row_start, row_stop)
    _, nu = _iterate(c_re, c_im, view.iterations, True)
    return nu.reshape(row_stop - row_start, view.width)


def row_bands(height: int, parts: int) -> list[tuple[int, int]]:
    """Split rows 0..height-1 into at most `parts` consecutive, non-empty (start, stop) bands
    whose sizes differ by at most one."""
    parts = max(1, min(parts, height))
    edges = [height * k // parts for k in range(parts + 1)]
    return [(start, stop) for start, stop in pairwise(edges) if stop > start]


def _band(view: View, start: int, stop: int, smooth: bool = False) -> np.ndarray:
    # Runs in a worker: it receives only the view and its rows, never pixel data.
    return (smooth_escape_times if smooth else escape_times)(view, start, stop)


def coarse_view(view: View, factor: int = 4) -> View:
    """The same picture at 1/factor of the width and height, for a quick first look."""
    return view.sized(max(1, view.width // factor), max(1, view.height // factor))


class Job:
    """A picture being computed in the background: a coarse first look and then bands of rows.

    `poll()` returns the pieces that have finished since the last call as
    ("coarse", array) and ("band", (start, stop), array); `done` tells when all of them have.
    cancel() drops the pieces that have not started."""

    def __init__(self, view: View, smooth: bool, coarse: Future | None, bands: list[tuple[int, int]],
                 futures: list[Future]) -> None:
        self.view = view
        self.smooth = smooth
        self.started = None
        self._coarse = coarse
        self._bands = bands
        self._futures = futures
        self._reported = 0
        self._coarse_reported = coarse is None
        self.cancelled = False

    @property
    def done(self) -> bool:
        return all(f.done() for f in self._futures) and (self._coarse is None or self._coarse.done())

    def poll(self) -> list[tuple]:
        pieces: list[tuple] = []
        if not self._coarse_reported and self._coarse is not None and self._coarse.done():
            self._coarse_reported = True
            if not self._coarse.cancelled() and self._coarse.exception() is None:
                pieces.append(("coarse", self._coarse.result()))
        for index, future in enumerate(self._futures):
            if self._reported & (1 << index) or not future.done():
                continue
            self._reported |= 1 << index
            if not future.cancelled():
                pieces.append(("band", self._bands[index], future.result()))
        return pieces

    def cancel(self) -> None:
        self.cancelled = True
        for future in self._futures:
            future.cancel()
        if self._coarse is not None:
            self._coarse.cancel()

    def result(self) -> np.ndarray:
        """Waits for the whole picture and returns it."""
        return np.vstack([f.result() for f in self._futures])


class Renderer:
    """Computes escape counts, in this process or with a pool of worker processes that is
    created on first use and kept until close(). In one process, background jobs run in a thread
    (NumPy releases the interpreter lock for most of its work), so a window stays responsive."""

    BANDS_PER_WORKER = 4  # rows through the set are slow, so smaller bands balance the load

    def __init__(self, parallel: bool = True, workers: int | None = None) -> None:
        self.parallel = parallel
        self.workers = max(1, workers or os.cpu_count() or 1)
        self._pool: Executor | None = None
        self._lock = threading.Lock()

    def _executor(self) -> Executor:
        with self._lock:
            if self._pool is None:
                if self.parallel and self.workers > 1:
                    self._pool = ProcessPoolExecutor(max_workers=self.workers)
                else:
                    self._pool = ThreadPoolExecutor(max_workers=1)
            return self._pool

    def render(self, view: View, smooth: bool = False) -> np.ndarray:
        """The escape counts (or smooth counts) of the whole view, waiting for them."""
        if not self.parallel or self.workers == 1:
            return (smooth_escape_times if smooth else escape_times)(view)
        return self.submit(view, smooth, coarse=False).result()

    def submit(self, view: View, smooth: bool = False, coarse: bool = True) -> Job:
        """Start computing the view in the background. With `coarse` a quarter-size picture is
        computed first so that something can be shown at once."""
        pool = self._executor()
        first = pool.submit(_band, coarse_view(view), 0, coarse_view(view).height, smooth) if coarse else None
        parts = self.workers * self.BANDS_PER_WORKER if self.parallel else 8
        bands = row_bands(view.height, parts)
        futures = [pool.submit(_band, view, start, stop, smooth) for start, stop in bands]
        return Job(view, smooth, first, bands, futures)

    def close(self) -> None:
        with self._lock:
            pool, self._pool = self._pool, None
        if pool is not None:
            pool.shutdown(cancel_futures=True)

    def __enter__(self) -> Renderer:
        return self

    def __exit__(self, *exc: object) -> None:
        self.close()
