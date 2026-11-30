"""World model and exact collision tests for a point robot among circular obstacles.

The world is the closed rectangle [xmin, xmax] x [ymin, ymax].  Obstacles are closed
discs, so a point exactly on an obstacle's rim counts as a collision: every test in
this module errs on the safe side by the width of one floating-point rounding.
"""

from __future__ import annotations

import math
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field

import numpy as np

Point = Sequence[float] | np.ndarray


@dataclass(frozen=True)
class Circle:
    """A circular obstacle with centre (x, y) and radius r > 0."""

    x: float
    y: float
    r: float

    def __post_init__(self) -> None:
        for name in ("x", "y", "r"):
            if not math.isfinite(getattr(self, name)):
                raise ValueError(f"obstacle {name} must be a finite number")
        if self.r <= 0:
            raise ValueError(f"obstacle radius must be positive, got {self.r}")


def segment_circle_distance(p: Point, q: Point, centre: Point) -> float:
    """Euclidean distance from `centre` to the closed segment pq.

    Parametrise the segment as s(t) = p + t (q - p) for t in [0, 1].  The point of the
    infinite line nearest to c is at t* = (c - p).(q - p) / |q - p|^2; clamping t* to
    [0, 1] gives the nearest point of the *segment*.  Without the clamp the test would
    reject segments whose extension, not the segment itself, passes through a disc.
    """
    p = np.asarray(p, dtype=float)
    d = np.asarray(q, dtype=float) - p
    c = np.asarray(centre, dtype=float)
    length_sq = float(d @ d)
    t = 0.0 if length_sq == 0.0 else min(1.0, max(0.0, float((c - p) @ d) / length_sq))
    nearest = p + t * d
    return math.hypot(*(c - nearest))


def segment_hits_circle(p: Point, q: Point, circle: Circle) -> bool:
    """True if the closed segment pq touches or crosses the closed disc `circle`."""
    return segment_circle_distance(p, q, (circle.x, circle.y)) <= circle.r


@dataclass(frozen=True)
class World:
    """A rectangular workspace containing circular obstacles."""

    xmin: float
    ymin: float
    xmax: float
    ymax: float
    obstacles: tuple[Circle, ...] = ()
    # Obstacle data as arrays, for vectorised tests: centres (n, 2) and radii (n,).
    centres: np.ndarray = field(init=False, repr=False, compare=False)
    radii: np.ndarray = field(init=False, repr=False, compare=False)

    def __post_init__(self) -> None:
        if not (self.xmax > self.xmin and self.ymax > self.ymin):
            raise ValueError("the world needs xmax > xmin and ymax > ymin")
        obstacles = tuple(self.obstacles)
        object.__setattr__(self, "obstacles", obstacles)
        object.__setattr__(
            self, "centres", np.array([(c.x, c.y) for c in obstacles], dtype=float).reshape(-1, 2)
        )
        object.__setattr__(self, "radii", np.array([c.r for c in obstacles], dtype=float))

    @classmethod
    def from_size(cls, width: float, height: float, obstacles: Iterable[Circle] = ()) -> World:
        """The world [0, width] x [0, height]."""
        return cls(0.0, 0.0, float(width), float(height), tuple(obstacles))

    @property
    def lower(self) -> np.ndarray:
        return np.array([self.xmin, self.ymin])

    @property
    def upper(self) -> np.ndarray:
        return np.array([self.xmax, self.ymax])

    def in_bounds(self, p: Point) -> bool:
        x, y = float(p[0]), float(p[1])
        return self.xmin <= x <= self.xmax and self.ymin <= y <= self.ymax

    def clearance(self, p: Point) -> float:
        """Signed distance from p to the nearest obstacle surface (negative inside one)."""
        if not self.obstacles:
            return math.inf
        offsets = self.centres - np.asarray(p, dtype=float)
        return float(np.min(np.hypot(offsets[:, 0], offsets[:, 1]) - self.radii))

    def point_free(self, p: Point) -> bool:
        """True if p lies inside the world and strictly outside every obstacle."""
        return self.in_bounds(p) and self.clearance(p) > 0.0

    def segment_free(self, p: Point, q: Point) -> bool:
        """True if the whole segment pq lies in the world and misses every obstacle.

        The rectangle is convex, so checking both end points covers the bounds.  The
        obstacle test is the clamped projection of `segment_circle_distance`,
        vectorised over all discs.
        """
        if not (self.in_bounds(p) and self.in_bounds(q)):
            return False
        if not self.obstacles:
            return True
        p = np.asarray(p, dtype=float)
        d = np.asarray(q, dtype=float) - p
        length_sq = float(d @ d)
        rel = self.centres - p  # centre positions relative to p, shape (n, 2)
        if length_sq == 0.0:
            t = np.zeros(len(self.radii))
        else:
            t = np.clip(rel @ d / length_sq, 0.0, 1.0)
        gap = rel - t[:, None] * d  # from the nearest segment point to each centre
        return bool(np.all(np.hypot(gap[:, 0], gap[:, 1]) > self.radii))

    def path_free(self, path: np.ndarray) -> bool:
        """True if every segment of a polyline (k, 2) is collision-free."""
        path = np.asarray(path, dtype=float)
        if len(path) == 1:
            return self.point_free(path[0])
        return all(self.segment_free(a, b) for a, b in zip(path[:-1], path[1:], strict=True))


def parse_circles(text: str) -> tuple[Circle, ...]:
    """Parse obstacles written as 'x, y, r' separated by ';' or new lines.

    An empty string or 'none' means no obstacles.  Raises ValueError on bad input.
    """
    if text.strip().lower() in ("", "none"):
        return ()
    circles = []
    for chunk in text.replace("\n", ";").split(";"):
        if not chunk.strip():
            continue
        parts = chunk.split(",")
        try:
            if len(parts) != 3:
                raise ValueError
            circles.append(Circle(*(float(v) for v in parts)))
        except ValueError:
            raise ValueError(f"bad obstacle {chunk.strip()!r}: expected 'x, y, r' with r > 0") from None
    return tuple(circles)


def path_length(path: np.ndarray) -> float:
    """Total Euclidean length of a polyline given as a (k, 2) array."""
    path = np.asarray(path, dtype=float)
    if len(path) < 2:
        return 0.0
    steps = np.diff(path, axis=0)
    return float(np.sum(np.hypot(steps[:, 0], steps[:, 1])))
