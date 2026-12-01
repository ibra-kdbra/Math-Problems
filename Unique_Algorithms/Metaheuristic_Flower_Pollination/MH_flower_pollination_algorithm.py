"""Flower Pollination Algorithm (Xin-She Yang, 2012) for continuous minimisation.

A population of flowers (candidate solutions) is improved by two moves:

* global (biotic, cross-) pollination, chosen with probability ``p``: pollen is
  carried by insects whose flight lengths follow a Levy distribution,

      x_i' = x_i + gamma * L * (g* - x_i),

  where ``g*`` is the best flower so far and ``L`` is a vector of symmetric
  Levy-stable steps with index ``lamb`` drawn with Mantegna's algorithm;

* local (abiotic, self-) pollination, otherwise: pollen moves between two
  random flowers ``j != k`` of the same species ("flower constancy"),

      x_i' = x_i + eps * (x_j - x_k),     eps ~ U(0, 1).

Candidates are clipped to the search box and replace their parent when they
are not worse.

Two entry points share one implementation:

* :class:`FlowerPollination` is the object API (``run()`` returns a
  :class:`FPAResult` with the convergence history and, on request, the
  positions of every generation);
* :func:`flower_pollination_algorithm` is a function that returns the plain
  array ``[x_1, ..., x_D, f(x)]``.  Its positional order is ``flowers, p,
  gamma, lamb, min_values, max_values, generations, target_function`` and
  ``generations`` is an alias of ``iterations``.

Importing this module has no side effects; the command line (``--help``) is
only started when the file is executed as a script.
"""

from __future__ import annotations

import argparse
import functools
import math
import sys
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import numpy as np
from numpy.typing import ArrayLike, NDArray

__all__ = [
    "DEFAULTS",
    "FPAResult",
    "FlowerPollination",
    "flower_pollination_algorithm",
    "levy_steps",
    "main",
    "mantegna_sigma",
]

Floats = NDArray[np.float64]

#: Documented defaults of every tunable parameter.
DEFAULTS: dict[str, Any] = {
    "flowers": 25,
    "p": 0.8,
    "gamma": 0.1,
    "lamb": 1.5,
    "min_values": -5.0,
    "max_values": 5.0,
    "dimensions": 2,
    "iterations": 500,
}

# Upper limits that keep a mistyped value from exhausting memory or time.
MAX_FLOWERS = 1_000_000
MAX_DIMENSIONS = 100_000
MAX_ITERATIONS = 100_000_000


def mantegna_sigma(lamb: float) -> float:
    """Standard deviation of the numerator in Mantegna's algorithm.

    sigma_u = [ Gamma(1 + l) sin(pi l / 2) / (Gamma((1 + l) / 2) l 2^((l - 1) / 2)) ]^(1 / l)
    """
    numerator = math.gamma(1 + lamb) * math.sin(math.pi * lamb / 2)
    denominator = math.gamma((1 + lamb) / 2) * lamb * 2 ** ((lamb - 1) / 2)
    return float((numerator / denominator) ** (1 / lamb))


def levy_steps(
    lamb: float, size: int | tuple[int, ...], rng: np.random.Generator, sigma: float | None = None
) -> Floats:
    """Draw symmetric Levy-stable step lengths with Mantegna's algorithm.

    ``s = u / |v|^(1/lamb)`` with ``u ~ N(0, sigma_u^2)`` and ``v ~ N(0, 1)``
    has the same sign as ``u`` (so steps are symmetric about 0) and a power-law
    tail ``P(|s| > x) ~ x^(-lamb)`` for ``0 < lamb < 2``.  Pass ``sigma`` to
    reuse a precomputed :func:`mantegna_sigma`.
    """
    if sigma is None:
        sigma = mantegna_sigma(lamb)
    u = rng.normal(0.0, sigma, size)
    v = rng.normal(0.0, 1.0, size)
    return np.asarray(u / np.abs(v) ** (1 / lamb), dtype=np.float64)


@dataclass
class FPAResult:
    """Outcome of :meth:`FlowerPollination.run`."""

    x: Floats
    """Best position found, shape ``(D,)``."""
    fun: float
    """Objective value at :attr:`x`."""
    history: Floats
    """Best value so far after the initial population (index 0) and after
    each generation (indices 1..iterations)."""
    mean_history: Floats = field(repr=False)
    """Mean objective value of the population, same indexing as ``history``."""
    nfev: int = 0
    """Number of objective evaluations."""
    snapshots: list[Floats] = field(default_factory=list, repr=False)
    """Population positions after generation 0, ``snapshot_every``, ...
    (only when ``snapshot_every`` was requested)."""

    def as_array(self) -> Floats:
        """``[x_1, ..., x_D, f(x)]``."""
        return np.append(self.x, self.fun)


