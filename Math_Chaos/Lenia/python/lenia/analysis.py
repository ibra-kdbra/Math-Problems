"""Measurements of a world: mass, centre of mass on the torus, spread, motion.

On a torus the ordinary mean position is meaningless (a pattern that straddles the edge would
average to the middle of the world), so the centre of mass is a circular mean: each row index y
becomes the angle 2 pi y / H, the weighted unit vectors are summed, and the angle of the sum is
mapped back to a row. The same is done for columns.
"""
from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

import numpy as np


def mass(state: np.ndarray) -> float:
    """Total of all cell values."""
    return float(np.sum(state))


def circular_mean(weights: np.ndarray, period: int) -> float:
    """Weighted circular mean of positions 0..period-1, in [0, period)."""
    angles = 2.0 * np.pi * np.arange(period) / period
    z = np.sum(weights * np.exp(1j * angles))
    if abs(z) < 1e-12:
        return period / 2.0
    return float(np.angle(z) % (2.0 * np.pi) * period / (2.0 * np.pi))


def centroid(state: np.ndarray) -> tuple[float, float]:
    """Centre of mass (row, column) on the torus."""
    return circular_mean(state.sum(axis=1), state.shape[0]), circular_mean(state.sum(axis=0), state.shape[1])


def wrap_delta(delta: np.ndarray | float, period: float) -> np.ndarray | float:
    """Shortest signed difference on a circle of the given period."""
    return (np.asarray(delta) + period / 2.0) % period - period / 2.0


