"""World model and exact collision tests for a point robot among round obstacles.

A 2-D `World` is the closed rectangle [xmin, xmax] x [ymin, ymax] with `Circle`
obstacles; a 3-D `World3D` is the closed box [xmin, xmax] x [ymin, ymax] x [zmin, zmax]
with `Sphere` obstacles.  Obstacles are closed balls, so a point exactly on an
obstacle's surface counts as a collision: every test in this module errs on the safe
side by the width of one floating-point rounding.  All tests are written for any
dimension and share one implementation (`_Workspace`).
"""

from __future__ import annotations

import itertools
import math
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field
from typing import Any

import numpy as np

Point = Sequence[float] | np.ndarray

# A world with more obstacles than this is refused: the tests are O(obstacles) per segment.
MAX_OBSTACLES = 100_000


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

    @property
    def centre(self) -> tuple[float, ...]:
        return (self.x, self.y)


@dataclass(frozen=True)
class Sphere:
    """A spherical obstacle with centre (x, y, z) and radius r > 0."""

    x: float
    y: float
    z: float
    r: float

    def __post_init__(self) -> None:
        for name in ("x", "y", "z", "r"):
            if not math.isfinite(getattr(self, name)):
                raise ValueError(f"obstacle {name} must be a finite number")
        if self.r <= 0:
            raise ValueError(f"obstacle radius must be positive, got {self.r}")

    @property
    def centre(self) -> tuple[float, ...]:
        return (self.x, self.y, self.z)


Obstacle = Circle | Sphere


