"""Firefly Algorithm (Xin-She Yang, 2008/2009) for continuous minimisation.

Every firefly is a candidate solution.  Its brightness is the objective value:
a *lower* objective means a *brighter* firefly.  In each generation every
firefly ``i`` moves towards every firefly ``j`` that is brighter than it:

    x_i <- x_i + beta0 * exp(-gamma * r_ij**2) * (x_j - x_i)
               + alpha_t * (u - 1/2) * (ub - lb),        u ~ U(0, 1)^D

where ``r_ij`` is the Euclidean distance between the two fireflies.  The
brightest firefly has nobody to follow and performs the random part of the
move only; it keeps that random step only if the step improves it, so the
best point of the swarm is never lost.  The randomisation strength decays
geometrically, ``alpha_t = alpha * theta**t``, so the swarm explores first and
refines later.  Positions are clipped to ``[lower_bound, upper_bound]`` after
every generation.

Objective functions
-------------------
``f(x)`` receives a 1-D array of length ``D`` and returns a number.  A function
written as ``f(X, D)`` (position and dimension) is detected from its signature
and called that way.  With ``vectorized=True`` the objective receives the whole
population, shape ``(n, D)``, and returns ``n`` values; this avoids a Python
call per firefly.

Example::

    from FireflyAlgorithm import FireflyAlgorithm

    def f(X, D):
        x1, x2 = X[0], X[1]
        return x1**2 - x1*x2 + x2**2 + 2*x1 + 4*x2 + 3

    # FireflyAlgorithm(D, Lb, Ub, n, alpha, beta0, gamma, theta, iter_max, func)
    FA = FireflyAlgorithm(2, -5, 5, 5, 1.0, 1.0, 0.01, 0.97, 1000, f, seed=1)
    ans = FA.doRun()
    print("Minimal", ans)           # about -6.3333 (ans behaves like that float)
    best_x, best_f, history = ans   # and unpacks into the point, its value and the history
"""

from __future__ import annotations

import argparse
import inspect
import math
import sys
from collections.abc import Callable, Iterator, Sequence
from pathlib import Path
from typing import Any

import numpy as np
from numpy.typing import ArrayLike, NDArray

__all__ = ["FireflyAlgorithm", "FireflyResult", "main"]

Floats = NDArray[np.float64]

# Limits that keep a mistyped value from exhausting memory or time.
MAX_POPULATION = 100_000
MAX_DIMENSIONS = 100_000
MAX_ITERATIONS = 100_000_000


class FireflyResult(float):
    """Outcome of :meth:`FireflyAlgorithm.run`: the best objective value, with the details attached.

    The object *is* a ``float`` equal to the best value found, so ``print("Minimal", result)``,
    comparisons and arithmetic work on it directly.  It also unpacks and indexes like the tuple
    ``(x, fun, history)``, e.g. ``best_x, best_f, history = result`` or ``result[1]``, and carries the
    attributes below.
    """

    x: Floats
    """Best position found (shape ``(dimensions,)``)."""
    history: Floats
    """Best objective value found so far, after the initial population
    (index 0) and after each generation (indices 1..max_iterations)."""
    mean_history: Floats
    """Mean objective value of the swarm, same indexing as ``history``."""
    nfev: int
    """Number of objective evaluations."""
    snapshots: list[Floats]
    """Swarm positions after generation 0, ``snapshot_every``, ... (only when requested)."""

    def __new__(
        cls,
        x: ArrayLike,
        fun: float,
        history: ArrayLike,
        nfev: int = 0,
        mean_history: ArrayLike | None = None,
        snapshots: list[Floats] | None = None,
    ) -> FireflyResult:
        self = super().__new__(cls, fun)
        self.x = np.asarray(x, dtype=float)
        self.history = np.asarray(history, dtype=float)
        self.mean_history = (
            self.history.copy() if mean_history is None else np.asarray(mean_history, dtype=float)
        )
        self.nfev = int(nfev)
        self.snapshots = [] if snapshots is None else snapshots
        return self

    def __getnewargs__(self) -> tuple[Any, ...]:
        return self.x, float(self), self.history, self.nfev, self.mean_history, self.snapshots

    @property
    def fun(self) -> float:
        """Objective value at :attr:`x` (the value of this object as a plain float)."""
        return float(self)

    def _parts(self) -> tuple[Floats, float, Floats]:
        return self.x, float(self), self.history

    def __iter__(self) -> Iterator[Any]:
        return iter(self._parts())

    def __len__(self) -> int:
        return 3

    def __getitem__(self, index: int | slice) -> Any:
        return self._parts()[index]

    def __str__(self) -> str:
        return float.__repr__(float(self))  # print("Minimal", result) shows the number only

    def __repr__(self) -> str:
        return f"FireflyResult(fun={float(self)!r}, x={self.x!r}, nfev={self.nfev})"


