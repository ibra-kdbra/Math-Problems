"""The objective functions the bat search can be run on, and the registry of all benchmark problems.

``Objective.py`` is the place to define your own objectives.  A problem is a
:class:`problems.Problem`: a box, the number of objectives and a vectorised ``evaluate(X)`` that maps
``n`` points to an ``(n, n_obj)`` array (all objectives are minimised).  Add a factory to
:data:`PROBLEMS` and it appears in the command line (``Main.py --problem``).

Three problems are defined here.  They are small, smooth problems on ``[-b, b]^n`` whose objectives
are named, so that the best and average value of every objective can be plotted over time:

``Power2_X2``
    one objective ``X2 = sum x_i^2``; minimum 0 at the origin.
``Power2_X2_reverse``
    two objectives, ``X2`` and its mirror image ``X2_reverse = sum (b - x_i)^2`` (the sphere centred on
    the opposite corner); the Pareto set is the diagonal ``x = t (b, ..., b)`` and the front
    ``(n b^2 t^2, n b^2 (1 - t)^2)`` for ``t`` in [0, 1].
``Fitness``
    three objectives: ``X2``, ``X2_reverse`` and ``Fitness = sum x_i^2 (b - x_i)^2 / b^2``, which is 0
    wherever every variable sits at one end of its range.
"""

from __future__ import annotations

from collections.abc import Callable

import numpy as np

from problems import Problem, dtlz1, dtlz2, dtlz3, dtlz4, schaffer, zdt1, zdt2, zdt3, zdt4, zdt6
from wfg import wfg

__all__ = ["PROBLEMS", "fitness", "get_problem", "power2_x2", "power2_x2_reverse", "problem_names"]

DEFAULT_BOUND = 100.0


def _box(n_var: int, bound: float) -> tuple[np.ndarray, np.ndarray]:
    if n_var < 1:
        raise ValueError("n_var must be at least 1")
    if not bound > 0:
        raise ValueError("bound must be positive")
    return np.full(n_var, -bound), np.full(n_var, bound)


def _x2(x: np.ndarray) -> np.ndarray:
    return np.sum(x * x, axis=1)


def _x2_reverse(x: np.ndarray, bound: float) -> np.ndarray:
    return np.sum((bound - x) ** 2, axis=1)


def power2_x2(n_var: int = 10, bound: float = DEFAULT_BOUND) -> Problem:
    """``Power2_X2``: minimise ``sum x_i^2`` on ``[-bound, bound]^n_var``."""
    lower, upper = _box(n_var, bound)

    def evaluate(x):
        return _x2(np.atleast_2d(np.asarray(x, dtype=float)))[:, None]

    return Problem("Power2_X2", n_var, 1, lower, upper, evaluate, lambda n: np.zeros((1, 1)), ("X2",),
                   "sphere function", np.array([n_var * bound**2]))


def power2_x2_reverse(n_var: int = 10, bound: float = DEFAULT_BOUND) -> Problem:
    """``Power2_X2_reverse``: minimise ``X2`` and its mirror image ``X2_reverse`` together."""
    lower, upper = _box(n_var, bound)

    def evaluate(x):
        x = np.atleast_2d(np.asarray(x, dtype=float))
        return np.column_stack([_x2(x), _x2_reverse(x, bound)])

    def front(n_points):
        t = np.linspace(0.0, 1.0, n_points)
        return np.column_stack([n_var * bound**2 * t**2, n_var * bound**2 * (1.0 - t) ** 2])

    return Problem("Power2_X2_reverse", n_var, 2, lower, upper, evaluate, front, ("X2", "X2_reverse"),
                   "a sphere and its mirror image", np.full(2, 1.1 * n_var * bound**2))


def fitness(n_var: int = 10, bound: float = DEFAULT_BOUND) -> Problem:
    """``Fitness``: ``X2``, ``X2_reverse`` and ``sum x_i^2 (b - x_i)^2 / b^2`` (the true front is not
    known in closed form, so no reference front is offered)."""
    lower, upper = _box(n_var, bound)

    def evaluate(x):
        x = np.atleast_2d(np.asarray(x, dtype=float))
        return np.column_stack([_x2(x), _x2_reverse(x, bound), np.sum(x**2 * (bound - x) ** 2, axis=1) / bound**2])

    return Problem("Fitness", n_var, 3, lower, upper, evaluate, None, ("X2", "X2_reverse", "Fitness"),
                   "two spheres and a double-well term", np.array([1.1 * n_var * bound**2] * 2
                                                                 + [n_var * bound**2 / 16.0 * 1.1]))


#: Name (lower case) -> factory.  A factory is called with the keyword arguments ``n_var`` and/or
#: ``n_obj`` (and ``k``, ``l`` for WFG) that apply to it; see :func:`get_problem`.
PROBLEMS: dict[str, Callable[..., Problem]] = {
    "power2_x2": power2_x2,
    "power2_x2_reverse": power2_x2_reverse,
    "fitness": fitness,
    "sch": lambda **_: schaffer(),
    "zdt1": zdt1, "zdt2": zdt2, "zdt3": zdt3, "zdt4": zdt4, "zdt6": zdt6,
    "dtlz1": dtlz1, "dtlz2": dtlz2, "dtlz3": dtlz3, "dtlz4": dtlz4,
    **{f"wfg{i}": (lambda i=i, **kw: wfg(i, **kw)) for i in range(1, 10)},
}

_ACCEPTED = {
    "power2_x2": {"n_var"}, "power2_x2_reverse": {"n_var"}, "fitness": {"n_var"}, "sch": set(),
    "zdt1": {"n_var"}, "zdt2": {"n_var"}, "zdt3": {"n_var"}, "zdt4": {"n_var"}, "zdt6": {"n_var"},
    **{f"dtlz{i}": {"n_obj", "k"} for i in (1, 2, 3, 4)},
    **{f"wfg{i}": {"n_obj", "k", "l"} for i in range(1, 10)},
}


def problem_names() -> list[str]:
    """Names of all registered problems, in display case (``Power2_X2``, ``ZDT1``, ``WFG4``, ...)."""
    shown = {"power2_x2": "Power2_X2", "power2_x2_reverse": "Power2_X2_reverse", "fitness": "Fitness"}
    return [shown.get(n, n.upper()) for n in PROBLEMS]


def get_problem(name: str, *, n_obj: int | None = None, n_var: int | None = None, k: int | None = None,
                l: int | None = None) -> Problem:  # noqa: E741
    """Build a registered problem by name (case-insensitive).

    ``n_var`` sets the number of variables of the problems that have a free number (Power2, ZDT);
    ``n_obj`` the number of objectives of DTLZ and WFG; ``k`` the position-related variables of DTLZ's
    ``k`` and WFG, ``l`` the distance-related variables of WFG.  An option that does not apply to the
    problem raises ``ValueError`` instead of being ignored.
    """
    key = name.strip().lower()
    if key not in PROBLEMS:
        raise ValueError(f"unknown problem {name!r}; choose from {', '.join(problem_names())}")
    given = {"n_var": n_var, "n_obj": n_obj, "k": k, "l": l}
    options = {a: v for a, v in given.items() if v is not None}
    unused = set(options) - _ACCEPTED[key]
    if unused:
        raise ValueError(f"{name} does not take {', '.join(sorted(unused))}")
    return PROBLEMS[key](**options)
