"""Multi-objective benchmark problems with known Pareto fronts: SCH, ZDT1-4 and ZDT6, DTLZ1-4.

The WFG1-9 problems are in :mod:`wfg` and the user-defined objectives in :mod:`Objective`; the
registry :data:`Objective.PROBLEMS` lists them all.

Every ``evaluate`` is vectorised: it maps an array of shape ``(n, n_var)`` to
objective values of shape ``(n, n_obj)`` (all minimised).  ``reference_front``
samples the true Pareto front for the GD/IGD metrics.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from itertools import combinations
from math import comb

import numpy as np

from pareto import nondominated_mask

__all__ = [
    "Problem",
    "dtlz1",
    "dtlz2",
    "dtlz3",
    "dtlz4",
    "schaffer",
    "simplex_lattice",
    "sphere_front",
    "zdt1",
    "zdt2",
    "zdt3",
    "zdt4",
    "zdt6",
]


@dataclass(frozen=True)
class Problem:
    """A minimisation problem on a box: ``evaluate(X) -> F`` for ``X`` of shape ``(n, n_var)``."""

    name: str
    n_var: int
    n_obj: int
    lower: np.ndarray
    upper: np.ndarray
    evaluate: Callable[[np.ndarray], np.ndarray]
    reference_front: Callable[[int], np.ndarray] | None = None
    objective_names: tuple[str, ...] | None = None
    description: str = ""
    hv_ref: np.ndarray | None = None

    def labels(self) -> tuple[str, ...]:
        """Names of the objectives (``f1``, ``f2``, ... unless the problem names them)."""
        return self.objective_names or tuple(f"f{i + 1}" for i in range(self.n_obj))

    def hv_reference(self, margin: float = 1.1) -> np.ndarray | None:
        """Reference point for the hypervolume: ``hv_ref`` if the problem sets one, else the point
        ``margin`` times as far from the ideal point of the true front as its nadir point (``None``
        when the front is unknown)."""
        if self.hv_ref is not None:
            return self.hv_ref
        if self.reference_front is None:
            return None
        front = self.reference_front(2000)
        low = front.min(axis=0)
        return low + margin * (front.max(axis=0) - low) + 1e-9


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


def _zdt(name: str, n_var: int, shape: Callable[[np.ndarray], np.ndarray], front_f1: Callable[[int], np.ndarray],
         f1_of_x: Callable[[np.ndarray], np.ndarray] = lambda x: x, g_of_rest: Callable[[np.ndarray], np.ndarray] | None = None,
         lower: np.ndarray | None = None, upper: np.ndarray | None = None) -> Problem:
    """ZDT family (Zitzler, Deb and Thiele 2000):

        f1 = f1(x1),  g = g(x2..xn),  f2 = g * h(f1 / g)

    The Pareto set is x2 = ... = xn at the minimiser of g (g = 1), so the front is f2 = h(f1).
    """
    if n_var < 2:
        raise ValueError("ZDT problems need at least 2 variables")
    if g_of_rest is None:
        def g_of_rest(rest):
            return 1.0 + 9.0 * rest.sum(axis=1) / (n_var - 1)

    def evaluate(x):
        x = np.atleast_2d(np.asarray(x, dtype=float))
        f1 = f1_of_x(x[:, 0])
        g = g_of_rest(x[:, 1:])
        return np.column_stack([f1, g * shape(f1 / g)])

    def front(n_points):
        f1 = front_f1(n_points)
        f = np.column_stack([f1, shape(f1)])
        return f[nondominated_mask(f)]

    lo = np.zeros(n_var) if lower is None else lower
    hi = np.ones(n_var) if upper is None else upper
    return Problem(name, n_var, 2, lo, hi, evaluate, front)


def _unit(n):
    return np.linspace(0.0, 1.0, n)


def zdt1(n_var: int = 30) -> Problem:
    """ZDT1, convex front f2 = 1 - sqrt(f1)."""
    return _zdt("ZDT1", n_var, lambda r: 1.0 - np.sqrt(r), _unit)


def zdt2(n_var: int = 30) -> Problem:
    """ZDT2, concave front f2 = 1 - f1^2."""
    return _zdt("ZDT2", n_var, lambda r: 1.0 - r**2, _unit)


_ZDT3_SEGMENTS = ((0.0, 0.0830015349), (0.182228780, 0.2577623634), (0.4093136748, 0.4538821041),
                  (0.6183967944, 0.6525117038), (0.8233317983, 0.8518328654))


def zdt3(n_var: int = 30) -> Problem:
    """ZDT3, disconnected front: f2 = 1 - sqrt(f1) - f1 sin(10 pi f1) on five segments of f1."""
    def front_f1(n):
        per = max(2, n // len(_ZDT3_SEGMENTS))
        return np.concatenate([np.linspace(a, b, per) for a, b in _ZDT3_SEGMENTS])

    return _zdt("ZDT3", n_var, lambda r: 1.0 - np.sqrt(r) - r * np.sin(10.0 * np.pi * r), front_f1)


def zdt4(n_var: int = 10) -> Problem:
    """ZDT4, convex front with 21^9 local fronts: x1 in [0, 1], the other variables in [-5, 5],
    g = 1 + 10 (n - 1) + sum (x_i^2 - 10 cos(4 pi x_i))."""
    def g(rest):
        return 1.0 + 10.0 * (n_var - 1) + np.sum(rest**2 - 10.0 * np.cos(4.0 * np.pi * rest), axis=1)

    lower = np.concatenate([[0.0], np.full(n_var - 1, -5.0)])
    upper = np.concatenate([[1.0], np.full(n_var - 1, 5.0)])
    return _zdt("ZDT4", n_var, lambda r: 1.0 - np.sqrt(r), _unit, g_of_rest=g, lower=lower, upper=upper)


def zdt6(n_var: int = 10) -> Problem:
    """ZDT6, concave front with a biased density: f1 = 1 - exp(-4 x1) sin^6(6 pi x1),
    g = 1 + 9 (sum x_i / (n - 1))^0.25, front f2 = 1 - f1^2 for f1 in [0.2807753191, 1]."""
    def g(rest):
        return 1.0 + 9.0 * (rest.sum(axis=1) / (n_var - 1)) ** 0.25

    return _zdt("ZDT6", n_var, lambda r: 1.0 - r**2,
                lambda n: np.linspace(0.2807753191, 1.0, n),
                f1_of_x=lambda x: 1.0 - np.exp(-4.0 * x) * np.sin(6.0 * np.pi * x) ** 6, g_of_rest=g)


def simplex_lattice(n_obj: int, divisions: int) -> np.ndarray:
    """Das-Dennis points: all weight vectors with entries i / divisions summing to 1."""
    points = []
    for bars in combinations(range(divisions + n_obj - 1), n_obj - 1):
        edges = (-1, *bars, divisions + n_obj - 1)
        points.append([edges[i + 1] - edges[i] - 1 for i in range(n_obj)])
    return np.array(points, dtype=float) / divisions


_simplex_lattice = simplex_lattice


def _lattice_for(n_obj: int, n_points: int) -> np.ndarray:
    divisions = 1
    while comb(divisions + 1 + n_obj - 1, n_obj - 1) <= n_points:
        divisions += 1
    return simplex_lattice(n_obj, divisions)


def sphere_front(n_obj: int, n_points: int) -> np.ndarray:
    """About ``n_points`` points of the part of the unit sphere with all coordinates >= 0 (the fronts
    of DTLZ2-4), spread evenly by projecting a simplex lattice."""
    w = _lattice_for(n_obj, n_points)
    return w / np.linalg.norm(w, axis=1, keepdims=True)


def _dtlz_position(x: np.ndarray, n_obj: int, alpha: float = 1.0) -> tuple[np.ndarray, np.ndarray]:
    return x[:, : n_obj - 1] ** alpha, x[:, n_obj - 1:]


def _dtlz_sphere(g: np.ndarray, pos: np.ndarray, n_obj: int) -> np.ndarray:
    """f_j = (1 + g) prod cos(x_i pi/2) [sin(x pi/2)] (the DTLZ2 shape)."""
    angles = pos * (np.pi / 2)
    f = np.repeat((1.0 + g)[:, None], n_obj, axis=1)
    for j in range(n_obj):  # objective j uses the first M-1-j angles
        f[:, j] *= np.prod(np.cos(angles[:, : n_obj - 1 - j]), axis=1)
        if j > 0:
            f[:, j] *= np.sin(angles[:, n_obj - 1 - j])
    return f


def _check_dtlz(n_obj: int) -> None:
    if n_obj < 2:
        raise ValueError("DTLZ problems need at least 2 objectives")


def _rastrigin_g(distance: np.ndarray) -> np.ndarray:
    k = distance.shape[1]
    return 100.0 * (k + np.sum((distance - 0.5) ** 2 - np.cos(20.0 * np.pi * (distance - 0.5)), axis=1))


def dtlz1(n_obj: int = 3, k: int = 5) -> Problem:
    """DTLZ1 (Deb, Thiele, Laumanns and Zitzler 2002): linear front sum f_j = 1/2 with 11^k - 1 local fronts.

        g = 100 (k + sum_{i >= M} ((x_i - 1/2)^2 - cos(20 pi (x_i - 1/2))))
        f_j = 1/2 (1 + g) x_1 ... x_{M-j} (1 - x_{M-j+1}),   f_M = 1/2 (1 + g) (1 - x_1)
    """
    _check_dtlz(n_obj)
    n_var = n_obj + k - 1

    def evaluate(x):
        x = np.atleast_2d(np.asarray(x, dtype=float))
        pos, dist = _dtlz_position(x, n_obj)
        g = _rastrigin_g(dist)
        f = np.repeat(0.5 * (1.0 + g)[:, None], n_obj, axis=1)
        for j in range(n_obj):
            f[:, j] *= np.prod(pos[:, : n_obj - 1 - j], axis=1)
            if j > 0:
                f[:, j] *= 1.0 - pos[:, n_obj - 1 - j]
        return f

    return Problem(f"DTLZ1-{n_obj}", n_var, n_obj, np.zeros(n_var), np.ones(n_var), evaluate,
                   lambda n: 0.5 * _lattice_for(n_obj, n))


def dtlz2(n_obj: int = 3, k: int = 10) -> Problem:
    """DTLZ2 (Deb, Thiele, Laumanns and Zitzler 2002) with ``n_obj`` objectives
    and ``n_obj + k - 1`` variables in [0, 1]:

        g   = sum_{i >= n_obj} (x_i - 1/2)^2
        f_1 = (1 + g) cos(x_1 pi/2) ... cos(x_{M-1} pi/2)
        f_j = (1 + g) cos(x_1 pi/2) ... cos(x_{M-j} pi/2) sin(x_{M-j+1} pi/2)
        f_M = (1 + g) sin(x_1 pi/2)

    The front is the part of the unit sphere with all f_j >= 0 (g = 0).
    """
    _check_dtlz(n_obj)
    n_var = n_obj + k - 1

    def evaluate(x):
        x = np.atleast_2d(np.asarray(x, dtype=float))
        pos, dist = _dtlz_position(x, n_obj)
        return _dtlz_sphere(np.sum((dist - 0.5) ** 2, axis=1), pos, n_obj)

    return Problem(f"DTLZ2-{n_obj}", n_var, n_obj, np.zeros(n_var), np.ones(n_var), evaluate,
                   lambda n: sphere_front(n_obj, n))


def dtlz3(n_obj: int = 3, k: int = 10) -> Problem:
    """DTLZ3: the sphere front of DTLZ2 with the multimodal g of DTLZ1 (3^k - 1 local fronts)."""
    _check_dtlz(n_obj)
    n_var = n_obj + k - 1

    def evaluate(x):
        x = np.atleast_2d(np.asarray(x, dtype=float))
        pos, dist = _dtlz_position(x, n_obj)
        return _dtlz_sphere(_rastrigin_g(dist), pos, n_obj)

    return Problem(f"DTLZ3-{n_obj}", n_var, n_obj, np.zeros(n_var), np.ones(n_var), evaluate,
                   lambda n: sphere_front(n_obj, n))


def dtlz4(n_obj: int = 3, k: int = 10, alpha: float = 100.0) -> Problem:
    """DTLZ4: DTLZ2 with the position variables raised to ``alpha`` (default 100), which biases the
    solutions towards the f_M-f_{M-1} plane and tests the spread of the search."""
    _check_dtlz(n_obj)
    n_var = n_obj + k - 1

    def evaluate(x):
        x = np.atleast_2d(np.asarray(x, dtype=float))
        pos, dist = _dtlz_position(x, n_obj, alpha)
        return _dtlz_sphere(np.sum((dist - 0.5) ** 2, axis=1), pos, n_obj)

    return Problem(f"DTLZ4-{n_obj}", n_var, n_obj, np.zeros(n_var), np.ones(n_var), evaluate,
                   lambda n: sphere_front(n_obj, n))
