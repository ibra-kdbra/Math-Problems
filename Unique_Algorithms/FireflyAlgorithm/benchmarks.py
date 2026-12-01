"""Test functions for the Firefly Algorithm demo, the plots and the tests.

Every function accepts one point (a 1-D array, returns a ``float``) or a batch
(an array of shape ``(n, D)``, returns ``n`` values), so it can be used both as
``f(x)`` and with ``vectorized=True``.  :data:`FUNCTIONS` lists them with their
usual search box and known minimum.  ``test``, ``RastriginFunc`` and
``StyblinskiTangFunc`` take the dimension as a second argument, ``f(X, D)``,
which the optimiser also accepts.
"""

from __future__ import annotations

import math
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

import numpy as np
from numpy.typing import ArrayLike, NDArray

__all__ = [
    "FUNCTIONS", "FunctionSpec", "RastriginFunc", "StyblinskiTangFunc", "ackley", "describe", "griewank",
    "himmelblau", "quadratic", "rastrigin", "rosenbrock", "six_hump_camel", "sphere", "styblinski_tang",
    "test",
]


def _out(values: NDArray[np.float64]) -> Any:
    return float(values) if values.ndim == 0 else values


def _arr(x: ArrayLike) -> NDArray[np.float64]:
    return np.asarray(x, dtype=float)


def quadratic(x: ArrayLike) -> Any:
    """x1^2 - x1 x2 + x2^2 + 2 x1 + 4 x2 + 3; minimum -19/3 at (-8/3, -10/3).

    Uses the first two coordinates.
    """
    a = _arr(x)
    x1, x2 = a[..., 0], a[..., 1]
    return _out(x1**2 - x1 * x2 + x2**2 + 2 * x1 + 4 * x2 + 3)


def test(X: ArrayLike, D: int | None = None) -> Any:
    """:func:`quadratic` with the ``f(X, D)`` signature (``D`` is not needed)."""
    return quadratic(X)


test.__test__ = False  # type: ignore[attr-defined]  # a function, not a pytest test


def RastriginFunc(X: ArrayLike, D: int | None = None) -> Any:
    """:func:`rastrigin` of the first ``D`` coordinates (all of them when ``D`` is omitted)."""
    a = _arr(X)
    return rastrigin(a if D is None else a[..., :D])


def StyblinskiTangFunc(X: ArrayLike, D: int | None = None) -> Any:
    """:func:`styblinski_tang` of the first ``D`` coordinates (all of them when ``D`` is omitted)."""
    a = _arr(X)
    return styblinski_tang(a if D is None else a[..., :D])


def sphere(x: ArrayLike) -> Any:
    """sum x_i^2; minimum 0 at the origin."""
    a = _arr(x)
    return _out(np.sum(a * a, axis=-1))


def rastrigin(x: ArrayLike) -> Any:
    """10 D + sum (x_i^2 - 10 cos(2 pi x_i)); minimum 0 at the origin."""
    a = _arr(x)
    return _out(10 * a.shape[-1] + np.sum(a**2 - 10 * np.cos(2 * np.pi * a), axis=-1))


def rosenbrock(x: ArrayLike) -> Any:
    """sum_{i=1}^{D-1} [100 (x_{i+1} - x_i^2)^2 + (1 - x_i)^2]; minimum 0 at (1, ..., 1).

    Valid for any D >= 2.
    """
    a = _arr(x)
    head, tail = a[..., :-1], a[..., 1:]
    return _out(np.sum(100.0 * (tail - head**2) ** 2 + (1.0 - head) ** 2, axis=-1))


def six_hump_camel(x: ArrayLike) -> Any:
    """(4 - 2.1 x^2 + x^4 / 3) x^2 + x y + (-4 + 4 y^2) y^2.

    Two global minima f = -1.0316285 at (0.0898, -0.7126) and (-0.0898, 0.7126);
    usually searched on [-3, 3] x [-2, 2].  Uses the first two coordinates.
    """
    a = _arr(x)
    x1, x2 = a[..., 0], a[..., 1]
    return _out((4 - 2.1 * x1**2 + x1**4 / 3) * x1**2 + x1 * x2 + (-4 + 4 * x2**2) * x2**2)


def ackley(x: ArrayLike) -> Any:
    """-20 exp(-0.2 sqrt(mean x^2)) - exp(mean cos(2 pi x)) + 20 + e; minimum 0 at the origin."""
    a = _arr(x)
    rms = np.sqrt(np.mean(a * a, axis=-1))
    return _out(-20 * np.exp(-0.2 * rms) - np.exp(np.mean(np.cos(2 * np.pi * a), axis=-1)) + 20 + math.e)


