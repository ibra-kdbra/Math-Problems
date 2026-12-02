"""The WFG test suite WFG1-WFG9 (Huband, Hingston, Barone and While, IEEE TEVC 10(5), 2006).

An instance has ``M`` objectives and ``n = k + l`` variables with ``z_i`` in ``[0, 2 i]``: the first
``k`` variables are position-related, the other ``l`` distance-related (``k`` must be a multiple of
``M - 1``, and ``l`` even for WFG2 and WFG3).  The suite builds the objectives from the normalised
variables ``y = z / (2 i)`` in three steps:

1. a sequence of *transformations* ``t^1, ..., t^p`` (bias, shift, deception, multimodality,
   reductions, non-separability) maps ``y`` to ``M`` values ``t_1, ..., t_M`` in ``[0, 1]``;
2. ``x_i = max(t_M, A_i) (t_i - 1/2) + 1/2`` for ``i < M`` and ``x_M = t_M``, where ``A_i = 1`` except
   ``A_2 = ... = A_{M-1} = 0`` in WFG3 (a degenerate front);
3. ``f_m = D x_M + S_m h_m(x_1, ..., x_{M-1})`` with ``D = 1``, ``S_m = 2 m`` and a *shape function*
   ``h_m`` (linear, convex, concave, mixed or disconnected).

The Pareto-optimal solutions have ``t_M = 0``, i.e. every distance-related variable equals
``z_i = 0.35 * 2 i`` (``y_i = 0.35``).  Their fronts: WFG4-9 are the positive part of the ellipsoid
``sum (f_m / (2 m))^2 = 1``; WFG1 is convex with a mixed last objective, WFG2 convex and disconnected,
WFG3 a linear segment.
"""

from __future__ import annotations

from collections.abc import Callable

import numpy as np

from pareto import nondominated_mask
from problems import Problem, sphere_front

__all__ = [
    "WFG_NUMBERS",
    "b_flat",
    "b_param",
    "b_poly",
    "pareto_optimal_variables",
    "r_nonsep",
    "r_sum",
    "s_decept",
    "s_linear",
    "s_multi",
    "shape_concave",
    "shape_convex",
    "shape_disc",
    "shape_linear",
    "shape_mixed",
    "wfg",
]

WFG_NUMBERS = tuple(range(1, 10))
MAX_VARIABLES = 10_000


def _correct(x: np.ndarray) -> np.ndarray:
    """Clip rounding errors back to [0, 1]."""
    return np.clip(x, 0.0, 1.0)


# -- transformation functions (columns of ``y`` are the variables) ------------------------------------------

def b_poly(y, alpha):
    """Polynomial bias: ``y^alpha``."""
    return _correct(np.asarray(y, dtype=float) ** alpha)


def b_flat(y, a, b, c):
    """Flat-region bias: the value ``a`` on ``[b, c]``, linear ramps to 0 and 1 outside."""
    y = np.asarray(y, dtype=float)
    low = np.minimum(0.0, np.floor(y - b)) * a * (b - y) / b
    high = np.minimum(0.0, np.floor(c - y)) * (1.0 - a) * (y - c) / (1.0 - c)
    return _correct(a + low - high)


def b_param(y, u, a, b, c):
    """Parameter-dependent bias: ``y^(b + (c - b) v)`` with ``v = a - (1 - 2u) |floor(0.5 - u) + a|``."""
    y, u = np.asarray(y, dtype=float), np.asarray(u, dtype=float)
    v = a - (1.0 - 2.0 * u) * np.abs(np.floor(0.5 - u) + a)
    return _correct(y ** (b + (c - b) * v))


def s_linear(y, a):
    """Linear shift: ``|y - a| / |floor(a - y) + a|`` (the optimum moves to ``a``).

    A distance of less than 1e-12 from ``a`` counts as 0: WFG1 raises the value to the power 0.02, which
    would turn a rounding error of 1e-16 into an objective error of about 0.5.
    """
    y = np.asarray(y, dtype=float)
    value = np.abs(y - a) / np.abs(np.floor(a - y) + a)
    return _correct(np.where(np.abs(y - a) < 1e-12, 0.0, value))