def _bounds(
    min_values: ArrayLike, max_values: ArrayLike, dimensions: int | None
) -> tuple[Floats, Floats]:
    """Broadcast the bounds against each other and ``dimensions`` and validate them."""
    lower = np.asarray(min_values, dtype=float).ravel()
    upper = np.asarray(max_values, dtype=float).ravel()
    if lower.size == 0 or upper.size == 0:
        raise ValueError("min_values and max_values must not be empty")
    if lower.size > 1 and upper.size > 1 and lower.size != upper.size:
        raise ValueError("min_values and max_values must have the same length")
    size = max(lower.size, upper.size)
    if dimensions is not None:
        if size == 1:
            size = int(dimensions)
        elif size != dimensions:
            raise ValueError(f"dimensions={dimensions} does not match the {size} bounds given")
    if not 1 <= size <= MAX_DIMENSIONS:
        raise ValueError(f"the number of variables must lie in 1..{MAX_DIMENSIONS}")
    lower = np.broadcast_to(lower, (size,)).copy()
    upper = np.broadcast_to(upper, (size,)).copy()
    if not (np.all(np.isfinite(lower)) and np.all(np.isfinite(upper))):
        raise ValueError("bounds must be finite")
    if np.any(lower >= upper):
        raise ValueError("every min_value must be smaller than the matching max_value")
    return lower, upper


class FlowerPollination:
    """Minimise ``target_function`` over a box with the Flower Pollination Algorithm.

    Parameters
    ----------
    target_function : callable
        ``f(x) -> float`` for a 1-D array ``x`` of length ``D``; or, with
        ``vectorized=True``, ``f(X) -> array of n values`` for ``X`` of shape
        ``(n, D)`` (much faster for NumPy expressions).
    flowers : int
        Population size (at least 2: local pollination needs two flowers).
    p : float
        Switch probability: chance that a flower uses global (Levy) pollination.
    gamma : float
        Scale factor of the global step.
    lamb : float
        Levy index ``lambda`` in (0, 2]; 1.5 is customary.
    min_values, max_values : float or sequence of floats
        Lower and upper bound of each variable.  A scalar applies to every
        variable; the number of variables is the length of a sequence, else
        ``dimensions``.
    dimensions : int, optional
        Number of variables when both bounds are scalars (default 2).
    iterations : int
        Number of generations.
    seed : int, numpy.random.Generator or None
        Seeds the single random generator used for every draw.
    vectorized : bool
        Whether ``target_function`` takes a whole population at once.
    verbose : bool
        Print the best value after each generation.
    """

    def __init__(
        self,
        target_function: Callable[..., Any],
        *,
        flowers: int = DEFAULTS["flowers"],
        p: float = DEFAULTS["p"],
        gamma: float = DEFAULTS["gamma"],
        lamb: float = DEFAULTS["lamb"],
        min_values: ArrayLike = DEFAULTS["min_values"],
        max_values: ArrayLike = DEFAULTS["max_values"],
        dimensions: int | None = None,
        iterations: int = DEFAULTS["iterations"],
        seed: int | np.random.Generator | None = None,
        vectorized: bool = False,
        verbose: bool = False,
    ) -> None:
        if not callable(target_function):
            raise TypeError("target_function must be callable")
        if dimensions is None and np.ndim(min_values) == 0 and np.ndim(max_values) == 0:
            dimensions = DEFAULTS["dimensions"]
        self.lower, self.upper = _bounds(min_values, max_values, dimensions)
        if int(flowers) != flowers or not 2 <= flowers <= MAX_FLOWERS:
            raise ValueError(f"flowers must be an integer in 2..{MAX_FLOWERS}")
        if int(iterations) != iterations or not 0 <= iterations <= MAX_ITERATIONS:
            raise ValueError(f"iterations must be an integer in 0..{MAX_ITERATIONS}")
        if not 0.0 <= p <= 1.0:
            raise ValueError("p must lie in [0, 1]")
        if not 0.0 < lamb <= 2.0:
            raise ValueError("lamb must lie in (0, 2]")
        if not (math.isfinite(gamma) and gamma >= 0):
            raise ValueError("gamma must be a finite non-negative number")
        self.target_function = target_function
        self.flowers = int(flowers)
        self.p = float(p)
        self.gamma = float(gamma)
        self.lamb = float(lamb)
        self.iterations = int(iterations)
        self.vectorized = bool(vectorized)
        self.verbose = bool(verbose)
        self.rng = np.random.default_rng(seed)
        self._sigma = mantegna_sigma(self.lamb)
        self.nfev = 0

    @property
    def dimensions(self) -> int:
        return int(self.lower.size)

    def _evaluate(self, points: Floats) -> Floats:
        """Objective values of the rows of ``points`` (NaN counts as +inf)."""
        if self.vectorized:
            values = np.asarray(self.target_function(points.copy()), dtype=float).reshape(-1)
            if values.shape != (len(points),):
                raise ValueError("a vectorized target_function must return one value per row")
        else:
            values = np.fromiter(
                (float(self.target_function(row.copy())) for row in points),
                dtype=float, count=len(points),
            )
        self.nfev += len(points)
        return np.where(np.isnan(values), np.inf, values)

    def run(self, snapshot_every: int = 0) -> FPAResult:
        """Run ``iterations`` generations.

        With ``snapshot_every = k > 0`` the population is stored after
        generation 0, k, 2k, ... (and after the last one) for animations.
        """
        n, dim = self.flowers, self.dimensions
        lower, upper, rng = self.lower, self.upper, self.rng
        self.nfev = 0

        x = lower + rng.random((n, dim)) * (upper - lower)
        fx = self._evaluate(x)
        best = int(np.argmin(fx))
        g_star, f_star = x[best].copy(), float(fx[best])
        history = np.empty(self.iterations + 1)
        mean_history = np.empty(self.iterations + 1)
        history[0] = f_star
        mean_history[0] = float(np.mean(fx[np.isfinite(fx)])) if np.isfinite(fx).any() else np.inf
        snapshots: list[Floats] = [x.copy()] if snapshot_every > 0 else []

        for iteration in range(1, self.iterations + 1):
            # Every flower makes one candidate; the draws are vectorised over
            # the whole population, so all candidates come from the same generation.
            use_global = rng.random(n) < self.p
            levy = levy_steps(self.lamb, (n, dim), rng, self._sigma)
            global_step = self.gamma * levy * (g_star - x)

            j = rng.integers(n, size=n)
            k = (j + rng.integers(1, n, size=n)) % n  # k != j
            eps = rng.random((n, 1))
            local_step = eps * (x[j] - x[k])

            candidates = x + np.where(use_global[:, None], global_step, local_step)
            np.clip(candidates, lower, upper, out=candidates)
            f_candidates = self._evaluate(candidates)

            accept = f_candidates <= fx
            x[accept] = candidates[accept]
            fx[accept] = f_candidates[accept]

            best = int(np.argmin(fx))
            if fx[best] < f_star:
                g_star, f_star = x[best].copy(), float(fx[best])
            history[iteration] = f_star
            finite = np.isfinite(fx)
            mean_history[iteration] = float(np.mean(fx[finite])) if finite.any() else np.inf
            if snapshot_every > 0 and (iteration % snapshot_every == 0 or iteration == self.iterations):
                snapshots.append(x.copy())
            if self.verbose:
                print(f"iteration {iteration:5d}  best f = {f_star:.10g}")

        return FPAResult(g_star, f_star, history, mean_history, self.nfev, snapshots)


