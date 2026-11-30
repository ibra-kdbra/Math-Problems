"""Pareto dominance, crowding distance, a bounded non-dominated archive and
convergence metrics.  All objectives are minimised.

Objective vectors are rows of a 2-D array ``F`` of shape ``(n_points, n_objectives)``.
"""

from __future__ import annotations

import numpy as np

__all__ = [
    "dominates",
    "dominance_matrix",
    "nondominated_mask",
    "crowding_distance",
    "truncate_by_crowding",
    "generational_distance",
    "inverted_generational_distance",
    "ParetoArchive",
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


class ParetoArchive:
    """External archive of mutually non-dominated solutions.

    ``update`` merges new solutions, drops every dominated point and exact
    objective-space duplicates, and, when more than ``capacity`` remain,
    removes the most crowded points (iterative crowding-distance truncation).
    """

    def __init__(self, capacity: int, n_var: int, n_obj: int) -> None:
        if capacity < 1:
            raise ValueError("archive capacity must be at least 1")
        self.capacity = int(capacity)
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
            keep = truncate_by_crowding(f, self.capacity)
            x, f = x[keep], f[keep]
        self.x, self.f = x, f

    def crowding(self) -> np.ndarray:
        return crowding_distance(self.f)