def _takes_dimension(func: Callable[..., Any]) -> bool:
    """True if ``func`` has two or more required positional parameters, i.e. is ``f(X, D)``."""
    try:
        parameters = inspect.signature(func).parameters.values()
    except (TypeError, ValueError):
        return False
    required = [
        p for p in parameters
        if p.kind in (p.POSITIONAL_ONLY, p.POSITIONAL_OR_KEYWORD) and p.default is p.empty
    ]
    return len(required) >= 2


def _pick(name: str, value: Any, alias: str, alias_value: Any, default: Any) -> Any:
    """Resolve a parameter given under its name and/or an alias."""
    if value is not None and alias_value is not None and not np.array_equal(value, alias_value):
        raise TypeError(f"{name} and {alias} are the same parameter; give only one")
    if value is not None:
        return value
    return alias_value if alias_value is not None else default


class FireflyAlgorithm:
    """Minimise an objective over a box with the Firefly Algorithm.

    Positional order (as in ``FireflyAlgorithm(D, Lb, Ub, n, alpha, beta0, gamma, theta,
    iter_max, func)``); all may be given by keyword, under either name:

    Parameters
    ----------
    dimensions (``D``) : int
        Number of decision variables.  May be omitted when a bound is a sequence.
    lower_bound (``Lb``), upper_bound (``Ub``) : float or sequence of D floats
        Box constraints.  A scalar applies to every coordinate.
    population (``n``) : int, default 25
        Number of fireflies.
    alpha : float, default 0.5
        Initial randomisation strength ``alpha_0`` (fraction of the box width).
    beta0 : float, default 1.0
        Attractiveness at distance 0.
    gamma : float, default 0.01
        Light absorption coefficient.  ``gamma ~ 1 / L**2`` for a box of
        characteristic width ``L`` is a good starting point.
    theta : float, default 0.97
        Per-generation decay factor of ``alpha`` (``0 < theta <= 1``).
    max_iterations (``iter_max``) : int, default 500
        Number of generations.
    objective_function (``func``) : callable
        ``f(x) -> float``, or ``f(X, D) -> float``, or (``vectorized=True``)
        ``f(X) -> n values`` for the whole population ``X`` of shape ``(n, D)``.

    Keyword-only parameters
    -----------------------
    seed : int, numpy.random.Generator or None
        Seeds the single random generator used for every draw.  The same
        seed gives bit-identical runs.
    vectorized : bool, default False
        The objective takes the whole population at once.
    pass_dimension : bool or None
        Force (True) or forbid (False) calling ``f(x, D)``; ``None`` decides
        from the signature of the objective.
    verbose : bool, default False
        Print one progress line per generation.  Otherwise nothing is printed.

    After :meth:`run`, ``positions`` and ``fitness`` hold the final swarm and
    ``nfev`` the number of objective evaluations.
    """

    #: Largest population whose random steps are drawn in one call per generation (memory ~ n^2 D).
    BATCH_LIMIT = 1024

    def __init__(
        self,
        dimensions: int | None = None,
        lower_bound: ArrayLike | None = None,
        upper_bound: ArrayLike | None = None,
        population: int | None = None,
        alpha: float = 0.5,
        beta0: float = 1.0,
        gamma: float = 0.01,
        theta: float = 0.97,
        max_iterations: int | None = None,
        objective_function: Callable[..., Any] | None = None,
        *,
        seed: int | np.random.Generator | None = None,
        vectorized: bool = False,
        pass_dimension: bool | None = None,
        verbose: bool = False,
        D: int | None = None,
        Lb: ArrayLike | None = None,
        Ub: ArrayLike | None = None,
        n: int | None = None,
        iter_max: int | None = None,
        func: Callable[..., Any] | None = None,
    ) -> None:
        dimensions = _pick("dimensions", dimensions, "D", D, None)
        lower_bound = _pick("lower_bound", lower_bound, "Lb", Lb, None)
        upper_bound = _pick("upper_bound", upper_bound, "Ub", Ub, None)
        population = _pick("population", population, "n", n, 25)
        max_iterations = _pick("max_iterations", max_iterations, "iter_max", iter_max, 500)
        objective_function = _pick("objective_function", objective_function, "func", func, None)

        if objective_function is None or not callable(objective_function):
            raise TypeError("objective_function must be a callable f(x) -> float")
        if lower_bound is None or upper_bound is None:
            raise TypeError("lower_bound and upper_bound (Lb, Ub) are required")
        if dimensions is None:
            sizes = [np.size(b) for b in (lower_bound, upper_bound) if np.ndim(b) > 0]
            if not sizes:
                raise TypeError("dimensions (D) is required when both bounds are scalars")
            dimensions = sizes[0]
        if int(dimensions) != dimensions or not 1 <= dimensions <= MAX_DIMENSIONS:
            raise ValueError(f"dimensions must be an integer in 1..{MAX_DIMENSIONS}")
        if int(population) != population or not 1 <= population <= MAX_POPULATION:
            raise ValueError(f"population must be an integer in 1..{MAX_POPULATION}")
        if int(max_iterations) != max_iterations or not 0 <= max_iterations <= MAX_ITERATIONS:
            raise ValueError(f"max_iterations must be an integer in 0..{MAX_ITERATIONS}")
        if not all(math.isfinite(v) and v >= 0 for v in (alpha, beta0, gamma)):
            raise ValueError("alpha, beta0 and gamma must be finite and non-negative")
        if not 0 < theta <= 1:
            raise ValueError("theta must lie in (0, 1]")
        if vectorized and pass_dimension:
            raise ValueError("a vectorized objective cannot also take the dimension argument")

        self.dimensions = int(dimensions)
        self.lower_bound = self._as_bound(lower_bound, "lower_bound")
        self.upper_bound = self._as_bound(upper_bound, "upper_bound")
        if not (np.all(np.isfinite(self.lower_bound)) and np.all(np.isfinite(self.upper_bound))):
            raise ValueError("bounds must be finite")
        if np.any(self.lower_bound >= self.upper_bound):
            raise ValueError("every lower_bound must be smaller than upper_bound")
        self.population = int(population)
        self.alpha = float(alpha)
        self.beta0 = float(beta0)
        self.gamma = float(gamma)
        self.theta = float(theta)
        self.max_iterations = int(max_iterations)
        self.objective_function = objective_function
        self.vectorized = bool(vectorized)
        self.pass_dimension = (
            False if vectorized else (_takes_dimension(objective_function) if pass_dimension is None
                                      else bool(pass_dimension))
        )
        self.verbose = bool(verbose)
        self.rng = np.random.default_rng(seed)

        self.positions: Floats | None = None
        self.fitness: Floats | None = None
        self.nfev = 0

    def _as_bound(self, value: ArrayLike, name: str) -> Floats:
        arr = np.asarray(value, dtype=float)
        if arr.ndim == 0:
            return np.full(self.dimensions, float(arr))
        if arr.shape != (self.dimensions,):
            raise ValueError(f"{name} must be a scalar or have length {self.dimensions}")
        return arr.copy()

    def _evaluate(self, positions: Floats) -> Floats:
        """Objective values of the rows of ``positions`` (NaN counts as +inf)."""
        f = self.objective_function
        if self.vectorized:
            values = np.asarray(f(positions.copy()), dtype=float).reshape(-1)
            if values.shape != (len(positions),):
                raise ValueError("a vectorized objective must return one value per row")
        elif self.pass_dimension:
            d = self.dimensions
            values = np.fromiter((float(f(row.copy(), d)) for row in positions), float, len(positions))
        else:
            values = np.fromiter((float(f(row.copy())) for row in positions), float, len(positions))
        self.nfev += len(positions)
        # A NaN objective can never be "brighter" than anything.
        return np.where(np.isnan(values), np.inf, values)

    def _move(self, x_old: Floats, f_old: Floats, alpha: float) -> tuple[Floats, NDArray[np.bool_]]:
        """One generation of firefly moves, based on the previous generation.

        Brightness comparisons use the previous objective values and the
        attracting firefly's previous position, as in Yang's double loop
        ``for i: for j:``.  Each firefly ``i`` therefore moves step by step
        towards every brighter ``j`` independently of the other moving
        fireflies, so the loop can run over the attractor ``j`` and move all
        dimmer fireflies at once with NumPy.  Attractors are visited from
        dimmest to brightest, so the last pull on each firefly comes from the
        brightest one.

        With the swarm sorted from dimmest to brightest the fireflies strictly
        dimmer than ``j`` are a prefix of the array, so every pull works on a
        contiguous slice (no boolean indexing, no gathers).

        Returns the new positions and a mask of the fireflies that were the
        brightest (and therefore only walked randomly).
        """
        n, d = x_old.shape
        width = self.upper_bound - self.lower_bound
        order = np.argsort(-f_old, kind="stable")           # dimmest first
        sorted_old = x_old[order]
        sorted_new = sorted_old.copy()
        negated = -f_old[order]                              # ascending
        n_dimmer = np.searchsorted(negated, negated, side="left")   # fireflies strictly dimmer
        rand = self.rng.random
        beta0, gamma = self.beta0, self.gamma
        scale = alpha * width

        # The random steps of one pull form a (k, D) array whose rows belong to the k movers in
        # index order.  Drawing all pulls of the generation in one call yields the same numbers as
        # drawing them one by one (the generator is sequential), at a fraction of the call overhead.
        starts = np.concatenate(([0], np.cumsum(n_dimmer * d)))
        batched = n <= self.BATCH_LIMIT
        if batched:
            draws = rand(int(starts[-1])) - 0.5
            # rank[q, p] = position of the firefly at sorted slot q among the first n_dimmer[p]
            # sorted fireflies when those are ordered by index (the row of its random step).
            rank = np.cumsum(order[None, :] < order[:, None], axis=1)

        for p in range(n):
            k = int(n_dimmer[p])
            if k == 0:
                continue
            block = sorted_new[:k]
            towards = sorted_old[p] - block
            beta = beta0 * np.exp(-gamma * np.einsum("ij,ij->i", towards, towards))
            if batched:
                noise = draws[starts[p]:starts[p + 1]].reshape(k, d)[rank[:k, k - 1]]
                block += beta[:, None] * towards + scale * noise
            else:
                noise = rand((k, d)) - 0.5
                by_index = np.argsort(order[:k], kind="stable")
                block += beta[:, None] * towards
                block[by_index] += scale * noise

        x_new = np.empty_like(x_old)
        x_new[order] = sorted_new

        # The brightest firefly (or fireflies, on a tie) only walks randomly.
        brightest = f_old == f_old.min()
        k = int(np.count_nonzero(brightest))
        x_new[brightest] += alpha * (rand((k, d)) - 0.5) * width

        np.clip(x_new, self.lower_bound, self.upper_bound, out=x_new)
        return x_new, brightest

    def run(self, snapshot_every: int = 0) -> FireflyResult:
        """Run ``max_iterations`` generations and return the best point found.

        With ``snapshot_every = k > 0`` the swarm positions are stored (in the
        result's ``snapshots``) after generation 0, k, 2k, ... and the last one.
        """
        n, d = self.population, self.dimensions
        width = self.upper_bound - self.lower_bound
        self.nfev = 0

        x = self.lower_bound + self.rng.random((n, d)) * width
        f = self._evaluate(x)
        i_best = int(np.argmin(f))
        best_x, best_f = x[i_best].copy(), float(f[i_best])
        history = np.empty(self.max_iterations + 1)
        mean_history = np.empty(self.max_iterations + 1)
        history[0] = best_f
        mean_history[0] = _finite_mean(f)
        snapshots: list[Floats] = [x.copy()] if snapshot_every > 0 else []

        alpha = self.alpha
        for generation in range(1, self.max_iterations + 1):
            x_new, brightest = self._move(x, f, alpha)
            f_new = self._evaluate(x_new)
            # Elitism for the brightest firefly only: its random walk is
            # undone when it does not improve the objective.
            undo = brightest & (f_new > f)
            x_new[undo], f_new[undo] = x[undo], f[undo]
            x, f = x_new, f_new
            i_best = int(np.argmin(f))
            if f[i_best] < best_f:
                best_x, best_f = x[i_best].copy(), float(f[i_best])
            history[generation] = best_f
            mean_history[generation] = _finite_mean(f)
            if snapshot_every > 0 and (generation % snapshot_every == 0 or generation == self.max_iterations):
                snapshots.append(x.copy())
            if self.verbose:
                print(f"generation {generation:5d}  best f = {best_f:.10g}  alpha = {alpha:.3g}")
            alpha *= self.theta

        self.positions, self.fitness = x, f
        return FireflyResult(best_x, best_f, history, self.nfev, mean_history, snapshots)

    #: Alias of :meth:`run`.
    doRun = run


