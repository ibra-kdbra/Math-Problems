"""Measurements of a world: mass, centre of mass on the torus, spread, motion.

On a torus the ordinary mean position is meaningless (a pattern that straddles the edge would
average to the middle of the world), so the centre of mass is a circular mean: each row index y
becomes the angle 2 pi y / H, the weighted unit vectors are summed, and the angle of the sum is
mapped back to a row. The same is done for columns.
"""
from __future__ import annotations

from dataclasses import dataclass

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


def angular_moment(state: np.ndarray, m: int) -> complex:
    """sum A r e^{i m theta} / sum A about the centre of mass: the strength (modulus) and orientation
    (argument / m) of the pattern's m-fold symmetric part. Turning the pattern by alpha multiplies it
    by e^{i m alpha}; it is unchanged by moving the pattern."""
    H, W = state.shape
    cy, cx = centroid(state)
    y = wrap_delta(np.arange(H) - cy, H)[:, None]
    x = wrap_delta(np.arange(W) - cx, W)[None, :]
    z = x - 1j * y  # rows grow downwards, so -y points up: counter-clockwise angles as seen on screen
    r = np.abs(z)
    unit = np.divide(z, r, out=np.zeros_like(z), where=r > 0)
    return complex(np.sum(state * r * unit ** m) / max(state.sum(), 1e-12))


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


@dataclass
class Sample:
    """Statistics of one moment."""

    step: int
    time: float
    mass: float
    growth: float      # d(mass)/dt over the last step
    row: float         # centre of mass
    col: float
    speed: float       # cells per unit time over the last step
    heading: float     # direction of motion in degrees, 0 = towards +column, 90 = towards -row
    gyration: float


class Tracker:
    """Collects a Sample after every call to record(), measuring motion between calls."""

    def __init__(self) -> None:
        self.samples: list[Sample] = []

    def record(self, automaton) -> Sample:
        state = automaton.state
        m = mass(state)
        row, col = centroid(state)
        growth = speed = heading = 0.0
        if self.samples:
            prev = self.samples[-1]
            elapsed = automaton.time - prev.time
            if elapsed > 0:
                growth = (m - prev.mass) / elapsed
                dy = float(wrap_delta(row - prev.row, state.shape[0]))
                dx = float(wrap_delta(col - prev.col, state.shape[1]))
                speed = float(np.hypot(dx, dy)) / elapsed
                heading = float(np.degrees(np.arctan2(-dy, dx)) % 360.0)
        sample = Sample(automaton.steps, automaton.time, m, growth, row, col, speed, heading, gyration_radius(state))
        self.samples.append(sample)
        return sample

    def column(self, name: str) -> np.ndarray:
        return np.array([getattr(s, name) for s in self.samples])
