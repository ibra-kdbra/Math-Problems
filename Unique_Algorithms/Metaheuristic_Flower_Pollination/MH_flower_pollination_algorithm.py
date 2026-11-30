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
are not worse.  This module only defines functions; the demo runs only when
the file is executed as a script.
"""

from __future__ import annotations

import argparse
import math
from typing import Callable, Sequence

import numpy as np

__all__ = ["flower_pollination_algorithm", "levy_steps", "mantegna_sigma"]


def mantegna_sigma(lamb: float) -> float:
    """Standard deviation of the numerator in Mantegna's algorithm.

    sigma_u = [ Gamma(1 + l) sin(pi l / 2) / (Gamma((1 + l) / 2) l 2^((l - 1) / 2)) ]^(1 / l)
    """
    numerator = math.gamma(1 + lamb) * math.sin(math.pi * lamb / 2)
    denominator = math.gamma((1 + lamb) / 2) * lamb * 2 ** ((lamb - 1) / 2)
    return (numerator / denominator) ** (1 / lamb)


def levy_steps(lamb: float, size, rng: np.random.Generator) -> np.ndarray:
    """Draw symmetric Levy-stable step lengths with Mantegna's algorithm.

    ``s = u / |v|^(1/lamb)`` with ``u ~ N(0, sigma_u^2)`` and ``v ~ N(0, 1)``
    has the same sign as ``u`` (so steps are symmetric about 0) and a power-law
    tail ``P(|s| > x) ~ x^(-lamb)`` for ``0 < lamb < 2``.
    """
    u = rng.normal(0.0, mantegna_sigma(lamb), size)
    v = rng.normal(0.0, 1.0, size)
    return u / np.abs(v) ** (1 / lamb)


def flower_pollination_algorithm(
    target_function: Callable[[np.ndarray], float],
    *,
    flowers: int = 25,
    min_values: Sequence[float] = (-5, -5),
    max_values: Sequence[float] = (5, 5),
    iterations: int = 500,
    p: float = 0.8,
    gamma: float = 0.1,
    lamb: float = 1.5,
    seed: int | np.random.Generator | None = None,
    verbose: bool = False,
) -> np.ndarray:
    """Minimise ``target_function`` with the Flower Pollination Algorithm.

    Parameters
    ----------
    target_function : callable
        ``f(x) -> float`` for a 1-D NumPy array ``x``.
    flowers : int
        Population size (at least 2).
    min_values, max_values : sequences of floats
        Lower and upper bound of each variable; their length is the number of
        variables.
    iterations : int
        Number of generations.
    p : float
        Switch probability: chance that a flower uses global (Levy)
        pollination rather than local pollination.
    gamma : float
        Scale factor of the global step.
    lamb : float
        Levy index ``lambda`` in (0, 2]; 1.5 is customary.
    seed : int, numpy.random.Generator or None
        Seeds the single random generator used for every draw.
    verbose : bool
        Print the best value after each generation.

    Returns
    -------
    numpy.ndarray
        ``[x_1, ..., x_D, f(x)]``: the best point found followed by its value.
    """
    lower = np.asarray(min_values, dtype=float).ravel()
    upper = np.asarray(max_values, dtype=float).ravel()
    if lower.size == 0 or lower.shape != upper.shape:
        raise ValueError("min_values and max_values must be non-empty and of equal length")
    if np.any(lower >= upper):
        raise ValueError("every min_value must be smaller than the matching max_value")
    if int(flowers) != flowers or flowers < 2:
        raise ValueError("flowers must be an integer >= 2 (local pollination needs two flowers)")
    if int(iterations) != iterations or iterations < 0:
        raise ValueError("iterations must be a non-negative integer")
    if not 0.0 <= p <= 1.0:
        raise ValueError("p must lie in [0, 1]")
    if not 0.0 < lamb <= 2.0:
        raise ValueError("lamb must lie in (0, 2]")
    if not callable(target_function):
        raise TypeError("target_function must be callable")

    rng = np.random.default_rng(seed)
    n, dim = int(flowers), lower.size

    def evaluate(points: np.ndarray) -> np.ndarray:
        values = np.array([float(target_function(row.copy())) for row in points])
        return np.where(np.isnan(values), np.inf, values)

    x = lower + rng.random((n, dim)) * (upper - lower)
    fx = evaluate(x)
    best = int(np.argmin(fx))
    g_star, f_star = x[best].copy(), float(fx[best])

    for iteration in range(1, int(iterations) + 1):
        # Every flower makes one candidate; the draws are vectorised over the
        # whole population, so all candidates come from the same generation.
        use_global = rng.random(n) < p

        levy = levy_steps(lamb, (n, dim), rng)
        global_step = gamma * levy * (g_star - x)

        j = rng.integers(n, size=n)
        k = (j + rng.integers(1, n, size=n)) % n  # k != j
        eps = rng.random((n, 1))
        local_step = eps * (x[j] - x[k])

        candidates = x + np.where(use_global[:, None], global_step, local_step)
        np.clip(candidates, lower, upper, out=candidates)
        f_candidates = evaluate(candidates)

        accept = f_candidates <= fx
        x[accept] = candidates[accept]
        fx[accept] = f_candidates[accept]

        best = int(np.argmin(fx))
        if fx[best] < f_star:
            g_star, f_star = x[best].copy(), float(fx[best])
        if verbose:
            print(f"iteration {iteration:5d}  best f = {f_star:.10g}")

    return np.append(g_star, f_star)


def _main(argv: list[str] | None = None) -> None:
    from benchmarks import rastrigin, rosenbrock, six_hump_camel, sphere

    parser = argparse.ArgumentParser(description="Flower Pollination Algorithm demo.")
    parser.add_argument("--seed", type=int, default=1, help="random seed (default 1)")
    parser.add_argument("--flowers", type=int, default=25, help="population size (default 25)")
    parser.add_argument("--iterations", type=int, default=1000, help="generations (default 1000)")
    parser.add_argument("--verbose", action="store_true", help="print the best value each generation")
    args = parser.parse_args(argv)

    cases = [
        # name, function, bounds, known minimum
        ("six-hump camel back", six_hump_camel, [(-3, 3), (-2, 2)], -1.031628453489877),
        ("Rosenbrock D=2", rosenbrock, [(-5, 5)] * 2, 0.0),
        ("Rosenbrock D=5", rosenbrock, [(-5, 5)] * 5, 0.0),
        ("sphere D=10", sphere, [(-5, 5)] * 10, 0.0),
        ("Rastrigin D=2", rastrigin, [(-5.12, 5.12)] * 2, 0.0),
    ]
    for name, func, bounds, f_known in cases:
        lo, hi = zip(*bounds)
        result = flower_pollination_algorithm(
            func, flowers=args.flowers, min_values=lo, max_values=hi,
            iterations=args.iterations, seed=args.seed, verbose=args.verbose)
        coords = np.array2string(result[:-1], precision=4, max_line_width=200)
        print(f"{name:20s} f = {result[-1]:.6g}  (known minimum {f_known:.6g})  x = {coords}")


if __name__ == "__main__":
    _main()