_POSITIONAL = ("flowers", "p", "gamma", "lamb", "min_values", "max_values", "generations", "target_function")


def _flower_pollination(
    flowers: int = DEFAULTS["flowers"],
    p: float = DEFAULTS["p"],
    gamma: float = DEFAULTS["gamma"],
    lamb: float = DEFAULTS["lamb"],
    min_values: ArrayLike = (-5, -5),
    max_values: ArrayLike = (5, 5),
    generations: int | None = None,
    target_function: Callable[..., Any] | None = None,
    *,
    iterations: int | None = None,
    dimensions: int | None = None,
    seed: int | np.random.Generator | None = None,
    vectorized: bool = False,
    verbose: bool = False,
) -> Floats:
    """Minimise ``target_function`` with the Flower Pollination Algorithm.

    Positional order: ``flowers, p, gamma, lamb, min_values, max_values,
    generations, target_function``; every parameter can also be given by
    keyword.  ``generations`` and ``iterations`` are the same thing (give at
    most one; default 500).  The target function may also be the first
    positional argument, followed by the other positional parameters in the
    same order.  See :class:`FlowerPollination` for the meaning of the
    parameters and :data:`DEFAULTS` for their defaults.

    Returns
    -------
    numpy.ndarray
        ``[x_1, ..., x_D, f(x)]``: the best point found followed by its value.
    """
    if target_function is None:
        raise TypeError("target_function is required")
    if generations is not None and iterations is not None and generations != iterations:
        raise TypeError("give either generations or iterations, not both")
    count = generations if generations is not None else iterations
    optimiser = FlowerPollination(
        target_function, flowers=flowers, p=p, gamma=gamma, lamb=lamb,
        min_values=min_values, max_values=max_values, dimensions=dimensions,
        iterations=DEFAULTS["iterations"] if count is None else count,
        seed=seed, vectorized=vectorized, verbose=verbose,
    )
    return optimiser.run().as_array()