def s_decept(y, a, b, c):
    """Deceptive shift: global optimum at ``a`` with deceptive local optima at 0 and 1 (width ``b``)."""
    y = np.asarray(y, dtype=float)
    t1 = np.floor(y - a + b) * (1.0 - c + (a - b) / b) / (a - b)
    t2 = np.floor(a + b - y) * (1.0 - c + (1.0 - a - b) / b) / (1.0 - a - b)
    return _correct(1.0 + (np.abs(y - a) - b) * (t1 + t2 + 1.0 / b))


def s_multi(y, a, b, c):
    """Multimodal shift: ``a`` minima, ``b`` controls their depth, global optimum at ``c``."""
    y = np.asarray(y, dtype=float)
    t = np.abs(y - c) / (2.0 * (np.floor(c - y) + c))
    return _correct((1.0 + np.cos((4.0 * a + 2.0) * np.pi * (0.5 - t)) + 4.0 * b * t**2) / (b + 2.0))


def r_sum(y, w):
    """Weighted sum of the columns of ``y``."""
    y = np.asarray(y, dtype=float)
    w = np.asarray(w, dtype=float)
    return _correct(y @ w / w.sum())


def r_nonsep(y, a):
    """Non-separable reduction of the columns of ``y`` in groups of ``a`` interacting variables."""
    y = np.asarray(y, dtype=float)
    n = y.shape[1]
    total = y.sum(axis=1)
    for k in range(a - 1):
        partner = np.roll(y, -(k + 1), axis=1)
        total = total + np.abs(y - partner).sum(axis=1)
    ceil_half = int(np.ceil(a / 2))
    return _correct(total / ((n / a) * ceil_half * (1.0 + 2.0 * a - 2.0 * ceil_half)))


# -- shape functions: ``x`` has M - 1 columns, the result M ---------------------------------------------------

def _prefix_products(values: np.ndarray, n_obj: int) -> list[np.ndarray]:
    """Product of the first ``M - m`` columns for ``m = 1..M`` (the empty product is 1)."""
    ones = np.ones(len(values))
    return [np.prod(values[:, : n_obj - m], axis=1) if n_obj - m > 0 else ones for m in range(1, n_obj + 1)]


def shape_linear(x):
    n_obj = x.shape[1] + 1
    prod = _prefix_products(x, n_obj)
    f = np.empty((len(x), n_obj))
    for m in range(1, n_obj + 1):
        f[:, m - 1] = prod[m - 1] * (1.0 - x[:, n_obj - m] if m > 1 else 1.0)
    return f


def shape_convex(x):
    n_obj = x.shape[1] + 1
    prod = _prefix_products(1.0 - np.cos(x * np.pi / 2.0), n_obj)
    f = np.empty((len(x), n_obj))
    for m in range(1, n_obj + 1):
        f[:, m - 1] = prod[m - 1] * (1.0 - np.sin(x[:, n_obj - m] * np.pi / 2.0) if m > 1 else 1.0)
    return f


def shape_concave(x):
    n_obj = x.shape[1] + 1
    prod = _prefix_products(np.sin(x * np.pi / 2.0), n_obj)
    f = np.empty((len(x), n_obj))
    for m in range(1, n_obj + 1):
        f[:, m - 1] = prod[m - 1] * (np.cos(x[:, n_obj - m] * np.pi / 2.0) if m > 1 else 1.0)
    return f


def shape_mixed(x1, alpha: float = 1.0, a: float = 5.0):
    """Mixed convex/concave last objective of WFG1."""
    two_a_pi = 2.0 * a * np.pi
    return _correct((1.0 - x1 - np.cos(two_a_pi * x1 + np.pi / 2.0) / two_a_pi) ** alpha)


def shape_disc(x1, alpha: float = 1.0, beta: float = 1.0, a: float = 5.0):
    """Disconnected last objective of WFG2."""
    return _correct(1.0 - x1**alpha * np.cos(a * x1**beta * np.pi) ** 2)


def _with_last(shape: Callable, last: Callable | None):
    """Shape function whose last objective is replaced by ``last(x_1)``."""
    def h(x):
        f = shape(x)
        if last is not None:
            f[:, -1] = last(x[:, 0])
        return f
    return h


# -- the nine problems ------------------------------------------------------------------------------------------

