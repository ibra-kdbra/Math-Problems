"""Multi-objective benchmark problems with known Pareto fronts.

Every ``evaluate`` is vectorised: it maps an array of shape ``(n, n_var)`` to
objective values of shape ``(n, n_obj)`` (all minimised).  ``reference_front``
samples the true Pareto front for the GD/IGD metrics.
"""

from __future__ import annotations

from dataclasses import dataclass
from itertools import combinations
from math import comb
from typing import Callable

import numpy as np

__all__ = ["Problem", "schaffer", "zdt1", "zdt2", "dtlz2", "PROBLEMS"]


@dataclass(frozen=True)
class Problem:
    name: str
    n_var: int
    n_obj: int
    lower: np.ndarray
    upper: np.ndarray
    evaluate: Callable[[np.ndarray], np.ndarray]
    reference_front: Callable[[int], np.ndarray]


def schaffer() -> Problem:
    """Schaffer's problem SCH: f1 = x^2, f2 = (x - 2)^2 on x in [-10, 10].

    Pareto set x in [0, 2]; front f2 = (sqrt(f1) - 2)^2 for f1 in [0, 4].
    """
    def evaluate(x):
        x = np.atleast_2d(x)[:, 0]
        return np.column_stack([x**2, (x - 2.0) ** 2])

    def front(n_points):
        x = np.linspace(0.0, 2.0, n_points)
        return np.column_stack([x**2, (x - 2.0) ** 2])

    return Problem("SCH", 1, 2, np.array([-10.0]), np.array([10.0]), evaluate, front)


def _zdt(name: str, n_var: int, shape: Callable[[np.ndarray], np.ndarray]) -> Problem:
    """ZDT family (Zitzler, Deb and Thiele 2000) on [0, 1]^n_var:

        f1 = x1,  g = 1 + 9 * sum(x2..xn) / (n - 1),  f2 = g * h(f1 / g)

    The Pareto set is x2 = ... = xn = 0 (g = 1), so the front is f2 = h(f1).
    """
    if n_var < 2:
        raise ValueError("ZDT problems need at least 2 variables")

    def evaluate(x):
        x = np.atleast_2d(np.asarray(x, dtype=float))
        f1 = x[:, 0]
        g = 1.0 + 9.0 * x[:, 1:].sum(axis=1) / (n_var - 1)
        return np.column_stack([f1, g * shape(f1 / g)])

    def front(n_points):
        f1 = np.linspace(0.0, 1.0, n_points)
        return np.column_stack([f1, shape(f1)])

    return Problem(name, n_var, 2, np.zeros(n_var), np.ones(n_var), evaluate, front)


def zdt1(n_var: int = 30) -> Problem:
    """ZDT1, convex front f2 = 1 - sqrt(f1)."""
    return _zdt("ZDT1", n_var, lambda r: 1.0 - np.sqrt(r))


def zdt2(n_var: int = 30) -> Problem:
    """ZDT2, concave front f2 = 1 - f1^2."""
    return _zdt("ZDT2", n_var, lambda r: 1.0 - r**2)


def _simplex_lattice(n_obj: int, divisions: int) -> np.ndarray:
    """Das-Dennis points: all weight vectors with entries i / divisions summing to 1."""
    points = []
    for bars in combinations(range(divisions + n_obj - 1), n_obj - 1):
        edges = (-1, *bars, divisions + n_obj - 1)
        points.append([edges[i + 1] - edges[i] - 1 for i in range(n_obj)])
    return np.array(points, dtype=float) / divisions


def dtlz2(n_obj: int = 3, k: int = 10) -> Problem:
    """DTLZ2 (Deb, Thiele, Laumanns and Zitzler 2002) with ``n_obj`` objectives
    and ``n_obj + k - 1`` variables in [0, 1]:

        g   = sum_{i >= n_obj} (x_i - 1/2)^2
        f_1 = (1 + g) cos(x_1 pi/2) ... cos(x_{M-1} pi/2)
        f_j = (1 + g) cos(x_1 pi/2) ... cos(x_{M-j} pi/2) sin(x_{M-j+1} pi/2)
        f_M = (1 + g) sin(x_1 pi/2)

    The front is the part of the unit sphere with all f_j >= 0 (g = 0).
    """
    if n_obj < 2:
        raise ValueError("DTLZ2 needs at least 2 objectives")
    n_var = n_obj + k - 1

    def evaluate(x):
        x = np.atleast_2d(np.asarray(x, dtype=float))
        g = np.sum((x[:, n_obj - 1:] - 0.5) ** 2, axis=1)
        angles = x[:, : n_obj - 1] * (np.pi / 2)
        f = np.repeat((1.0 + g)[:, None], n_obj, axis=1)
        for j in range(n_obj):  # objective j uses the first M-1-j angles
            f[:, j] *= np.prod(np.cos(angles[:, : n_obj - 1 - j]), axis=1)
            if j > 0:
                f[:, j] *= np.sin(angles[:, n_obj - 1 - j])
        return f

    def front(n_points):
        divisions = 1
        while comb(divisions + 1 + n_obj - 1, n_obj - 1) <= n_points:
            divisions += 1
        w = _simplex_lattice(n_obj, divisions)
        return w / np.linalg.norm(w, axis=1, keepdims=True)

    return Problem(f"DTLZ2-{n_obj}", n_var, n_obj, np.zeros(n_var), np.ones(n_var), evaluate, front)


PROBLEMS = {"sch": schaffer, "zdt1": zdt1, "zdt2": zdt2, "dtlz2": dtlz2}
