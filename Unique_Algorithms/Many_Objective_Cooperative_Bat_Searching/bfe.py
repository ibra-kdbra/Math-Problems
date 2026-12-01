"""Balanceable fitness estimation (BFE) for many-objective archives.

With more than three objectives almost every point of a population is
non-dominated, and a secondary criterion such as the crowding distance (which
only measures how far apart neighbours are) has no pressure towards the Pareto
front.  Lin et al. (IEEE TEVC 22(1), 2018) therefore estimate the fitness of a
solution from two parts that can be weighted against each other: a
*convergence* part and a *diversity* part.  The same estimate drives the two
decisions of the many-objective bat search of Zhang and Hui (Applied Soft
Computing 77, 2019): which members of an over-full archive to discard, and which
archive members the bats follow.

This module computes the estimate as follows (all objectives minimised).  The
objective vectors of the set are normalised with its ideal point ``z*`` and its
nadir point ``z^nad``,

    g_k(x) = (f_k(x) - z*_k) / (z^nad_k - z*_k),

then every solution ``i`` gets

* convergence  ``c_i``: the sum of its normalised objectives (``kind="sum"``)
  or their Euclidean norm (``kind="norm"``), rescaled to ``[0, 1]``; small is good;
* diversity    ``a_i``: the smallest angle between ``g(i)`` and ``g(j)`` over the other
  solutions ``j``, divided by its largest value in the set; large is good.  An
  angle measures how differently two solutions trade the objectives off and is
  insensitive to their distance from the ideal point, so it does not mix the two
  qualities up the way a distance would;

and the estimated fitness (smaller is better) is

    F_i = (1 - beta) c_i + beta (1 - a_i),         beta in [0, 1],

where the balance ``beta`` weights diversity against convergence (0 ranks by
convergence only, 1 by diversity only).  The search varies ``beta`` over the run
(:func:`balance_at`): convergence first, spread later.

The exact formulas of the papers are not reproduced here (see README.md).
"""

from __future__ import annotations

import numpy as np

__all__ = [
    "CONVERGENCE_KINDS",
    "balance_at",
    "bfe_fitness",
    "bfe_truncate",
    "convergence_scores",
    "local_convergence",
    "min_angles",
    "normalise",
    "pairwise_angles",
]

CONVERGENCE_KINDS = ("sum", "norm")
_EPS = 1e-12


def normalise(F, ideal=None, nadir=None) -> np.ndarray:
    """``(F - ideal) / (nadir - ideal)`` per objective; the ideal and nadir points default to the
    column minima and maxima of ``F``.  An objective without spread maps to 0."""
    F = np.asarray(F, dtype=float)
    ideal = F.min(axis=0) if ideal is None else np.asarray(ideal, dtype=float)
    nadir = F.max(axis=0) if nadir is None else np.asarray(nadir, dtype=float)
    span = nadir - ideal
    span = np.where(span > _EPS, span, 1.0)
    return (F - ideal) / span


def convergence_scores(Fn, kind: str = "sum") -> np.ndarray:
    """Convergence part ``c`` of the estimate for normalised objectives ``Fn``, scaled to [0, 1]
    (0: closest to the ideal point)."""
    if kind not in CONVERGENCE_KINDS:
        raise ValueError(f"kind must be one of {CONVERGENCE_KINDS}")
    Fn = np.asarray(Fn, dtype=float)
    raw = Fn.sum(axis=1) if kind == "sum" else np.linalg.norm(Fn, axis=1)
    low, high = raw.min(), raw.max()
    return (raw - low) / (high - low) if high - low > _EPS else np.zeros(len(raw))


def pairwise_angles(Fn) -> np.ndarray:
    """Matrix of angles (radians) between the rows of ``Fn``; the diagonal is ``inf``.

    A row of zeros (a point at the ideal point) has no direction and is treated as being at
    ``pi / 2`` from every other row.
    """
    Fn = np.asarray(Fn, dtype=float)
    norms = np.linalg.norm(Fn, axis=1)
    safe = np.where(norms > _EPS, norms, 1.0)
    cos = np.clip((Fn @ Fn.T) / np.outer(safe, safe), -1.0, 1.0)
    zero = norms <= _EPS
    cos[zero, :] = 0.0
    cos[:, zero] = 0.0
    angles = np.arccos(cos)
    np.fill_diagonal(angles, np.inf)
    return angles


def min_angles(Fn) -> np.ndarray:
    """Per row, the smallest angle to any other row (``inf`` for a single row)."""
    Fn = np.asarray(Fn, dtype=float)
    if len(Fn) < 2:
        return np.full(len(Fn), np.inf)
    return pairwise_angles(Fn).min(axis=1)