def _groups(y: np.ndarray, n_obj: int, k: int, reducer: Callable, tail: np.ndarray) -> np.ndarray:
    """Reduce the first ``k`` columns in ``M - 1`` equal groups with ``reducer(columns, index)``, and
    append the reduction ``tail`` of the rest."""
    size = k // (n_obj - 1)
    t = np.empty((len(y), n_obj))
    for i in range(n_obj - 1):
        t[:, i] = reducer(y[:, i * size:(i + 1) * size], i)
    t[:, -1] = tail
    return t


def _suffix_mean(y: np.ndarray) -> np.ndarray:
    """Column i: mean of the columns after i (the last column has none: 0)."""
    n = y.shape[1]
    suffix = np.cumsum(y[:, ::-1], axis=1)[:, ::-1] - y
    counts = np.maximum(n - 1 - np.arange(n), 1)
    return suffix / counts


def _prefix_mean(y: np.ndarray) -> np.ndarray:
    """Column i: mean of the columns before i (the first column has none: 0)."""
    prefix = np.cumsum(y, axis=1) - y
    counts = np.maximum(np.arange(y.shape[1]), 1)
    return prefix / counts


def wfg(number: int, n_obj: int = 3, k: int | None = None, l: int = 20) -> Problem:  # noqa: E741
    """WFG``number`` with ``n_obj`` objectives, ``k`` position-related and ``l`` distance-related variables
    (default ``k = 2 (n_obj - 1)``, ``l = 20``)."""
    if number not in WFG_NUMBERS:
        raise ValueError("number must be 1..9")
    if n_obj < 2:
        raise ValueError("WFG problems need at least 2 objectives")
    k = 2 * (n_obj - 1) if k is None else int(k)
    l = int(l)  # noqa: E741
    if k < 1 or k % (n_obj - 1) != 0:
        raise ValueError("k must be a positive multiple of n_obj - 1")
    if l < 1:
        raise ValueError("l must be positive")
    if number in (2, 3) and l % 2 != 0:
        raise ValueError("l must be even for WFG2 and WFG3")
    n = k + l
    if n > MAX_VARIABLES:
        raise ValueError(f"at most {MAX_VARIABLES} variables")
    m_range = np.arange(1, n_obj + 1)
    scale = 2.0 * m_range
    unit = np.ones(n)
    weights = 2.0 * np.arange(1, n + 1)
    degenerate = np.ones(n_obj - 1)
    if number == 3:
        degenerate[1:] = 0.0

    def reduce_sum(y, w_all=None):
        w = unit if w_all is None else w_all
        size = k // (n_obj - 1)
        return _groups(y, n_obj, k, lambda cols, i: r_sum(cols, w[i * size:(i + 1) * size]), r_sum(y[:, k:], w[k:]))

    def reduce_nonsep(y):
        size = k // (n_obj - 1)
        return _groups(y, n_obj, k, lambda cols, i: r_nonsep(cols, size), r_nonsep(y[:, k:], l))

    def transform(y: np.ndarray) -> np.ndarray:
        if number == 1:
            y = np.concatenate([y[:, :k], s_linear(y[:, k:], 0.35)], axis=1)
            y = np.concatenate([y[:, :k], b_flat(y[:, k:], 0.8, 0.75, 0.85)], axis=1)
            return reduce_sum(b_poly(y, 0.02), weights)
        if number in (2, 3):
            y = np.concatenate([y[:, :k], s_linear(y[:, k:], 0.35)], axis=1)
            pairs = [r_nonsep(y[:, k + 2 * j:k + 2 * j + 2], 2) for j in range(l // 2)]
            y = np.concatenate([y[:, :k], np.column_stack(pairs)], axis=1)
            size = k // (n_obj - 1)
            return _groups(y, n_obj, k, lambda cols, i: r_sum(cols, np.ones(size)), r_sum(y[:, k:], np.ones(l // 2)))
        if number == 4:
            return reduce_sum(s_multi(y, 30, 10, 0.35))
        if number == 5:
            return reduce_sum(s_decept(y, 0.35, 0.001, 0.05))
        if number == 6:
            return reduce_nonsep(np.concatenate([y[:, :k], s_linear(y[:, k:], 0.35)], axis=1))
        if number == 7:
            head = b_param(y[:, :k], _suffix_mean(y)[:, :k], 0.98 / 49.98, 0.02, 50)
            y = np.concatenate([head, s_linear(y[:, k:], 0.35)], axis=1)
            return reduce_sum(y)
        if number == 8:
            tail = b_param(y[:, k:], _prefix_mean(y)[:, k:], 0.98 / 49.98, 0.02, 50)
            y = np.concatenate([y[:, :k], s_linear(tail, 0.35)], axis=1)
            return reduce_sum(y)
        biased = np.concatenate([b_param(y[:, :-1], _suffix_mean(y)[:, :-1], 0.98 / 49.98, 0.02, 50), y[:, -1:]], axis=1)
        y = np.concatenate([s_decept(biased[:, :k], 0.35, 0.001, 0.05), s_multi(biased[:, k:], 30, 95, 0.35)], axis=1)
        return reduce_nonsep(y)

    if number == 1:
        h = _with_last(shape_convex, shape_mixed)
    elif number in (2, 3):
        h = shape_linear if number == 3 else _with_last(shape_convex, shape_disc)
    else:
        h = shape_concave

    def evaluate(X):
        X = np.atleast_2d(np.asarray(X, dtype=float))
        y = _correct(X / (2.0 * np.arange(1, n + 1)))
        t = transform(y)
        x = np.empty((len(X), n_obj))
        x[:, :-1] = np.maximum(t[:, -1:], degenerate) * (t[:, :-1] - 0.5) + 0.5
        x[:, -1] = t[:, -1]
        return x[:, -1:] + scale * h(x[:, :-1])

    def front(n_points: int) -> np.ndarray:
        if number >= 4:
            return sphere_front(n_obj, n_points) * scale
        rng = np.random.default_rng(0)
        if number == 3:
            x = np.full((n_points, n_obj - 1), 0.5)
            x[:, 0] = np.linspace(0.0, 1.0, n_points)
        elif n_obj == 2:
            x = np.linspace(0.0, 1.0, n_points)[:, None]
        else:
            x = rng.random((max(n_points * 5, 2000), n_obj - 1))
        f = scale * h(x)
        f = f[nondominated_mask(f)]
        return f

    return Problem(f"WFG{number}-{n_obj}", n, n_obj, np.zeros(n), 2.0 * np.arange(1, n + 1), evaluate, front,
                   description=f"WFG{number}, {k} position and {l} distance variables")


def _distance_value(u: np.ndarray) -> np.ndarray:
    """The normalised distance variable ``y`` with ``b_param(y, u, 0.98/49.98, 0.02, 50) = 0.35``
    (the WFG7-9 bias moves the optimum of a variable with the mean ``u`` of the others)."""
    a = 0.98 / 49.98
    v = a - (1.0 - 2.0 * u) * np.abs(np.floor(0.5 - u) + a)
    return 0.35 ** (1.0 / (0.02 + (50.0 - 0.02) * v))


def pareto_optimal_variables(number: int, n_obj: int, position, k: int | None = None, l: int = 20) -> np.ndarray:  # noqa: E741
    """Decision vectors ``z`` (shape ``(n, k + l)``) that lie on the Pareto set of WFG``number``.

    ``position`` holds the free position-related variables normalised to [0, 1], shape ``(n, k)``.
    The distance-related variables are 0.35 (in ``y`` units) except in WFG8 and WFG9, where the bias of
    the problem moves the optimum with the other variables (the mean of the variables before it in WFG8,
    of the later ones in WFG9).
    """
    k = 2 * (n_obj - 1) if k is None else int(k)
    position = np.atleast_2d(np.asarray(position, dtype=float))
    if position.shape[1] != k:
        raise ValueError(f"position needs {k} columns")
    n = k + l
    y = np.full((len(position), n), 0.35)
    y[:, :k] = position
    if number == 8:
        for i in range(k, n):
            y[:, i] = _distance_value(y[:, :i].mean(axis=1))
    elif number == 9:
        for i in range(n - 2, k - 1, -1):
            y[:, i] = _distance_value(y[:, i + 1:].mean(axis=1))
    return y * 2.0 * np.arange(1, n + 1)
