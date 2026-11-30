"""Multi-objective cooperative bat search.

A Pareto-archive version of Yang's bat algorithm, with the two ideas that the
many-objective cooperative bat algorithm of Zhang and Hui (2019) adds to it:
bats share information through a communication topology, and an evolutionary
step works on the archive.  See README.md for what is and is not taken from
that paper.

Per iteration ``t`` (all objectives minimised, every bat ``i``):

1. pick a leader ``x*_i`` from the archive by a binary tournament on crowding
   distance (less crowded regions win; the extreme points of the archive
   have infinite crowding distance);
2. frequency  ``f_i = f_min + (f_max - f_min) * b``,  ``b ~ U(0, 1)``;
3. velocity   ``v_i = w v_i + f_i (x*_i - x_i) + c b' (mean of ring neighbours - x_i)``;
   candidate ``y_i = x_i + v_i``.  (Yang writes ``(x_i - x*) f_i`` with
   ``w = 1``; with that sign the distance to the leader grows geometrically.
   The attracting sign makes bats orbit the leader and ``w < 1`` damps the
   orbit);
4. local random walk: with probability ``1 - r_i`` the candidate is instead
   ``y_i = x*_i + eps * mean(A) * s * (ub - lb)``,  ``eps ~ U(-1, 1)^D``;
5. the bat moves to ``y_i`` when ``rand < A_i`` and ``y_i`` is not dominated
   by ``x_i``; then its loudness falls, ``A_i <- alpha A_i``, and its pulse
   rate rises, ``r_i = r0 (1 - exp(-gamma t))``;
6. every candidate is offered to the archive (non-dominated, capacity bounded
   by crowding-distance truncation);
7. optional evolutionary step: SBX crossover and polynomial mutation of
   archive members chosen by crowding tournament; children join the archive.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Callable

import numpy as np

from operators import binary_tournament, polynomial_mutation, sbx_crossover
from pareto import ParetoArchive, dominates

__all__ = ["MultiObjectiveBatSearch", "BatSearchResult"]


@dataclass
class BatSearchResult:
    """Outcome of :meth:`MultiObjectiveBatSearch.run`."""

    x: np.ndarray
    """Decision vectors of the final archive, shape ``(k, n_var)``."""
    f: np.ndarray
    """Their objective vectors, shape ``(k, n_obj)``; mutually non-dominated."""
    n_evaluations: int
    """Objective evaluations used (bats, initial population and offspring)."""
    mean_loudness: np.ndarray = field(repr=False)
    """Mean loudness of the swarm after each iteration."""
    mean_pulse_rate: np.ndarray = field(repr=False)
    """Mean pulse rate of the swarm after each iteration."""
    archive_size: np.ndarray = field(repr=False)
    """Archive size after each iteration."""


class MultiObjectiveBatSearch:
    """Minimise several objectives at once with a swarm of bats.

    Parameters
    ----------
    objective : callable
        ``objective(X)`` for ``X`` of shape ``(n, n_var)`` returning shape
        ``(n, n_obj)`` when ``vectorized=True`` (the default); otherwise
        ``objective(x)`` for one 1-D point returning ``n_obj`` values.
    lower, upper : array_like
        Box constraints, one value per variable (or scalars with ``n_var``).
    n_var : int, optional
        Number of variables when the bounds are scalars.
    n_bats : int
        Swarm size.
    archive_size : int
        Capacity of the external non-dominated archive.
    f_min, f_max : float
        Frequency range.
    inertia : float
        Velocity inertia ``w`` (Yang's original update has ``w = 1``).
    cooperation : float
        Weight ``c`` of the pull towards the mean position of each bat's two
        neighbours on a ring (the communication topology); 0 disables it.
    loudness : float
        Initial loudness ``A0`` (1 means the first improvement is always accepted).
    pulse_rate : float
        Final pulse rate ``r0`` in [0, 1]; pulse rates start at 0.
    alpha : float
        Loudness decay factor in (0, 1).
    gamma : float
        Pulse-rate growth constant (> 0).
    walk_scale : float
        Size ``s`` of the local random walk as a fraction of the box width.
    offspring : int
        Children produced by the evolutionary step per iteration (0 disables it).
    eta_c, eta_m : float
        Distribution indices of SBX crossover and polynomial mutation.
    seed : int, numpy.random.Generator or None
        Seeds the single random generator used for every draw.
    """

    def __init__(
        self,
        objective: Callable[[np.ndarray], np.ndarray],
        lower,
        upper,
        *,
        n_var: int | None = None,
        n_bats: int = 50,
        archive_size: int = 100,
        f_min: float = 0.0,
        f_max: float = 2.0,
        inertia: float = 0.7,
        cooperation: float = 0.5,
        loudness: float = 1.0,
        pulse_rate: float = 0.5,
        alpha: float = 0.9,
        gamma: float = 0.9,
        walk_scale: float = 0.1,
        offspring: int = 50,
        eta_c: float = 20.0,
        eta_m: float = 20.0,
        vectorized: bool = True,
        seed: int | np.random.Generator | None = None,
    ) -> None:
        lower = np.asarray(lower, dtype=float)
        upper = np.asarray(upper, dtype=float)
        if n_var is not None:
            lower = np.broadcast_to(lower, (n_var,)).copy()
            upper = np.broadcast_to(upper, (n_var,)).copy()
        lower, upper = np.atleast_1d(lower), np.atleast_1d(upper)
        if lower.ndim != 1 or lower.shape != upper.shape:
            raise ValueError("lower and upper must be 1-D and of equal length")
        if np.any(lower >= upper):
            raise ValueError("every lower bound must be smaller than its upper bound")
        if n_bats < 2 or archive_size < 2:
            raise ValueError("n_bats and archive_size must be at least 2")
        if not 0 < alpha < 1:
            raise ValueError("alpha must lie in (0, 1)")
        if gamma <= 0:
            raise ValueError("gamma must be positive")
        if not 0 <= pulse_rate <= 1:
            raise ValueError("pulse_rate must lie in [0, 1]")
        if f_max < f_min:
            raise ValueError("f_max must not be smaller than f_min")
        if offspring < 0:
            raise ValueError("offspring must be non-negative")

        self.objective = objective
        self.lower, self.upper = lower, upper
        self.n_var = lower.size
        self.n_bats = int(n_bats)
        self.archive_size = int(archive_size)
        self.f_min, self.f_max = float(f_min), float(f_max)
        self.inertia = float(inertia)
        self.cooperation = float(cooperation)
        self.loudness0 = float(loudness)
        self.pulse_rate0 = float(pulse_rate)
        self.alpha = float(alpha)
        self.gamma = float(gamma)
        self.walk_scale = float(walk_scale)
        self.offspring = int(offspring)
        self.eta_c, self.eta_m = float(eta_c), float(eta_m)
        self.vectorized = bool(vectorized)
        self.rng = np.random.default_rng(seed)
        self.n_evaluations = 0

        # Swarm state, filled by run().
        self.x = self.v = self.fx = None
        self.loudness = self.pulse_rate = None
        self.archive: ParetoArchive | None = None

    # -- helpers ---------------------------------------------------------------

    def _evaluate(self, x: np.ndarray) -> np.ndarray:
        if self.vectorized:
            f = np.asarray(self.objective(x.copy()), dtype=float)
        else:
            f = np.array([np.asarray(self.objective(row.copy()), dtype=float).ravel() for row in x])
        f = f.reshape(len(x), -1)
        self.n_evaluations += len(x)
        # A NaN objective is treated as +inf, i.e. dominated by any finite point.
        return np.where(np.isnan(f), np.inf, f)

    def _select_from_archive(self, k: int) -> np.ndarray:
        return binary_tournament(self.archive.crowding(), k, self.rng)

    # -- main loop ---------------------------------------------------------------

    def initialize(self) -> None:
        """Random positions in the box, zero velocities, an archive of the
        initial non-dominated bats, loudness ``A0`` and pulse rate 0."""
        n, d = self.n_bats, self.n_var
        self.n_evaluations = 0
        self.x = self.lower + self.rng.random((n, d)) * (self.upper - self.lower)
        self.v = np.zeros((n, d))
        self.fx = self._evaluate(self.x)
        self.loudness = np.full(n, self.loudness0)
        self.pulse_rate = np.zeros(n)
        self.archive = ParetoArchive(self.archive_size, d, self.fx.shape[1])
        self.archive.update(self.x, self.fx)

    def step(self, t: int) -> None:
        """One iteration (``t`` = 1, 2, ...) of bat moves and archive updates."""
        rng = self.rng
        n, d = self.n_bats, self.n_var
        width = self.upper - self.lower
        x, v = self.x, self.v

        leaders = self.archive.x[self._select_from_archive(n)]

        # Echolocation: frequency-tuned velocity towards the leader, plus the
        # cooperative pull towards the neighbours on the ring topology.
        freq = self.f_min + (self.f_max - self.f_min) * rng.random((n, 1))
        neighbours = 0.5 * (np.roll(x, 1, axis=0) + np.roll(x, -1, axis=0))
        v = (self.inertia * v + freq * (leaders - x)
             + self.cooperation * rng.random((n, 1)) * (neighbours - x))
        np.clip(v, -width, width, out=v)
        candidates = x + v

        # Local random walk around the leader, scaled by the mean loudness.
        walk = rng.random(n) > self.pulse_rate
        n_walk = int(np.count_nonzero(walk))
        eps = rng.uniform(-1.0, 1.0, (n_walk, d))
        candidates[walk] = leaders[walk] + eps * self.loudness.mean() * self.walk_scale * width

        clipped = (candidates < self.lower) | (candidates > self.upper)
        np.clip(candidates, self.lower, self.upper, out=candidates)
        v[clipped] = 0.0  # a bat that hits the wall loses that velocity component
        f_candidates = self._evaluate(candidates)

        # Accept with probability A_i, unless the old position dominates the new one.
        accept = (rng.random(n) < self.loudness) & ~dominates(self.fx, f_candidates)
        self.x = np.where(accept[:, None], candidates, x)
        self.fx = np.where(accept[:, None], f_candidates, self.fx)
        self.loudness[accept] *= self.alpha
        self.pulse_rate[accept] = self.pulse_rate0 * (1.0 - np.exp(-self.gamma * t))
        self.v = v

        self.archive.update(candidates, f_candidates)

        if self.offspring > 0:
            self._evolutionary_step()

    def _evolutionary_step(self) -> None:
        pairs = (self.offspring + 1) // 2
        parents = self.archive.x[self._select_from_archive(2 * pairs)]
        c1, c2 = sbx_crossover(parents[:pairs], parents[pairs:], self.lower, self.upper,
                               self.rng, eta=self.eta_c)
        children = np.vstack([c1, c2])[: self.offspring]
        children = polynomial_mutation(children, self.lower, self.upper, self.rng, eta=self.eta_m)
        self.archive.update(children, self._evaluate(children))

    def run(self, iterations: int = 200,
            callback: Callable[[int, "MultiObjectiveBatSearch"], None] | None = None
            ) -> BatSearchResult:
        """Initialise and run ``iterations`` iterations.

        ``callback(t, self)`` is called after every iteration, e.g. to record
        a convergence metric.
        """
        if iterations < 0:
            raise ValueError("iterations must be non-negative")
        self.initialize()
        loud, pulse, size = (np.empty(iterations) for _ in range(3))
        for t in range(1, iterations + 1):
            self.step(t)
            loud[t - 1] = self.loudness.mean()
            pulse[t - 1] = self.pulse_rate.mean()
            size[t - 1] = len(self.archive)
            if callback is not None:
                callback(t, self)
        return BatSearchResult(self.archive.x.copy(), self.archive.f.copy(),
                               self.n_evaluations, loud, pulse, size.astype(int))
