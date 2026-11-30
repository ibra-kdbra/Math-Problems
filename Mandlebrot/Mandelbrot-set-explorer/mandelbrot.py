# Interactive Mandelbrot set explorer
# Originally by Ross Hill: https://github.com/rosslh/Mandelbrot-set-explorer
# Licensed under the GNU General Public License v3.0; see LICENSE.
# Modified in this repository (2026): GUI-free maths and palette module, NumPy
# renderer with a persistent worker pool, explicit inside marker.

"""Escape-time maths, rendering and colour palettes of the explorer (no GUI code)."""

import math
import os
import random
from concurrent.futures import ProcessPoolExecutor

import numpy as np

INSIDE = -1  # escape time of a point that has not escaped after all iterations
BAILOUT = 4.0  # escape test |z|^2 > 4, i.e. |z| > 2


class Mandelbrot:
    def __init__(
        self,
        canvasW,
        canvasH,
        x=-0.75,
        y=0,
        m=1.5,
        iterations=None,
        w=None,
        h=None,
        zoomFactor=0.1,
        multi=True,
    ):
        # m is the half-height (or half-width, whichever is shorter) of the view
        if w is None or h is None:
            w, h = round(canvasW * 0.9), round(canvasH * 0.9)
        self.w, self.h = w, h
        self.iterations = 200 if iterations is None else iterations
        self.xCenter, self.yCenter = x, y
        if canvasW > canvasH:
            self.xDelta = m / (canvasH / canvasW)
            self.yDelta = m
        else:
            self.yDelta = m / (canvasW / canvasH)
            self.xDelta = m
        self.delta = m
        self.multi = multi
        self.xmin = x - self.xDelta
        self.xmax = x + self.xDelta
        self.ymin = y - self.yDelta
        self.ymax = y + self.yDelta
        self.zoomFactor = zoomFactor
        self.yScaleFactor = self.h / canvasH
        self.xScaleFactor = self.w / canvasW
        self.pixels = None
        self.workers = os.cpu_count() or 1
        self._pool = None

    def shiftView(self, event):
        self.xCenter = translate(
            event.x * self.xScaleFactor, 0, self.w, self.xmin, self.xmax
        )
        self.yCenter = translate(
            event.y * self.yScaleFactor, self.h, 0, self.ymin, self.ymax
        )
        self.xmax = self.xCenter + self.xDelta
        self.ymax = self.yCenter + self.yDelta
        self.xmin = self.xCenter - self.xDelta
        self.ymin = self.yCenter - self.yDelta

    def zoomOut(self, event):
        self.xCenter = translate(
            event.x * self.xScaleFactor, 0, self.w, self.xmin, self.xmax
        )
        self.yCenter = translate(
            event.y * self.yScaleFactor, self.h, 0, self.ymin, self.ymax
        )
        self.xDelta /= self.zoomFactor
        self.yDelta /= self.zoomFactor
        self.delta /= self.zoomFactor
        self.xmax = self.xCenter + self.xDelta
        self.ymax = self.yCenter + self.yDelta
        self.xmin = self.xCenter - self.xDelta
        self.ymin = self.yCenter - self.yDelta

    def zoomIn(self, event):
        self.xCenter = translate(
            event.x * self.xScaleFactor, 0, self.w, self.xmin, self.xmax
        )
        self.yCenter = translate(
            event.y * self.yScaleFactor, self.h, 0, self.ymin, self.ymax
        )
        self.xDelta *= self.zoomFactor
        self.yDelta *= self.zoomFactor
        self.delta *= self.zoomFactor
        self.xmax = self.xCenter + self.xDelta
        self.ymax = self.yCenter + self.yDelta
        self.xmin = self.xCenter - self.xDelta
        self.ymin = self.yCenter - self.yDelta

    def view(self):
        return (self.xmin, self.xmax, self.ymin, self.ymax, self.w, self.h, self.iterations)

    def getPixels(self):
        """Fill self.pixels with an (h, w) array of escape times (row 0 is the top)."""
        if self.multi:
            # several bands per worker, because rows inside the set are slow
            bands = row_bands(self.h, 4 * self.workers)
            parts = self._workers().map(_render_band, [self.view() + (band,) for band in bands])
            self.pixels = np.vstack(list(parts))
        else:
            print("Using 1 core...")
            self.pixels = escape_times(*self.view())
        return self.pixels

    def getEscapeTime(self, x, y):
        """Escape time of pixel (x, y), computed one point at a time (reference for tests)."""
        re = translate(x, 0, self.w, self.xmin, self.xmax)
        im = translate(y, 0, self.h, self.ymax, self.ymin)
        return escape_time(re, im, self.iterations)

    def _workers(self):
        # one pool for the life of the explorer; workers receive only numbers
        if self._pool is None:
            self._pool = ProcessPoolExecutor(max_workers=self.workers)
        return self._pool

    def close(self):
        if self._pool is not None:
            self._pool.shutdown(cancel_futures=True)
            self._pool = None


