"""Pareto dominance, crowding distance, a bounded non-dominated archive and
convergence metrics.  All objectives are minimised.

Objective vectors are rows of a 2-D array ``F`` of shape ``(n_points, n_objectives)``.
"""

from __future__ import annotations

import numpy as np

from bfe import CONVERGENCE_KINDS, bfe_fitness, bfe_truncate

SELECTIONS = ("crowding", "bfe")

__all__ = [
    "ParetoArchive",
    "crowding_distance",
    "dominance_matrix",
    "dominates",
    "generational_distance",
    "hypervolume",
    "inverted_generational_distance",
    "nondominated_mask",
    "truncate_by_crowding",
]


def dominates(a, b) -> np.ndarray:
    """``a`` Pareto-dominates ``b``: no worse in every objective and better in one.

    Works row-wise on arrays of shape ``(..., m)`` and returns a boolean array.
    """
    a = np.asarray(a, dtype=float)
    b = np.asarray(b, dtype=float)
    return np.all(a <= b, axis=-1) & np.any(a < b, axis=-1)


def dominance_matrix(F) -> np.ndarray:
    """``D[i, j]`` is True when point ``i`` dominates point ``j``."""
    F = np.asarray(F, dtype=float)
    return dominates(F[:, None, :], F[None, :, :])


def nondominated_mask(F) -> np.ndarray:
    """True for the points that no other point dominates."""
    F = np.asarray(F, dtype=float)
    if len(F) == 0:
        return np.zeros(0, dtype=bool)
    return ~dominance_matrix(F).any(axis=0)


def crowding_distance(F) -> np.ndarray:
    """NSGA-II crowding distance of each point within the set ``F``.

    For every objective the points are sorted; each interior point adds the
    normalised gap between its two neighbours, ``(f[next] - f[prev]) / (max - min)``.
    The extreme points of every objective get ``inf``.  An objective whose
    values are all equal adds nothing (no division by zero).  The result is
    always non-negative.
    """
    F = np.asarray(F, dtype=float)
    n, m = F.shape
    distance = np.zeros(n)
    if n <= 2:
        distance[:] = np.inf
        return distance
    for k in range(m):
        order = np.argsort(F[:, k], kind="stable")
        values = F[order, k]
        span = values[-1] - values[0]
        distance[order[0]] = distance[order[-1]] = np.inf
        if span > 0:
            distance[order[1:-1]] += (values[2:] - values[:-2]) / span
    return distance


def truncate_by_crowding(F, size: int) -> np.ndarray:
    """Indices of ``size`` points of ``F`` kept by removing the most crowded
    point one at a time and recomputing the distances after each removal
    (this spreads the survivors more evenly than a single sort)."""
    F = np.asarray(F, dtype=float)
    keep = np.arange(len(F))
    while len(keep) > size:
        cd = crowding_distance(F[keep])
        keep = np.delete(keep, int(np.argmin(cd)))
    return keep


def _min_distances(from_points, to_points) -> np.ndarray:
    a = np.asarray(from_points, dtype=float)
    b = np.asarray(to_points, dtype=float)
    diff = a[:, None, :] - b[None, :, :]
    return np.sqrt(np.einsum("ijk,ijk->ij", diff, diff)).min(axis=1)


def generational_distance(F, reference) -> float:
    """GD: mean Euclidean distance from each obtained point to the nearest
    point of a sampled true front ``reference`` (measures convergence)."""
    return float(_min_distances(F, reference).mean())


def inverted_generational_distance(F, reference) -> float:
    """IGD: mean distance from each reference-front point to the nearest
    obtained point (measures convergence and coverage of the whole front)."""
    return float(_min_distances(reference, F).mean())


def _hv_2d(F: np.ndarray, ref: np.ndarray) -> float:
    order = np.argsort(F[:, 0])
    F = F[order]
    volume, best_f2 = 0.0, ref[1]
    for f1, f2 in F:
        if f2 < best_f2:
            volume += (ref[0] - f1) * (best_f2 - f2)
            best_f2 = f2
    return float(volume)


def _hv_3d(F: np.ndarray, ref: np.ndarray) -> float:
    order = np.argsort(F[:, 2])
    F = F[order]
    volume = 0.0
    for i in range(len(F)):
        z_next = F[i + 1, 2] if i + 1 < len(F) else ref[2]
        if z_next > F[i, 2]:
            volume += _hv_2d(F[: i + 1, :2], ref[:2]) * (z_next - F[i, 2])
    return float(volume)