def segment_circle_distance(p: Point, q: Point, centre: Point) -> float:
    """Euclidean distance from `centre` to the closed segment pq (points of any dimension).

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


def segment_hits_circle(p: Point, q: Point, circle: Circle | Sphere) -> bool:
    """True if the closed segment pq touches or crosses the closed disc or ball `circle`."""
    return segment_circle_distance(p, q, circle.centre) <= circle.r


segment_sphere_distance = segment_circle_distance
segment_hits_sphere = segment_hits_circle


class _Workspace:
    """Collision queries shared by the 2-D and 3-D worlds.

    Subclasses are frozen dataclasses that provide `lower`, `upper` (corner arrays),
    `obstacles`, and the arrays `centres` (n, dim) and `radii` (n,).
    """

    dim: int
    obstacles: tuple[Any, ...]
    centres: np.ndarray
    radii: np.ndarray

    @property
    def lower(self) -> np.ndarray:  # pragma: no cover - overridden
        raise NotImplementedError

    @property
    def upper(self) -> np.ndarray:  # pragma: no cover - overridden
        raise NotImplementedError

    def in_bounds(self, p: Point) -> bool:
        q = np.asarray(p, dtype=float)
        return bool(np.all(q >= self.lower) and np.all(q <= self.upper))

    def clearance(self, p: Point) -> float:
        """Signed distance from p to the nearest obstacle surface (negative inside one)."""
        if not self.obstacles:
            return math.inf
        offsets = self.centres - np.asarray(p, dtype=float)
        return float(np.min(np.sqrt(np.einsum("ij,ij->i", offsets, offsets)) - self.radii))

    def point_free(self, p: Point) -> bool:
        """True if p lies inside the world and strictly outside every obstacle."""
        return self.in_bounds(p) and self.clearance(p) > 0.0

    def segment_free(self, p: Point, q: Point) -> bool:
        """True if the whole segment pq lies in the world and misses every obstacle.

        The world is convex, so checking both end points covers the bounds.  The
        obstacle test is the clamped projection of `segment_circle_distance`,
        vectorised over all obstacles.
        """
        if not (self.in_bounds(p) and self.in_bounds(q)):
            return False
        if not self.obstacles:
            return True
        p = np.asarray(p, dtype=float)
        d = np.asarray(q, dtype=float) - p
        length_sq = float(d @ d)
        rel = self.centres - p  # centre positions relative to p, shape (n, dim)
        t = np.zeros(len(self.radii)) if length_sq == 0.0 else np.clip(rel @ d / length_sq, 0.0, 1.0)
        gap = rel - t[:, None] * d  # from the nearest segment point to each centre
        return bool(np.all(np.sqrt(np.einsum("ij,ij->i", gap, gap)) > self.radii))

    def path_free(self, path: np.ndarray) -> bool:
        """True if every segment of a polyline (k, dim) is collision-free."""
        path = np.asarray(path, dtype=float)
        if len(path) == 1:
            return self.point_free(path[0])
        return all(self.segment_free(a, b) for a, b in itertools.pairwise(path))

    def sample(self, rng: np.random.Generator) -> np.ndarray:
        """A uniformly distributed point of the world (obstacles are not excluded)."""
        return rng.uniform(self.lower, self.upper)


def _centre_arrays(obstacles: tuple[Any, ...], dim: int) -> tuple[np.ndarray, np.ndarray]:
    centres = np.array([o.centre for o in obstacles], dtype=float).reshape(-1, dim)
    radii = np.array([o.r for o in obstacles], dtype=float)
    return centres, radii


def _check_obstacles(obstacles: tuple[Any, ...], kind: type) -> None:
    if len(obstacles) > MAX_OBSTACLES:
        raise ValueError(f"too many obstacles ({len(obstacles)}); the limit is {MAX_OBSTACLES}")
    for obstacle in obstacles:
        if not isinstance(obstacle, kind):
            raise ValueError(f"a {kind.__name__} world holds {kind.__name__} obstacles, got {type(obstacle).__name__}")


@dataclass(frozen=True)
class World(_Workspace):
    """A rectangular workspace containing circular obstacles."""

    xmin: float
    ymin: float
    xmax: float
    ymax: float
    obstacles: tuple[Circle, ...] = ()
    # Obstacle data as arrays, for vectorised tests: centres (n, 2) and radii (n,).
    centres: np.ndarray = field(init=False, repr=False, compare=False)
    radii: np.ndarray = field(init=False, repr=False, compare=False)
    dim: int = field(default=2, init=False, repr=False, compare=False)

    def __post_init__(self) -> None:
        if not all(math.isfinite(v) for v in (self.xmin, self.ymin, self.xmax, self.ymax)):
            raise ValueError("the world bounds must be finite")
        if not (self.xmax > self.xmin and self.ymax > self.ymin):
            raise ValueError("the world needs xmax > xmin and ymax > ymin")
        obstacles = tuple(self.obstacles)
        _check_obstacles(obstacles, Circle)
        object.__setattr__(self, "obstacles", obstacles)
        centres, radii = _centre_arrays(obstacles, 2)
        object.__setattr__(self, "centres", centres)
        object.__setattr__(self, "radii", radii)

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

    def with_obstacles(self, obstacles: Iterable[Circle]) -> World:
        return World(self.xmin, self.ymin, self.xmax, self.ymax, tuple(obstacles))


@dataclass(frozen=True)
class World3D(_Workspace):
    """A box-shaped workspace containing spherical obstacles."""

    xmin: float
    ymin: float
    zmin: float
    xmax: float
    ymax: float
    zmax: float
    obstacles: tuple[Sphere, ...] = ()
    centres: np.ndarray = field(init=False, repr=False, compare=False)
    radii: np.ndarray = field(init=False, repr=False, compare=False)
    dim: int = field(default=3, init=False, repr=False, compare=False)

    def __post_init__(self) -> None:
        bounds = (self.xmin, self.ymin, self.zmin, self.xmax, self.ymax, self.zmax)
        if not all(math.isfinite(v) for v in bounds):
            raise ValueError("the world bounds must be finite")
        if not (self.xmax > self.xmin and self.ymax > self.ymin and self.zmax > self.zmin):
            raise ValueError("the world needs xmax > xmin, ymax > ymin and zmax > zmin")
        obstacles = tuple(self.obstacles)
        _check_obstacles(obstacles, Sphere)
        object.__setattr__(self, "obstacles", obstacles)
        centres, radii = _centre_arrays(obstacles, 3)
        object.__setattr__(self, "centres", centres)
        object.__setattr__(self, "radii", radii)

    @classmethod
    def from_size(cls, width: float, depth: float, height: float, obstacles: Iterable[Sphere] = ()) -> World3D:
        """The world [0, width] x [0, depth] x [0, height]."""
        return cls(0.0, 0.0, 0.0, float(width), float(depth), float(height), tuple(obstacles))

    @property
    def lower(self) -> np.ndarray:
        return np.array([self.xmin, self.ymin, self.zmin])

    @property
    def upper(self) -> np.ndarray:
        return np.array([self.xmax, self.ymax, self.zmax])

    def with_obstacles(self, obstacles: Iterable[Sphere]) -> World3D:
        return World3D(self.xmin, self.ymin, self.zmin, self.xmax, self.ymax, self.zmax, tuple(obstacles))


AnyWorld = World | World3D


def _parse_numbers(text: str, count: int, kind: type[Any], what: str) -> tuple[Any, ...]:
    if text.strip().lower() in ("", "none"):
        return ()
    items = []
    for chunk in text.replace("\n", ";").split(";"):
        if not chunk.strip():
            continue
        parts = chunk.split(",")
        try:
            if len(parts) != count:
                raise ValueError
            items.append(kind(*(float(v) for v in parts)))
        except ValueError:
            raise ValueError(f"bad obstacle {chunk.strip()!r}: expected {what} with r > 0") from None
        if len(items) > MAX_OBSTACLES:
            raise ValueError(f"too many obstacles; the limit is {MAX_OBSTACLES}")
    return tuple(items)


def parse_circles(text: str) -> tuple[Circle, ...]:
    """Parse obstacles written as 'x, y, r' separated by ';' or new lines.

    An empty string or 'none' means no obstacles.  Raises ValueError on bad input.
    """
    return _parse_numbers(text, 3, Circle, "'x, y, r'")


def parse_spheres(text: str) -> tuple[Sphere, ...]:
    """Parse obstacles written as 'x, y, z, r' separated by ';' or new lines."""
    return _parse_numbers(text, 4, Sphere, "'x, y, z, r'")


def parse_obstacles(text: str, dim: int = 2) -> tuple[Circle, ...] | tuple[Sphere, ...]:
    """Parse circles (`dim` = 2) or spheres (`dim` = 3)."""
    if dim == 2:
        return parse_circles(text)
    if dim == 3:
        return parse_spheres(text)
    raise ValueError("only 2-D and 3-D worlds are supported")


def format_point(p: Point) -> str:
    """'(x, y)' or '(x, y, z)' with compact numbers."""
    return "(" + ", ".join(f"{float(v):g}" for v in np.asarray(p, dtype=float).ravel()) + ")"


def path_length(path: np.ndarray) -> float:
    """Total Euclidean length of a polyline given as a (k, dim) array."""
    path = np.asarray(path, dtype=float)
    if len(path) < 2:
        return 0.0
    return float(np.sum(np.linalg.norm(np.diff(path, axis=0), axis=1)))
