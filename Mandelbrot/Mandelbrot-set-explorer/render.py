"""Escape-time maths and rendering for the Mandelbrot set explorer (no GUI code).

A view is a centre x + iy, a radius (half the shorter side of the visible rectangle of the complex
plane), an image size in pixels and an iteration limit. `Renderer.render(view)` returns the escape
count of every pixel as a NumPy array, computed in one process or split into horizontal bands that
a pool of worker processes computes in parallel.
"""

from __future__ import annotations

import os
from concurrent.futures import Executor, ProcessPoolExecutor
from dataclasses import dataclass, replace
from itertools import pairwise

import numpy as np

# Escape counts start at 1, so 0 is free to mark points that did not escape within the limit.
INSIDE = 0
# |z| > 2 is tested as x^2 + y^2 > 4.
ESCAPE_RADIUS_SQUARED = 4.0
ZOOM_FACTOR = 10.0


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


def escape_times(view: View, row_start: int = 0, row_stop: int | None = None) -> np.ndarray:
    """Escape counts of the pixels in rows [row_start, row_stop) of `view`, sampled at pixel
    centres, as an int32 array of shape (rows, width).

    All points are iterated together as NumPy arrays; a point leaves the arrays as soon as it
    escapes, so each step only costs as much as the number of points still in play.
    """
    row_stop = view.height if row_stop is None else row_stop
    columns = np.arange(view.width, dtype=np.float64) + 0.5
    rows = np.arange(row_start, row_stop, dtype=np.float64) + 0.5
    re_axis = view.x + (columns - view.width / 2) * view.step
    im_axis = view.y - (rows - view.height / 2) * view.step
    c_re = np.broadcast_to(re_axis, (rows.size, columns.size)).ravel()
    c_im = np.broadcast_to(im_axis[:, None], (rows.size, columns.size)).ravel()

    counts = np.full(c_re.size, INSIDE, dtype=np.int32)
    todo = np.flatnonzero(~known_inside(c_re, c_im))
    c_re, c_im = c_re[todo], c_im[todo]
    zr = np.zeros(todo.size)
    zi = np.zeros(todo.size)
    zr2 = np.zeros(todo.size)
    zi2 = np.zeros(todo.size)
    for n in range(1, view.iterations + 1):
        if todo.size == 0:
            break
        zi = (zr + zr) * zi + c_im
        zr = zr2 - zi2 + c_re
        zr2 = zr * zr
        zi2 = zi * zi
        escaped = zr2 + zi2 > ESCAPE_RADIUS_SQUARED
        if escaped.any():
            counts[todo[escaped]] = n
            stay = ~escaped
            todo, c_re, c_im = todo[stay], c_re[stay], c_im[stay]
            zr, zi, zr2, zi2 = zr[stay], zi[stay], zr2[stay], zi2[stay]
    return counts.reshape(rows.size, columns.size)


def row_bands(height: int, parts: int) -> list[tuple[int, int]]:
    """Split rows 0..height-1 into at most `parts` consecutive, non-empty (start, stop) bands
    whose sizes differ by at most one."""
    parts = max(1, min(parts, height))
    edges = [height * k // parts for k in range(parts + 1)]
    return [(start, stop) for start, stop in pairwise(edges) if stop > start]


def _band(view: View, start: int, stop: int) -> np.ndarray:
    # Runs in a worker process: it receives only the view and its rows, never pixel data.
    return escape_times(view, start, stop)


class Renderer:
    """Computes escape counts, in this process or with a pool of worker processes that is
    created on first use and kept until close()."""

    BANDS_PER_WORKER = 4  # rows through the set are slow, so smaller bands balance the load

    def __init__(self, parallel: bool = True, workers: int | None = None) -> None:
        self.parallel = parallel
        self.workers = workers or os.cpu_count() or 1
        self._pool: Executor | None = None

    def render(self, view: View) -> np.ndarray:
        if not self.parallel or self.workers == 1:
            return escape_times(view)
        if self._pool is None:
            self._pool = ProcessPoolExecutor(max_workers=self.workers)
        bands = row_bands(view.height, self.workers * self.BANDS_PER_WORKER)
        parts = self._pool.map(_band, [view] * len(bands), [start for start, _ in bands], [stop for _, stop in bands])
        return np.vstack(list(parts))

    def close(self) -> None:
        if self._pool is not None:
            self._pool.shutdown(cancel_futures=True)
            self._pool = None

    def __enter__(self) -> Renderer:
        return self

    def __exit__(self, *exc: object) -> None:
        self.close()
