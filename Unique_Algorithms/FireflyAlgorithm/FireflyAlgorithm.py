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
geometrically,
``alpha_t = alpha * theta**t``, so the swarm explores first and refines
later.  Positions are clipped to ``[lower_bound, upper_bound]`` after every
generation.

Example::

    from FireflyAlgorithm import FireflyAlgorithm

    def f(x):
        return x[0]**2 - x[0]*x[1] + x[1]**2 + 2*x[0] + 4*x[1] + 3

    fa = FireflyAlgorithm(2, -5, 5, 5, 1.0, 1.0, 0.01, 0.97, 1000, f, seed=1)
    best_x, best_f, history = fa.run()     # best_f ~ -19/3
"""

from __future__ import annotations

import argparse
from typing import Callable, NamedTuple

import numpy as np

__all__ = ["FireflyAlgorithm", "FireflyResult"]

Objective = Callable[[np.ndarray], float]


class FireflyResult(NamedTuple):
    """Outcome of :meth:`FireflyAlgorithm.run`.

    It is a named tuple, so ``best_x, best_f, history = fa.run()`` works.
    """

    x: np.ndarray
    """Best position found (shape ``(dimensions,)``)."""
    fun: float
    """Objective value at :attr:`x`."""
    history: np.ndarray
    """Best objective value found so far, after the initial population
    (index 0) and after each generation (indices 1..max_iterations)."""


class FireflyAlgorithm:
    """Minimise ``objective_function`` over a box with the Firefly Algorithm.

    Parameters (positional order as listed; all may be given by keyword)
    -------------------------------------------------------------------
    dimensions : int
        Number of decision variables ``D``.
    lower_bound, upper_bound : float or sequence of D floats
        Box constraints.  A scalar applies to every coordinate.
    population : int, default 25
        Number of fireflies ``n``.
    alpha : float, default 0.5
        Initial randomisation strength ``alpha_0`` (fraction of the box width).
    beta0 : float, default 1.0
        Attractiveness at distance 0.
    gamma : float, default 0.01
        Light absorption coefficient.  ``gamma ~ 1 / L**2`` for a box of
        characteristic width ``L`` is a good starting point.
    theta : float, default 0.97
        Per-generation decay factor of ``alpha`` (``0 < theta <= 1``).
    max_iterations : int, default 500
        Number of generations.
    objective_function : callable
        ``f(x) -> float`` for a 1-D NumPy array ``x`` of length ``D``.
        Required (it has a default only so that it can stay the tenth
        positional argument).

    Keyword-only parameters
    -----------------------
    seed : int, numpy.random.Generator or None
        Seeds the single random generator used for every draw.  The same
        seed gives bit-identical runs.
    verbose : bool, default False
        Print one progress line per generation.  Otherwise nothing is printed.

    After :meth:`run`, ``positions`` and ``fitness`` hold the final swarm and
    ``nfev`` the number of objective evaluations.
    """

    def __init__(
        self,
        dimensions: int,
        lower_bound,
        upper_bound,
        population: int = 25,
        alpha: float = 0.5,
        beta0: float = 1.0,
        gamma: float = 0.01,
        theta: float = 0.97,
        max_iterations: int = 500,
        objective_function: Objective | None = None,
        *,
        seed: int | np.random.Generator | None = None,
        verbose: bool = False,
    ) -> None:
        if objective_function is None or not callable(objective_function):
            raise TypeError("objective_function must be a callable f(x) -> float")
        if int(dimensions) != dimensions or dimensions < 1:
            raise ValueError("dimensions must be a positive integer")
        if int(population) != population or population < 1:
            raise ValueError("population must be a positive integer")
        if int(max_iterations) != max_iterations or max_iterations < 0:
            raise ValueError("max_iterations must be a non-negative integer")
        if alpha < 0 or beta0 < 0 or gamma < 0:
            raise ValueError("alpha, beta0 and gamma must be non-negative")
        if not 0 < theta <= 1:
            raise ValueError("theta must lie in (0, 1]")

        self.dimensions = int(dimensions)
        self.lower_bound = self._as_bound(lower_bound, "lower_bound")
        self.upper_bound = self._as_bound(upper_bound, "upper_bound")
        if np.any(self.lower_bound >= self.upper_bound):
            raise ValueError("every lower_bound must be smaller than upper_bound")
        self.population = int(population)
        self.alpha = float(alpha)
        self.beta0 = float(beta0)
        self.gamma = float(gamma)
        self.theta = float(theta)
        self.max_iterations = int(max_iterations)
        self.objective_function = objective_function
        self.verbose = bool(verbose)
        self.rng = np.random.default_rng(seed)

        self.positions: np.ndarray | None = None
        self.fitness: np.ndarray | None = None
        self.nfev = 0

    def _as_bound(self, value, name: str) -> np.ndarray:
        arr = np.asarray(value, dtype=float)
        if arr.ndim == 0:
            return np.full(self.dimensions, float(arr))
        if arr.shape != (self.dimensions,):
            raise ValueError(f"{name} must be a scalar or have length {self.dimensions}")
        return arr.copy()

    def _evaluate(self, positions: np.ndarray) -> np.ndarray:
        values = np.array(
            [float(self.objective_function(row.copy())) for row in positions]
        )
        self.nfev += len(positions)
        # A NaN objective can never be "brighter" than anything.
        return np.where(np.isnan(values), np.inf, values)

    def _move(
        self, x_old: np.ndarray, f_old: np.ndarray, alpha: float
    ) -> tuple[np.ndarray, np.ndarray]:
        """One generation of firefly moves, based on the previous generation.

        Brightness comparisons use the previous objective values and the
        attracting firefly's previous position, as in Yang's double loop
        ``for i: for j:``.  Each firefly ``i`` therefore moves step by step
        towards every brighter ``j`` independently of the other moving
        fireflies, so the loop can run over the attractor ``j`` and move all
        dimmer fireflies at once with NumPy.  Attractors are visited from
        dimmest to brightest, so the last pull on each firefly comes from the
        brightest one.

        Returns the new positions and a mask of the fireflies that were the
        brightest (and therefore only walked randomly).
        """
        d = x_old.shape[1]
        width = self.upper_bound - self.lower_bound
        x_new = x_old.copy()

        for j in np.argsort(f_old, kind="stable")[::-1]:
            movers = f_old > f_old[j]  # strictly dimmer fireflies follow j
            k = int(np.count_nonzero(movers))
            if k == 0:
                continue
            towards_j = x_old[j] - x_new[movers]
            r2 = np.einsum("ij,ij->i", towards_j, towards_j)
            beta = self.beta0 * np.exp(-self.gamma * r2)
            noise = alpha * (self.rng.random((k, d)) - 0.5) * width
            x_new[movers] += beta[:, None] * towards_j + noise

        # The brightest firefly (or fireflies, on a tie) only walks randomly.
        brightest = f_old == f_old.min()
        k = int(np.count_nonzero(brightest))
        x_new[brightest] += alpha * (self.rng.random((k, d)) - 0.5) * width

        np.clip(x_new, self.lower_bound, self.upper_bound, out=x_new)
        return x_new, brightest

    def run(self) -> FireflyResult:
        """Run ``max_iterations`` generations and return the best point found."""
        n, d = self.population, self.dimensions
        width = self.upper_bound - self.lower_bound
        self.nfev = 0

        x = self.lower_bound + self.rng.random((n, d)) * width
        f = self._evaluate(x)
        i_best = int(np.argmin(f))
        best_x, best_f = x[i_best].copy(), float(f[i_best])
        history = np.empty(self.max_iterations + 1)
        history[0] = best_f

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
            if self.verbose:
                print(f"generation {generation:5d}  best f = {best_f:.10g}  alpha = {alpha:.3g}")
            alpha *= self.theta

        self.positions, self.fitness = x, f
        return FireflyResult(best_x, best_f, history)

    # Name used by earlier versions of the README.
    doRun = run


def _main(argv: list[str] | None = None) -> None:
    from benchmarks import quadratic, rastrigin, sphere, styblinski_tang

    parser = argparse.ArgumentParser(description="Firefly Algorithm demo on standard test functions.")
    parser.add_argument("--seed", type=int, default=1, help="random seed (default 1)")
    parser.add_argument("--iterations", type=int, default=500, help="generations per run (default 500)")
    parser.add_argument("--verbose", action="store_true", help="print one line per generation")
    args = parser.parse_args(argv)

    cases = [
        # name, function, D, bounds, population, gamma, known minimum
        ("README quadratic", quadratic, 2, (-5, 5), 5, 0.01, -19 / 3),
        ("sphere", sphere, 10, (-5, 5), 20, 0.01, 0.0),
        ("Rastrigin", rastrigin, 2, (-5.12, 5.12), 20, 0.01, 0.0),
        ("Styblinski-Tang", styblinski_tang, 2, (-5, 5), 20, 0.01, -39.16616570377142 * 2),
    ]
    for name, func, dim, (lo, hi), n, gamma, f_star in cases:
        fa = FireflyAlgorithm(dim, lo, hi, n, 1.0, 1.0, gamma, 0.97, args.iterations, func,
                              seed=args.seed, verbose=args.verbose)
        best_x, best_f, _ = fa.run()
        coords = np.array2string(best_x, precision=4, max_line_width=200)
        print(f"{name:17s} D={dim:<2d} f = {best_f:.6g}  (known minimum {f_star:.6g})  x = {coords}")


if __name__ == "__main__":
    _main()