def centred(state: np.ndarray) -> np.ndarray:
    """The world rolled so its centre of mass sits in the middle cell."""
    cy, cx = centroid(state)
    H, W = state.shape
    return np.roll(state, (H // 2 - int(round(cy)), W // 2 - int(round(cx))), axis=(0, 1))


def gyration_radius(state: np.ndarray) -> float:
    """Root-mean-square distance of the mass from its centre (a size measure, in cells)."""
    total = state.sum()
    if total <= 0:
        return 0.0
    c = centred(state)
    cy, cx = centroid(c)
    y = np.arange(c.shape[0]) - cy
    x = np.arange(c.shape[1]) - cx
    r2 = y[:, None] ** 2 + x[None, :] ** 2
    return float(np.sqrt(np.sum(c * r2) / total))


def crop(state: np.ndarray, threshold: float = 1e-3, margin: int = 1) -> np.ndarray:
    """The smallest box (plus a margin) around the cells above threshold, after centring."""
    c = centred(state)
    rows = np.flatnonzero(c.max(axis=1) > threshold)
    cols = np.flatnonzero(c.max(axis=0) > threshold)
    if rows.size == 0:
        return np.zeros((1, 1))
    r0, r1 = max(rows[0] - margin, 0), min(rows[-1] + margin + 1, c.shape[0])
    c0, c1 = max(cols[0] - margin, 0), min(cols[-1] + margin + 1, c.shape[1])
    return c[r0:r1, c0:c1].copy()


def angular_moments(state: np.ndarray, centre: tuple[float, float], orders=range(2, 7)) -> dict[int, complex]:
    """sum A r e^{i m theta} / sum A about ``centre`` for each order m: the strength (modulus) and orientation
    (argument / m) of the pattern's m-fold symmetric part. Turning the pattern by alpha multiplies the
    order-m moment by e^{i m alpha}; moving the pattern does not change it."""
    H, W = state.shape
    y = wrap_delta(np.arange(H) - centre[0], H)[:, None]
    x = wrap_delta(np.arange(W) - centre[1], W)[None, :]
    z = x - 1j * y  # rows grow downwards, so -y points up: counter-clockwise angles as seen on screen
    r = np.abs(z)
    unit = np.divide(z, r, out=np.zeros_like(z), where=r > 0)
    total = max(float(state.sum()), 1e-12)
    return {m: complex(np.sum(state * r * unit ** m) / total) for m in orders}


def angular_moment(state: np.ndarray, m: int) -> complex:
    """The order-m angular moment about the centre of mass (see angular_moments)."""
    return angular_moments(state, centroid(state), (m,))[m]


def spectrum_change(a: np.ndarray, b: np.ndarray) -> float:
    """Relative difference of the power spectra |F(a)|^2 and |F(b)|^2. Moving a pattern on the torus
    changes only the phases of its Fourier transform, so this compares shapes regardless of position."""
    pa = np.abs(np.fft.rfft2(a)) ** 2
    pb = np.abs(np.fft.rfft2(b)) ** 2
    return float(np.linalg.norm(pa - pb) / max(np.linalg.norm(pa), 1e-12))


def components(state: np.ndarray, threshold: float = 0.01) -> list[np.ndarray]:
    """Separate patterns: the 8-connected groups of cells above threshold, joined across the edges.

    Returns one array per group, the size of the world, holding that group's cells and zeros elsewhere,
    largest mass first.
    """
    H, W = state.shape
    alive = state > threshold
    label = np.full(state.shape, -1, dtype=np.int64)
    groups: list[np.ndarray] = []
    for start in zip(*np.nonzero(alive)):
        if label[start] >= 0:
            continue
        index = len(groups)
        label[start] = index
        stack = [start]
        members = []
        while stack:
            y, x = stack.pop()
            members.append((y, x))
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    ny, nx = (y + dy) % H, (x + dx) % W
                    if alive[ny, nx] and label[ny, nx] < 0:
                        label[ny, nx] = index
                        stack.append((ny, nx))
        groups.append(np.array(members))
    pieces = []
    for index in range(len(groups)):
        piece = np.where(label == index, state, 0.0)
        pieces.append(piece)
    pieces.sort(key=lambda p: -p.sum())
    return pieces


AREA_THRESHOLD = 0.1       # a cell counts as occupied above this value
MOTION_THRESHOLD = 1e-3    # below this speed (cells per unit time) a creature has no heading

#: name -> (label, unit, definition) of every statistic in a Sample, in display order.
STATISTICS: dict[str, tuple[str, str, str]] = {
    "step": ("step", "", "number of steps taken"),
    "time": ("time", "", "steps times dt"),
    "mass": ("mass", "", "sum of A"),
    "growth": ("mass change rate", "1/time", "change of mass per unit time since the previous sample"),
    "peak": ("peak value", "", "largest cell value"),
    "area": ("area", "cells", f"number of cells with A > {AREA_THRESHOLD}"),
    "density": ("mass density", "", "mass divided by area"),
    "growth_area": ("growth area", "cells", "number of cells whose growth G(U) is positive (last step)"),
    "growth_density": ("growth density", "", "mean positive growth G(U) over the growth area (last step)"),
    "row": ("centre row", "cells", "centre of mass, circular mean over rows"),
    "col": ("centre column", "cells", "centre of mass, circular mean over columns"),
    "speed": ("speed", "cells/time", "distance moved by the centre of mass per unit time"),
    "heading": ("heading", "deg", "direction of motion, 0 towards +column, 90 towards -row"),
    "angular_speed": ("turning rate", "deg/time", "change of heading per unit time"),
    "rotation": ("rotation rate", "deg/time", "turning of the strongest 2..6-fold part of the shape per unit time"),
    "gyration": ("radius of gyration", "cells", "root-mean-square distance of the mass from its centre"),
    "asymmetry": ("mass asymmetry", "", "(mass left of the heading axis - mass right of it) / mass"),
    "skewness": ("skewness", "", "third standardised moment of the mass along the heading"),
    "kurtosis": ("kurtosis", "", "fourth moment of the distance from the centre divided by gyration^4"),
}


@dataclass
class Sample:
    """Statistics of one moment (see STATISTICS for the definitions)."""

    step: int
    time: float
    mass: float
    growth: float
    row: float
    col: float
    speed: float
    heading: float
    gyration: float
    peak: float = 0.0
    area: int = 0
    density: float = 0.0
    growth_area: int = 0
    growth_density: float = 0.0
    angular_speed: float = 0.0
    rotation: float = 0.0
    asymmetry: float = 0.0
    skewness: float = 0.0
    kurtosis: float = 0.0


def shape_moments(state: np.ndarray, centre: tuple[float, float], heading_deg: float | None):
    """(gyration, asymmetry, skewness, kurtosis) of the mass distribution about its centre; the last three
    relative to the heading axis (0 when heading is None)."""
    total = float(state.sum())
    if total <= 0:
        return 0.0, 0.0, 0.0, 0.0
    H, W = state.shape
    dy = wrap_delta(np.arange(H) - centre[0], H)[:, None]
    dx = wrap_delta(np.arange(W) - centre[1], W)[None, :]
    r2 = dy * dy + dx * dx
    gyration = float(np.sqrt(np.sum(state * r2) / total))
    kurtosis = float(np.sum(state * r2 * r2) / total / gyration ** 4) if gyration > 0 else 0.0
    if heading_deg is None:
        return gyration, 0.0, 0.0, kurtosis
    h = np.radians(heading_deg)
    x, y = dx, -dy  # screen coordinates with y up
    along = x * np.cos(h) + y * np.sin(h)
    across = -x * np.sin(h) + y * np.cos(h)
    asymmetry = float((np.sum(state[across > 0]) - np.sum(state[across < 0])) / total)
    spread = float(np.sqrt(np.sum(state * along ** 2) / total))
    skewness = float(np.sum(state * along ** 3) / total / spread ** 3) if spread > 1e-9 else 0.0
    return gyration, asymmetry, skewness, kurtosis


class Tracker:
    """Collects a Sample after every call to record(), measuring motion between calls."""

    def __init__(self) -> None:
        self.samples: list[Sample] = []
        self._moments: dict[int, complex] | None = None

    def record(self, automaton) -> Sample:
        state = automaton.state
        m = mass(state)
        centre = centroid(state)
        row, col = centre
        growth = speed = heading = angular_speed = rotation = 0.0
        moving = None
        moments = angular_moments(state, centre) if m > 0 else None
        if self.samples:
            prev = self.samples[-1]
            elapsed = automaton.time - prev.time
            if elapsed > 0:
                growth = (m - prev.mass) / elapsed
                dy = float(wrap_delta(row - prev.row, state.shape[0]))
                dx = float(wrap_delta(col - prev.col, state.shape[1]))
                speed = float(np.hypot(dx, dy)) / elapsed
                heading = float(np.degrees(np.arctan2(-dy, dx)) % 360.0)
                if speed > MOTION_THRESHOLD:
                    moving = heading
                    if prev.speed > MOTION_THRESHOLD:
                        angular_speed = float(wrap_delta(heading - prev.heading, 360.0)) / elapsed
                if moments is not None and self._moments is not None:
                    order = max(self._moments, key=lambda k: abs(self._moments[k]))
                    if abs(self._moments[order]) > 1e-9:
                        turn = np.angle(moments[order] * np.conj(self._moments[order])) / order
                        rotation = float(np.degrees(turn)) / elapsed
        self._moments = moments
        gyration, asymmetry, skewness, kurtosis = shape_moments(state, centre, moving)
        area = int(np.count_nonzero(state > AREA_THRESHOLD))
        rate = automaton.last_growth if automaton.last_growth is not None else automaton.growth()
        positive = rate > 0
        sample = Sample(
            automaton.steps, automaton.time, m, growth, row, col, speed, heading, gyration,
            peak=float(state.max()), area=area, density=m / area if area else 0.0,
            growth_area=int(np.count_nonzero(positive)),
            growth_density=float(rate[positive].mean()) if positive.any() else 0.0,
            angular_speed=angular_speed, rotation=rotation, asymmetry=asymmetry, skewness=skewness,
            kurtosis=kurtosis)
        self.samples.append(sample)
        return sample

    def column(self, name: str) -> np.ndarray:
        return np.array([getattr(s, name) for s in self.samples])

    def to_csv(self, path) -> None:
        """Write every sample as one CSV row; the header holds the statistic names."""
        names = list(STATISTICS)
        lines = [",".join(names)]
        for s in self.samples:
            lines.append(",".join(repr(float(getattr(s, n))) for n in names))
        Path(path).write_text("\n".join(lines) + "\n", encoding="utf-8")