@functools.wraps(_flower_pollination)
def flower_pollination_algorithm(*args: Any, **kwargs: Any) -> Floats:
    if args and callable(args[0]):
        if "target_function" in kwargs:
            raise TypeError("target_function was given twice")
        if len(args) > len(_POSITIONAL) - 1:
            raise TypeError("too many positional arguments")
        kwargs["target_function"] = args[0]
        args = args[1:]
        clash = set(_POSITIONAL[: len(args)]) & kwargs.keys()
        if clash:
            raise TypeError(f"got multiple values for argument {sorted(clash)[0]!r}")
    return _flower_pollination(*args, **kwargs)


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


def _probability(text: str) -> float:
    value = float(text)
    if not 0.0 <= value <= 1.0:
        raise argparse.ArgumentTypeError(f"{text!r} must lie in [0, 1]")
    return value


def _levy_index(text: str) -> float:
    value = float(text)
    if not 0.0 < value <= 2.0:
        raise argparse.ArgumentTypeError(f"{text!r} must lie in (0, 2]")
    return value


def _non_negative_float(text: str) -> float:
    value = float(text)
    if not (math.isfinite(value) and value >= 0):
        raise argparse.ArgumentTypeError(f"{text!r} must be finite and >= 0")
    return value


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="MH_flower_pollination_algorithm.py",
        description="Flower Pollination Algorithm on standard test functions.",
        epilog=(
            "examples:\n"
            "  %(prog)s                              table of all test functions\n"
            "  %(prog)s -f rastrigin -d 2 --plot out/rastrigin.png\n"
            "  %(prog)s -f sphere -d 10 --runs 20    statistics over 20 seeds\n"
            "  %(prog)s -f ackley --animate out/ackley.gif\n"
        ),
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument("-f", "--function", metavar="NAME",
                        help="test function (see --list); default: run all of them")
    parser.add_argument("--list", action="store_true", help="list the test functions and exit")
    parser.add_argument("-d", "--dim", type=_positive_int, metavar="D",
                        help="number of variables (default: the function's usual dimension)")
    parser.add_argument("-n", "--flowers", type=_positive_int, default=DEFAULTS["flowers"],
                        help="population size; default=%(default)s")
    parser.add_argument("-i", "--iterations", "--generations", type=_non_negative_int, default=1000,
                        dest="iterations", help="generations; default=%(default)s")
    parser.add_argument("-p", "--switch-probability", type=_probability, default=DEFAULTS["p"],
                        dest="p", help="probability of global pollination; default=%(default)s")
    parser.add_argument("--gamma", type=_non_negative_float, default=DEFAULTS["gamma"],
                        help="global step scale; default=%(default)s")
    parser.add_argument("--lamb", type=_levy_index, default=DEFAULTS["lamb"],
                        help="Levy index in (0, 2]; default=%(default)s")
    parser.add_argument("--seed", type=int, default=1, help="random seed; default=%(default)s")
    parser.add_argument("--runs", type=_positive_int, default=1,
                        help="independent runs (seeds SEED, SEED+1, ...) summarised as min/median/max")
    parser.add_argument("--plot", type=Path, metavar="PATH",
                        help="write a convergence plot (and the 2-D search map for D = 2) to PATH "
                             "(png, svg or pdf); needs matplotlib")
    parser.add_argument("--animate", type=Path, metavar="PATH",
                        help="write a GIF of the flowers moving over the 2-D landscape (needs -d 2)")
    parser.add_argument("--verbose", action="store_true", help="print the best value each generation")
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
        values = []
        last: FPAResult | None = None
        for run in range(args.runs):
            optimiser = FlowerPollination(
                spec.batch, flowers=args.flowers, p=args.p, gamma=args.gamma, lamb=args.lamb,
                min_values=lo, max_values=hi, dimensions=dim,
                iterations=args.iterations, seed=args.seed + run, vectorized=True,
                verbose=args.verbose and args.runs == 1)
            want_frames = (args.animate or args.plot) and run == args.runs - 1
            snap = max(1, args.iterations // 60) if want_frames else 0
            last = optimiser.run(snapshot_every=snap)
            values.append(last.fun)
        assert last is not None
        known = spec.minimum(dim)
        if args.runs == 1:
            coords = np.array2string(last.x, precision=4, max_line_width=200)
            print(f"{name:20s} D={dim:<3d} f = {last.fun:.6g}  (known minimum {known:.6g})  x = {coords}")
        else:
            v = np.sort(values)
            print(f"{name:20s} D={dim:<3d} min {v[0]:.3g}  median {np.median(v):.3g}  "
                  f"max {v[-1]:.3g}  over {args.runs} runs  (known minimum {known:.6g})")
        if args.plot or args.animate:
            try:
                from fpa_plots import animate_swarm, save_figure, summary_figure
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