def local_convergence(c: np.ndarray, angles: np.ndarray, niche: float) -> np.ndarray:
    """Convergence of every solution *relative to its niche*, rescaled to [0, 1].

    The niche of ``i`` is every solution within ``niche`` times the median nearest-neighbour angle
    of the set; ``c_i`` minus the best (smallest) ``c`` in the niche is 0 for the best solution of a
    niche and positive for solutions that a neighbour in a similar direction beats.  Unlike the raw
    ``c`` it does not favour the middle of the front over its corners.  ``niche = 0`` returns ``c``.
    """
    if niche <= 0 or len(c) < 2:
        return c
    nearest = angles.min(axis=1)
    radius = niche * float(np.median(nearest[np.isfinite(nearest)])) if np.isfinite(nearest).any() else 0.0
    near = angles <= max(radius, _EPS)
    near[np.diag_indices(len(c))] = True
    local_best = np.where(near, c[None, :], np.inf).min(axis=1)
    r = c - local_best
    top = r.max()
    return r / top if top > _EPS else np.zeros(len(c))


def _diversity(angles: np.ndarray) -> np.ndarray:
    """Diversity part ``a`` in [0, 1] from the nearest-neighbour angles (1: most isolated)."""
    finite = np.isfinite(angles)
    if not finite.any():
        return np.ones(len(angles))
    top = angles[finite].max()
    if top <= _EPS:
        return np.zeros(len(angles))
    return np.where(finite, angles / top, 1.0)


def bfe_fitness(F, balance: float = 0.5, kind: str = "sum", ideal=None, nadir=None,
                niche: float = 0.0) -> np.ndarray:
    """Estimated fitness ``F_i = (1 - beta) c_i + beta (1 - a_i)`` of every row of ``F``
    (smaller is better); ``balance`` is ``beta``."""
    if not 0.0 <= balance <= 1.0:
        raise ValueError("balance must lie in [0, 1]")
    F = np.asarray(F, dtype=float)
    if len(F) == 0:
        return np.zeros(0)
    Fn = normalise(F, ideal, nadir)
    c = convergence_scores(Fn, kind)
    if len(F) < 2:
        return (1.0 - balance) * c
    angles = pairwise_angles(Fn)
    c = local_convergence(c, angles, niche)
    a = _diversity(angles.min(axis=1))
    return (1.0 - balance) * c + balance * (1.0 - a)


def bfe_truncate(F, size: int, balance: float = 0.5, kind: str = "sum",
                 protect_extremes: bool = True, niche: float = 0.0) -> np.ndarray:
    """Indices (ascending) of ``size`` rows of ``F`` kept by repeatedly removing the row with the
    worst estimated fitness; the diversity part is updated after every removal.

    The set is normalised once.  The row with the smallest value of each objective is never
    removed when ``protect_extremes`` is true (and ``size`` is at least the number of
    objectives), so the extent of the front is kept.
    """
    if not 0.0 <= balance <= 1.0:
        raise ValueError("balance must lie in [0, 1]")
    F = np.asarray(F, dtype=float)
    n = len(F)
    if size >= n:
        return np.arange(n)
    if size < 1:
        raise ValueError("size must be at least 1")
    Fn = normalise(F)
    c = convergence_scores(Fn, kind)
    angles = pairwise_angles(Fn)
    c = local_convergence(c, angles, niche)
    active = np.ones(n, dtype=bool)
    nearest = angles.argmin(axis=1)
    nearest_angle = angles[np.arange(n), nearest]
    protected = np.zeros(n, dtype=bool)
    if protect_extremes and size >= F.shape[1]:
        protected[np.argmin(F, axis=0)] = True
    for _ in range(n - size):
        a = _diversity(np.where(active, nearest_angle, 0.0))  # inactive rows are masked below
        score = (1.0 - balance) * c + balance * (1.0 - a)
        score[~active | protected] = -np.inf
        if not np.isfinite(score).any():  # everything left is protected
            score[active & ~protected] = -np.inf
            candidates = np.flatnonzero(active)
            worst = int(candidates[np.argmax((1.0 - balance) * c[candidates])])
        else:
            worst = int(np.argmax(score))
        active[worst] = False
        angles[:, worst] = np.inf
        stale = np.flatnonzero(active & (nearest == worst))
        if len(stale):
            nearest[stale] = angles[stale].argmin(axis=1)
            nearest_angle[stale] = angles[stale, nearest[stale]]
    return np.flatnonzero(active)


def balance_at(t: int, total: int, start: float = 0.2, end: float = 0.6) -> float:
    """Balance ``beta`` after ``t`` of ``total`` iterations: linear from ``start`` to ``end``."""
    if total <= 0:
        return float(end)
    fraction = min(max(t / total, 0.0), 1.0)
    return float(start + (end - start) * fraction)