def escape_time(re, im, iterations):
    """
    Smallest n in 1..iterations with |z_n| > 2, where z_0 = 0 and
    z_{n+1} = z_n^2 + c for c = re + i*im; INSIDE if there is none.
    """
    x = y = 0.0
    for n in range(1, iterations + 1):
        x, y = x * x - y * y + re, 2 * x * y + im
        if x * x + y * y > BAILOUT:
            return n
    return INSIDE


def escape_times(xmin, xmax, ymin, ymax, w, h, iterations, rows=None):
    """
    escape_time() for every pixel of a w x h view, as an int32 array of shape
    (rows, w).  Pixel (x, y) is c = translate(x, 0, w, xmin, xmax) +
    i * translate(y, 0, h, ymax, ymin), so row 0 is the top of the image.  The
    arithmetic is the same as escape_time(), so the results are identical.
    """
    first, last = (0, h) if rows is None else rows
    re = xmin + (np.arange(w) / w) * (xmax - xmin)
    im = ymax + (np.arange(first, last) / h) * (ymin - ymax)
    cx = np.tile(re, last - first)
    cy = np.repeat(im, w)
    out = np.full(cx.size, INSIDE, dtype=np.int32)
    index = np.arange(cx.size)
    x = np.zeros_like(cx)
    y = np.zeros_like(cx)
    for n in range(1, iterations + 1):
        x, y = x * x - y * y + cx, 2 * x * y + cy
        escaped = x * x + y * y > BAILOUT
        if escaped.any():
            out[index[escaped]] = n
            still = ~escaped
            x, y, cx, cy, index = x[still], y[still], cx[still], cy[still], index[still]
            if index.size == 0:
                break
    return out.reshape(last - first, w)


def _render_band(args):
    *view, band = args
    return escape_times(*view, rows=band)


def row_bands(height, parts):
    """Split rows 0..height-1 into at most `parts` contiguous (start, stop) bands."""
    parts = max(1, min(parts, height))
    return [(i * height // parts, (i + 1) * height // parts) for i in range(parts)]


def translate(value, leftMin, leftMax, rightMin, rightMax):
    leftSpan = leftMax - leftMin
    rightSpan = rightMax - rightMin
    valueScaled = float(value - leftMin) / float(leftSpan)
    return rightMin + (valueScaled * rightSpan)


def clamp(x):
    return max(0, min(x, 255))


def random_palette(rng=random):
    """
    257 RGB colours.  Entry 0 (black) is the inside of the set; entries 1..256
    are three sinusoids with random periods (128-256 steps) and phases, one
    per channel.  No escape colour is pure black.
    """
    palette = [(0, 0, 0)]
    redb = 2 * math.pi / (rng.randint(0, 128) + 128)
    redc = 256 * rng.random()
    greenb = 2 * math.pi / (rng.randint(0, 128) + 128)
    greenc = 256 * rng.random()
    blueb = 2 * math.pi / (rng.randint(0, 128) + 128)
    bluec = 256 * rng.random()
    for i in range(256):
        r = clamp(int(256 * (0.5 * math.sin(redb * i + redc) + 0.5)))
        g = clamp(int(256 * (0.5 * math.sin(greenb * i + greenc) + 0.5)))
        b = clamp(int(256 * (0.5 * math.sin(blueb * i + bluec) + 0.5)))
        palette.append((r, g, b) if (r, g, b) != (0, 0, 0) else (1, 1, 1))
    return palette


def palette_indices(times):
    """INSIDE -> 0; escape time n >= 1 -> 1 + (n - 1) % 256, cycling through 1..256."""
    times = np.asarray(times)
    return np.where(times == INSIDE, 0, 1 + (times - 1) % 256)


def colorize(times, palette):
    """RGB image (uint8 array of shape times.shape + (3,)) for an array of escape times."""
    return np.asarray(palette, dtype=np.uint8)[palette_indices(times)]
