"""Many-objective cooperative bat search.

A Pareto-archive version of Yang's bat algorithm with the ideas of the many-objective cooperative
bat algorithm of Zhang and Hui (2019): several cooperating swarms of bats share one archive of
non-dominated solutions, and a balanceable fitness estimation (BFE, after Lin et al. 2018) decides
which archive members are kept and which ones the bats follow.  See README.md for what is and is
not taken from those papers.

Per iteration ``t`` (all objectives minimised):

1. every bat picks a leader from the archive: a binary tournament on the archive scores among the
   members that lie in the bat's swarm region (:mod:`Swarm`);
2. the bats make their echolocation moves and accept them with the loudness rule (:mod:`Bat`);
3. every candidate is offered to the archive (non-dominated; over-full archives are truncated by
   crowding distance or by BFE, :mod:`pareto`, :mod:`bfe`);
4. evolutionary step: SBX crossover and polynomial mutation of archive members chosen by tournament
   (:mod:`EA`); the children join the archive;
5. every ``migration_interval`` iterations the swarms hand elite bats to the next swarm.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass, field

import numpy as np

from Bat import BatParameters, Bats
from bfe import CONVERGENCE_KINDS, balance_at, normalise
from EA import offspring
from pareto import SELECTIONS, ParetoArchive
from Swarm import Swarms

__all__ = ["BatSearchResult", "MultiObjectiveBatSearch"]

MAX_BATS = 100_000
MAX_ARCHIVE = 20_000
MAX_OFFSPRING = 100_000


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
    best_f: np.ndarray = field(repr=False, default_factory=lambda: np.empty((0, 0)))
    """Best (smallest) value of every objective in the archive after each iteration, ``(T, n_obj)``."""
    mean_f: np.ndarray = field(repr=False, default_factory=lambda: np.empty((0, 0)))
    """Mean value of every objective over the bats after each iteration, ``(T, n_obj)``."""
    selection: str = "crowding"
    """The archive selection that was used (``"crowding"`` or ``"bfe"``)."""


class MultiObjectiveBatSearch:
    """Minimise several objectives at once with cooperating swarms of bats.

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
        Total number of bats.
    n_swarms : int
        Number of cooperating swarms the bats are divided into (1: a single swarm).
    archive_size : int
        Capacity of the external non-dominated archive.
    selection : {"auto", "crowding", "bfe"}
        How an over-full archive is truncated and how leaders are scored: NSGA-II crowding
        distance, or the balanceable fitness estimation.  ``"auto"`` uses crowding for up to three
        objectives and BFE for more.
    balance : float or (float, float)
        Weight of diversity against convergence in the BFE, ``beta`` in [0, 1]; a pair gives the
        values at the first and the last iteration (linear in between).
    convergence : {"sum", "norm"}
        Convergence part of the BFE: sum or Euclidean norm of the normalised objectives.
    migration_interval, migration_size : int
        Every ``migration_interval`` iterations (0: never) the ``migration_size`` best bats of
        each swarm overwrite the worst ones of the next swarm.
    f_min, f_max : float
        Frequency range.
    inertia : float
        Velocity inertia ``w`` (Yang's original update has ``w = 1``).
    cooperation : float
        Weight ``c`` of the pull towards the mean position of each bat's two
        neighbours on its swarm's ring (the communication topology); 0 disables it.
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
        n_swarms: int = 4,
        archive_size: int = 100,
        selection: str = "auto",
        balance: float | tuple[float, float] = (0.02, 0.2),
        convergence: str = "sum",
        niche: float = 4.0,
        migration_interval: int = 10,
        migration_size: int = 1,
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
        if not (np.all(np.isfinite(lower)) and np.all(np.isfinite(upper))):
            raise ValueError("bounds must be finite")
        if np.any(lower >= upper):
            raise ValueError("every lower bound must be smaller than its upper bound")
        if not 2 <= n_bats <= MAX_BATS or not 2 <= archive_size <= MAX_ARCHIVE:
            raise ValueError(f"n_bats must lie in 2..{MAX_BATS} and archive_size in 2..{MAX_ARCHIVE}")
        if not 0 <= offspring <= MAX_OFFSPRING:
            raise ValueError(f"offspring must lie in 0..{MAX_OFFSPRING}")
        if selection not in ("auto", *SELECTIONS):
            raise ValueError(f"selection must be 'auto' or one of {SELECTIONS}")
        if convergence not in CONVERGENCE_KINDS:
            raise ValueError(f"convergence must be one of {CONVERGENCE_KINDS}")
        pair = (float(balance), float(balance)) if np.isscalar(balance) else tuple(float(b) for b in balance)
        if len(pair) != 2 or not all(0.0 <= b <= 1.0 for b in pair):
            raise ValueError("balance must be a number or a pair of numbers in [0, 1]")
        if migration_interval < 0 or migration_size < 0:
            raise ValueError("migration_interval and migration_size must be non-negative")
        if not 1 <= n_swarms <= n_bats:
            raise ValueError("n_swarms must lie in 1..n_bats")

        self.objective = objective
        self.lower, self.upper = lower, upper
        self.n_var = lower.size
        self.n_bats = int(n_bats)
        self.n_swarms = int(n_swarms)
        self.archive_size = int(archive_size)
        self.selection = selection
        self.balance = (pair[0], pair[1])
        self.convergence = convergence
        self.niche = float(niche)
        self.migration_interval = int(migration_interval)
        self.migration_size = int(migration_size)
        self.parameters = BatParameters(f_min, f_max, inertia, cooperation, loudness, pulse_rate, alpha, gamma,
                                        walk_scale)
        self.offspring = int(offspring)
        self.eta_c, self.eta_m = float(eta_c), float(eta_m)
        self.vectorized = bool(vectorized)
        self.rng = np.random.default_rng(seed)
        self.n_evaluations = 0
        self.total_iterations = 200  # horizon of the balance schedule; run() sets it

        # Swarm state, filled by initialize().
        self._bats: Bats | None = None
        self._swarms: Swarms | None = None
        self._archive: ParetoArchive | None = None

    # -- state views (kept for code that inspects the swarm) --------------------------------

    @property
    def bats(self) -> Bats:
        if self._bats is None:
            raise RuntimeError("call initialize() or run() first")
        return self._bats

    @property
    def swarms(self) -> Swarms:
        if self._swarms is None:
            raise RuntimeError("call initialize() or run() first")
        return self._swarms

    @property
    def archive(self) -> ParetoArchive:
        if self._archive is None:
            raise RuntimeError("call initialize() or run() first")
        return self._archive

    @property
    def x(self) -> np.ndarray:
        return self.bats.x

    @property
    def v(self) -> np.ndarray:
        return self.bats.v

    @property
    def fx(self) -> np.ndarray:
        return self.bats.f

    @property
    def loudness(self) -> np.ndarray:
        return self.bats.loudness

    @property
    def pulse_rate(self) -> np.ndarray:
        return self.bats.pulse_rate

    # -- helpers ---------------------------------------------------------------------------

    def _evaluate(self, x: np.ndarray) -> np.ndarray:
        if self.vectorized:
            f = np.asarray(self.objective(x.copy()), dtype=float)
        else:
            f = np.array([np.asarray(self.objective(row.copy()), dtype=float).ravel() for row in x])
        f = f.reshape(len(x), -1)
        self.n_evaluations += len(x)
        # A NaN objective is treated as +inf, i.e. dominated by any finite point.
        return np.where(np.isnan(f), np.inf, f)

    def _resolved_selection(self, n_obj: int) -> str:
        return self.selection if self.selection != "auto" else ("crowding" if n_obj <= 3 else "bfe")

    def _set_balance(self, t: int) -> None:
        first, last = self.balance
        self.archive.balance = balance_at(t, self.total_iterations, first, last)

    # -- main loop ---------------------------------------------------------------------------

    def initialize(self) -> None:
        """Random positions in the box, zero velocities, an archive of the
        initial non-dominated bats, loudness ``A0`` and pulse rate 0."""
        n, d = self.n_bats, self.n_var
        self.n_evaluations = 0
        x = self.lower + self.rng.random((n, d)) * (self.upper - self.lower)
        f = self._evaluate(x)
        self._bats = Bats(x, f, self.parameters)
        self._swarms = Swarms(n, self.n_swarms, f.shape[1])
        self._archive = ParetoArchive(self.archive_size, d, f.shape[1], self._resolved_selection(f.shape[1]),
                                      self.balance[0], self.convergence, self.niche)
        self._archive.update(x, f)

    def _leaders(self) -> np.ndarray:
        return self.swarms.select_leaders(self.archive.x, self.archive.f, self.archive.scores(), self.rng)

    def step(self, t: int) -> None:
        """One iteration (``t`` = 1, 2, ...) of bat moves, archive updates and migration."""
        bats, rng = self.bats, self.rng
        self._set_balance(t - 1)
        leaders = self._leaders()
        mean_loudness = self.swarms.mean_per_swarm(bats.loudness)
        candidates, velocities = bats.propose(leaders, self.swarms.left, self.swarms.right, mean_loudness,
                                              self.lower, self.upper, rng)
        f_candidates = self._evaluate(candidates)
        bats.accept(candidates, velocities, f_candidates, t, rng)
        self._set_balance(t)
        self.archive.update(candidates, f_candidates)

        if self.offspring > 0:
            self._evolutionary_step()
        if self.migration_interval and self.n_swarms > 1 and t % self.migration_interval == 0:
            self.swarms.migrate(bats, self._bat_quality(), self.migration_size)

    def _bat_quality(self) -> np.ndarray:
        """Sum of the objectives of every bat, normalised with the ideal and nadir point of the
        archive (smaller is better); bats with an infinite objective rank last."""
        g = normalise(self.bats.f, self.archive.f.min(axis=0), self.archive.f.max(axis=0))
        return np.where(np.isfinite(g).all(axis=1), np.nan_to_num(g, posinf=0.0).sum(axis=1), np.inf)

    def _evolutionary_step(self) -> None:
        children = offspring(self.archive.x, self.archive.scores(), self.offspring, self.lower, self.upper,
                             self.rng, self.eta_c, self.eta_m)
        self.archive.update(children, self._evaluate(children))

    def run(self, iterations: int = 200,
            callback: Callable[[int, MultiObjectiveBatSearch], None] | None = None) -> BatSearchResult:
        """Initialise and run ``iterations`` iterations.

        ``callback(t, self)`` is called after every iteration, e.g. to record
        a convergence metric.
        """
        if iterations < 0:
            raise ValueError("iterations must be non-negative")
        self.total_iterations = max(int(iterations), 1)
        self.initialize()
        m = self.archive.f.shape[1]
        loud, pulse, size = (np.empty(iterations) for _ in range(3))
        best, mean = np.empty((iterations, m)), np.empty((iterations, m))
        for t in range(1, iterations + 1):
            self.step(t)
            loud[t - 1] = self.bats.loudness.mean()
            pulse[t - 1] = self.bats.pulse_rate.mean()
            size[t - 1] = len(self.archive)
            best[t - 1] = self.archive.f.min(axis=0)
            finite = np.isfinite(self.bats.f).all(axis=1)
            mean[t - 1] = self.bats.f[finite].mean(axis=0) if finite.any() else np.inf
            if callback is not None:
                callback(t, self)
        return BatSearchResult(self.archive.x.copy(), self.archive.f.copy(), self.n_evaluations, loud, pulse,
                               size.astype(int), best, mean, self.archive.selection)