def _finite_mean(values: Floats) -> float:
    finite = np.isfinite(values)
    return float(np.mean(values[finite])) if finite.any() else math.inf


# ---------------------------------------------------------------------------------------
# command line

def _positive_int(text: str) -> int:
    value = int(text)
    if value < 1:
        raise argparse.ArgumentTypeError(f"{text!r} must be at least 1")
    return value


def _non_negative_int(text: str) -> int:
    value = int(text)
    if value < 0:
        raise argparse.ArgumentTypeError(f"{text!r} must be >= 0")
    return value


def _non_negative_float(text: str) -> float:
    value = float(text)
    if not (math.isfinite(value) and value >= 0):
        raise argparse.ArgumentTypeError(f"{text!r} must be finite and >= 0")
    return value


def _theta(text: str) -> float:
    value = float(text)
    if not 0 < value <= 1:
        raise argparse.ArgumentTypeError(f"{text!r} must lie in (0, 1]")
    return value


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="FireflyAlgorithm.py",
        description="Firefly Algorithm on standard test functions.",
        epilog=(
            "examples:\n"
            "  %(prog)s                              table of all test functions\n"
            "  %(prog)s -f rastrigin --plot out/rastrigin.png\n"
            "  %(prog)s -f sphere -d 10 -n 40 --runs 20\n"
            "  %(prog)s -f himmelblau --animate out/himmelblau.gif\n"
        ),
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument("-f", "--function", metavar="NAME",
                        help="test function (see --list); default: run all of them")
    parser.add_argument("--list", action="store_true", help="list the test functions and exit")
    parser.add_argument("-d", "--dim", type=_positive_int, metavar="D",
                        help="number of variables (default: the function's usual dimension)")
    parser.add_argument("-n", "--population", type=_positive_int, default=25,
                        help="number of fireflies; default=%(default)s")
    parser.add_argument("-i", "--iterations", type=_non_negative_int, default=500,
                        help="generations; default=%(default)s")
    parser.add_argument("--alpha", type=_non_negative_float, default=0.5,
                        help="initial random-step size, fraction of the box width; default=%(default)s")
    parser.add_argument("--beta0", type=_non_negative_float, default=1.0,
                        help="attractiveness at distance 0; default=%(default)s")
    parser.add_argument("--gamma", type=_non_negative_float,
                        help="light absorption; default: 1 / (box width)^2")
    parser.add_argument("--theta", type=_theta, default=0.97,
                        help="per-generation decay of alpha, in (0, 1]; default=%(default)s")
    parser.add_argument("--seed", type=int, default=1, help="random seed; default=%(default)s")
    parser.add_argument("--runs", type=_positive_int, default=1,
                        help="independent runs (seeds SEED, SEED+1, ...) summarised as min/median/max")
    parser.add_argument("--plot", type=Path, metavar="PATH",
                        help="write a convergence plot (and the 2-D search map for D = 2) to PATH "
                             "(png, svg or pdf); needs matplotlib")
    parser.add_argument("--animate", type=Path, metavar="PATH",
                        help="write a GIF of the fireflies moving over the 2-D landscape (needs -d 2)")
    parser.add_argument("--verbose", action="store_true", help="print one line per generation")
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    """Command-line entry point; returns the process exit status."""
    from benchmarks import FUNCTIONS, describe

    parser = build_parser()
    args = parser.parse_args(argv)
    if args.list:
        print(describe())
        return 0
    if args.function is not None and args.function not in FUNCTIONS:
        parser.error(f"unknown function {args.function!r}; choose from {', '.join(FUNCTIONS)}")
    if args.runs > 10_000:
        parser.error("--runs is limited to 10000")
    names = [args.function] if args.function else list(FUNCTIONS)
    if (args.plot or args.animate) and len(names) != 1:
        parser.error("--plot and --animate need a single function (-f NAME)")

    for name in names:
        spec = FUNCTIONS[name]
        dim = args.dim or spec.default_dim
        if dim < spec.min_dim:
            parser.error(f"{name} needs at least {spec.min_dim} variables")
        if args.animate and dim != 2:
            parser.error("--animate draws the 2-D landscape: use -d 2")
        lo, hi = spec.bounds(dim)
        gamma = args.gamma if args.gamma is not None else 1.0 / float(np.max(hi - lo)) ** 2
        values = []
        last: FireflyResult | None = None
        for run in range(args.runs):
            fa = FireflyAlgorithm(
                dim, lo, hi, args.population, args.alpha, args.beta0, gamma, args.theta,
                args.iterations, spec.batch, seed=args.seed + run, vectorized=True,
                verbose=args.verbose and args.runs == 1)
            want_frames = (args.animate or args.plot) and run == args.runs - 1
            last = fa.run(snapshot_every=max(1, args.iterations // 60) if want_frames else 0)
            values.append(float(last))
        assert last is not None
        known = spec.minimum(dim)
        if args.runs == 1:
            coords = np.array2string(last.x, precision=4, max_line_width=200)
            print(f"{name:20s} D={dim:<3d} f = {float(last):.6g}  (known minimum {known:.6g})  x = {coords}")
        else:
            v = np.sort(values)
            print(f"{name:20s} D={dim:<3d} min {v[0]:.3g}  median {np.median(v):.3g}  "
                  f"max {v[-1]:.3g}  over {args.runs} runs  (known minimum {known:.6g})")
        if args.plot or args.animate:
            try:
                from ff_plots import animate_swarm, save_figure, summary_figure
            except ImportError as err:  # matplotlib is an optional dependency
                print(f"error: plotting needs matplotlib ({err})", file=sys.stderr)
                return 1
            if args.plot:
                save_figure(summary_figure(spec, dim, last), args.plot)
                print(f"plot written to {args.plot}")
            if args.animate:
                animate_swarm(spec, last, args.animate)
                print(f"animation written to {args.animate}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