def griewank(x: ArrayLike) -> Any:
    """1 + sum x_i^2 / 4000 - prod cos(x_i / sqrt(i)); minimum 0 at the origin."""
    a = _arr(x)
    i = np.arange(1, a.shape[-1] + 1)
    return _out(1 + np.sum(a * a, axis=-1) / 4000 - np.prod(np.cos(a / np.sqrt(i)), axis=-1))


def styblinski_tang(x: ArrayLike) -> Any:
    """(1/2) sum (x_i^4 - 16 x_i^2 + 5 x_i); minimum -39.16617 D at x_i = -2.903534."""
    a = _arr(x)
    return _out(0.5 * np.sum(a**4 - 16 * a**2 + 5 * a, axis=-1))


def himmelblau(x: ArrayLike) -> Any:
    """(x^2 + y - 11)^2 + (x + y^2 - 7)^2; four minima of value 0, e.g. at (3, 2).

    Uses the first two coordinates.
    """
    a = _arr(x)
    x1, x2 = a[..., 0], a[..., 1]
    return _out((x1**2 + x2 - 11) ** 2 + (x1 + x2**2 - 7) ** 2)


@dataclass(frozen=True)
class FunctionSpec:
    """A test function with its usual search box and known minimum value."""

    name: str
    function: Callable[[ArrayLike], Any]
    lower: float | tuple[float, ...]
    upper: float | tuple[float, ...]
    default_dim: int
    min_dim: int
    optimum: Callable[[int], float]
    description: str

    def batch(self, points: NDArray[np.float64]) -> NDArray[np.float64]:
        """Objective values of the rows of ``points`` (vectorised)."""
        return np.asarray(self.function(points), dtype=float)

    def bounds(self, dim: int) -> tuple[NDArray[np.float64], NDArray[np.float64]]:
        """Lower and upper bound arrays of length ``dim`` (scalars are repeated)."""
        return (np.broadcast_to(np.asarray(self.lower, dtype=float), (dim,)).copy(),
                np.broadcast_to(np.asarray(self.upper, dtype=float), (dim,)).copy())

    def minimum(self, dim: int) -> float:
        """Known global minimum value in ``dim`` variables."""
        return self.optimum(dim)


def _const(value: float) -> Callable[[int], float]:
    return lambda _dim: value


_ST_MIN = -39.16616570377142

FUNCTIONS: dict[str, FunctionSpec] = {s.name: s for s in (
    FunctionSpec("quadratic", quadratic, -5.0, 5.0, 2, 2, _const(-19 / 3),
                 "convex quadratic in two variables, minimum at (-8/3, -10/3)"),
    FunctionSpec("sphere", sphere, -5.0, 5.0, 10, 1, _const(0.0), "convex bowl, unimodal"),
    FunctionSpec("rastrigin", rastrigin, -5.12, 5.12, 2, 1, _const(0.0),
                 "regular grid of about 11^D local minima"),
    FunctionSpec("rosenbrock", rosenbrock, -5.0, 5.0, 2, 2, _const(0.0),
                 "narrow curved valley, minimum at (1, ..., 1)"),
    FunctionSpec("six_hump_camel", six_hump_camel, (-3.0, -2.0), (3.0, 2.0), 2, 2,
                 _const(-1.031628453489877), "six local minima, two global ones; box [-3, 3] x [-2, 2]"),
    FunctionSpec("ackley", ackley, -32.768, 32.768, 2, 1, _const(0.0),
                 "nearly flat outer region with a deep central funnel"),
    FunctionSpec("griewank", griewank, -600.0, 600.0, 2, 1, _const(0.0),
                 "many shallow local minima over a wide box"),
    FunctionSpec("styblinski_tang", styblinski_tang, -5.0, 5.0, 2, 1,
                 lambda d: _ST_MIN * d, "one global and 2^D - 1 local minima"),
    FunctionSpec("himmelblau", himmelblau, -5.0, 5.0, 2, 2, _const(0.0),
                 "four equal global minima"),
)}


def describe() -> str:
    """One line per test function: name, box, default dimension, minimum."""
    lines = []
    for spec in FUNCTIONS.values():
        lo, hi = spec.bounds(spec.default_dim)
        box = f"[{lo[0]:g}, {hi[0]:g}]" + ("^D" if spec.default_dim > 2 or len(set(lo)) == 1 else "")
        lines.append(f"{spec.name:16s} box {box:20s} default D={spec.default_dim:<3d}"
                     f" minimum {spec.minimum(spec.default_dim):10.6g}  {spec.description}")
    return "\n".join(lines)
