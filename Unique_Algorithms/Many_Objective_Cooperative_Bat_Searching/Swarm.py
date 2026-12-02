"""Cooperating swarms.

The bats are split into ``n_swarms`` swarms.  Each swarm

* has its own *communication ring* (the cooperation term of :mod:`Bat` pulls a bat towards the
  mean of its two neighbours in the same swarm),
* is given a *region* of the objective space, marked by a weight direction: the swarm follows
  leaders from the part of the archive that lies closest (in angle) to its direction, so different
  swarms explore different parts of the front at the same time; a swarm whose region holds no
  archive member follows the whole archive,
* exchanges elite bats with the next swarm on a *migration ring* every few iterations.

All swarms share one archive, which is the cooperation through the common non-dominated set.
With ``n_swarms = 1`` this reduces to a single ring of bats following the whole archive.
"""

from __future__ import annotations

from itertools import combinations
from math import comb

import numpy as np

from bfe import normalise
from EA import binary_tournament

__all__ = ["Swarms", "region_weights"]

MAX_SWARMS = 256


def _simplex_lattice(n_obj: int, divisions: int) -> np.ndarray:
    points = []
    for bars in combinations(range(divisions + n_obj - 1), n_obj - 1):
        edges = (-1, *bars, divisions + n_obj - 1)
        points.append([edges[i + 1] - edges[i] - 1 for i in range(n_obj)])
    return np.array(points, dtype=float) / divisions


def region_weights(n_swarms: int, n_obj: int) -> np.ndarray:
    """``n_swarms`` unit directions spread over the positive orthant of ``n_obj`` objectives:
    farthest-point sampling over a simplex lattice, starting from the diagonal direction."""
    if n_swarms == 1:
        return np.full((1, n_obj), 1.0 / np.sqrt(n_obj))
    divisions = 1
    while comb(divisions + n_obj - 1, n_obj - 1) < 20 * n_swarms and divisions < 60:
        divisions += 1
    pool = _simplex_lattice(n_obj, divisions)
    pool /= np.linalg.norm(pool, axis=1, keepdims=True)
    diagonal = np.full(n_obj, 1.0 / np.sqrt(n_obj))
    pool = np.vstack([diagonal, pool])
    chosen = [0]
    nearest = pool @ diagonal
    while len(chosen) < n_swarms:
        nxt = int(np.argmin(nearest))
        chosen.append(nxt)
        nearest = np.maximum(nearest, pool @ pool[nxt])
    return pool[chosen]


class Swarms:
    """Membership, rings, regions and leader selection of the cooperating swarms."""

    def __init__(self, n_bats: int, n_swarms: int, n_obj: int) -> None:
        if not 1 <= n_swarms <= min(n_bats, MAX_SWARMS):
            raise ValueError(f"n_swarms must lie in 1..min(n_bats, {MAX_SWARMS})")
        self.n_bats, self.n_swarms = n_bats, n_swarms
        self.members = [m for m in np.array_split(np.arange(n_bats), n_swarms)]
        self.swarm_of = np.empty(n_bats, dtype=int)
        self.left = np.empty(n_bats, dtype=int)
        self.right = np.empty(n_bats, dtype=int)
        for s, idx in enumerate(self.members):
            self.swarm_of[idx] = s
            self.left[idx] = np.roll(idx, 1)
            self.right[idx] = np.roll(idx, -1)
        self.weights = region_weights(n_swarms, n_obj)

    def mean_per_swarm(self, values: np.ndarray) -> np.ndarray:
        """Per bat, the mean of ``values`` over the bat's swarm."""
        sums = np.bincount(self.swarm_of, weights=values, minlength=self.n_swarms)
        counts = np.bincount(self.swarm_of, minlength=self.n_swarms)
        return (sums / counts)[self.swarm_of]

    def regions(self, archive_f: np.ndarray) -> np.ndarray:
        """Swarm (region) of every archive member: the weight direction at the smallest angle to its
        normalised objective vector."""
        if self.n_swarms == 1:
            return np.zeros(len(archive_f), dtype=int)
        g = normalise(archive_f)
        norms = np.linalg.norm(g, axis=1, keepdims=True)
        direction = np.where(norms > 1e-12, g / np.where(norms > 1e-12, norms, 1.0), 1.0 / np.sqrt(g.shape[1]))
        return np.argmax(direction @ self.weights.T, axis=1)

    def select_leaders(self, archive_x: np.ndarray, archive_f: np.ndarray, scores: np.ndarray,
                       rng: np.random.Generator) -> np.ndarray:
        """A leader position for every bat: binary tournaments on ``scores`` (larger wins) among the
        archive members of the bat's region (all members if the region is empty)."""
        region = self.regions(archive_f)
        everyone = np.arange(len(archive_f))
        leaders = np.empty((self.n_bats, archive_x.shape[1]))
        for s, idx in enumerate(self.members):
            pool = np.flatnonzero(region == s)
            if len(pool) == 0:
                pool = everyone
            winners = binary_tournament(scores[pool], len(idx), rng)
            leaders[idx] = archive_x[pool[winners]]
        return leaders

    def migrate(self, bats, quality: np.ndarray, count: int = 1) -> int:
        """Ring migration: the ``count`` best bats of swarm ``s`` (smallest ``quality``) overwrite the
        ``count`` worst bats of swarm ``s + 1``; returns the number of bats copied."""
        if self.n_swarms < 2:
            return 0
        copied = 0
        elites = []
        for idx in self.members:
            k = min(count, len(idx) - 1)
            elites.append(idx[np.argsort(quality[idx])[:k]] if k > 0 else idx[:0])
        moves = []
        for s in range(self.n_swarms):
            source = elites[s]
            target_swarm = self.members[(s + 1) % self.n_swarms]
            k = min(len(source), len(target_swarm) - 1)
            if k > 0:
                worst = target_swarm[np.argsort(quality[target_swarm])[::-1][:k]]
                moves.append((worst, bats.x[source[:k]].copy(), bats.f[source[:k]].copy()))
        for worst, x, f in moves:  # applied after all copies were taken, so swarms swap simultaneously
            bats.x[worst], bats.f[worst], bats.v[worst] = x, f, 0.0
            copied += len(worst)
        return copied