def hypervolume(F, reference, n_samples: int = 200_000, seed: int = 0) -> float:
    """Hypervolume of the region dominated by the rows of ``F`` and bounded by ``reference``
    (all objectives minimised).  Points that do not dominate the reference point are ignored.

    Exact for two and three objectives (sweep); for more objectives a Monte Carlo estimate with
    ``n_samples`` uniform points of the box between the ideal point of ``F`` and ``reference``
    (a fixed ``seed`` makes it reproducible; the standard error is about
    ``HV * sqrt((1 - p) / (p * n_samples))`` for the dominated fraction ``p``).
    """
    F = np.asarray(F, dtype=float)
    ref = np.asarray(reference, dtype=float)
    if F.ndim != 2 or F.shape[1] != ref.size:
        raise ValueError("F must have one column per entry of reference")
    F = F[np.all(ref > F, axis=1)]
    if len(F) == 0:
        return 0.0
    F = F[nondominated_mask(F)]
    m = F.shape[1]
    if m == 1:
        return float(ref[0] - F[:, 0].min())
    if m == 2:
        return _hv_2d(F, ref)
    if m == 3:
        return _hv_3d(F, ref)
    low = F.min(axis=0)
    box = float(np.prod(ref - low))
    rng = np.random.default_rng(seed)
    hits = 0
    for start in range(0, n_samples, 20_000):
        count = min(20_000, n_samples - start)
        points = low + rng.random((count, m)) * (ref - low)
        dominated = np.zeros(count, dtype=bool)
        for row in F:
            dominated |= np.all(points >= row, axis=1)
        hits += int(dominated.sum())
    return box * hits / n_samples


class ParetoArchive:
    """External archive of mutually non-dominated solutions.

    ``update`` merges new solutions, drops every dominated point and exact
    objective-space duplicates, and, when more than ``capacity`` remain, removes points until
    ``capacity`` are left.  ``selection`` decides which: ``"crowding"`` removes the most crowded
    point one at a time (NSGA-II crowding distance, recomputed after each removal); ``"bfe"``
    removes the point with the worst balanceable fitness estimate (see :mod:`bfe`), with the
    diversity weight ``balance`` (settable between updates) and the convergence measure
    ``convergence``.
    """

    def __init__(self, capacity: int, n_var: int, n_obj: int, selection: str = "crowding",
                 balance: float = 0.5, convergence: str = "sum", niche: float = 0.0) -> None:
        if capacity < 1:
            raise ValueError("archive capacity must be at least 1")
        if selection not in SELECTIONS:
            raise ValueError(f"selection must be one of {SELECTIONS}")
        if not 0.0 <= balance <= 1.0:
            raise ValueError("balance must lie in [0, 1]")
        if convergence not in CONVERGENCE_KINDS:
            raise ValueError(f"convergence must be one of {CONVERGENCE_KINDS}")
        self.capacity = int(capacity)
        self.selection = selection
        self.balance = float(balance)
        self.convergence = convergence
        self.niche = float(niche)
        self.x = np.empty((0, n_var))
        self.f = np.empty((0, n_obj))

    def __len__(self) -> int:
        return len(self.f)

    def update(self, x_new, f_new) -> None:
        x = np.vstack([self.x, np.asarray(x_new, dtype=float)])
        f = np.vstack([self.f, np.asarray(f_new, dtype=float)])
        # Drop exact duplicates in objective space (keep the first occurrence).
        _, first = np.unique(f, axis=0, return_index=True)
        first.sort()
        x, f = x[first], f[first]
        keep = nondominated_mask(f)
        x, f = x[keep], f[keep]
        if len(f) > self.capacity:
            if self.selection == "bfe":
                keep = bfe_truncate(f, self.capacity, self.balance, self.convergence, niche=self.niche)
            else:
                keep = truncate_by_crowding(f, self.capacity)
            x, f = x[keep], f[keep]
        self.x, self.f = x, f

    def crowding(self) -> np.ndarray:
        return crowding_distance(self.f)

    def scores(self) -> np.ndarray:
        """Leader-selection scores of the members (larger is better): the crowding distance, or
        the negated balanceable fitness estimate."""
        if self.selection == "bfe":
            return -bfe_fitness(self.f, self.balance, self.convergence, niche=self.niche)
        return self.crowding()
