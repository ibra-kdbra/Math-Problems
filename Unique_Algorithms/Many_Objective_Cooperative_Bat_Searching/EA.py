"""Evolutionary-algorithm building blocks used by the evolutionary step of the bat search.

* simulated binary crossover (SBX, Deb and Agrawal 1995),
* polynomial mutation (Deb and Goyal 1996),
* binary tournament selection,
* :func:`offspring`: tournament selection, SBX and mutation in one call.

All take an explicit ``numpy.random.Generator``.
"""

from __future__ import annotations

import numpy as np

__all__ = ["binary_tournament", "offspring", "polynomial_mutation", "sbx_crossover", "sbx_spread_factor"]


def sbx_spread_factor(u, eta: float) -> np.ndarray:
    """Spread factor ``beta`` of SBX for uniform draws ``u`` in [0, 1).

    beta = (2u)^(1/(eta+1))             if u <= 1/2
    beta = (1/(2(1-u)))^(1/(eta+1))     otherwise

    Its density mimics single-point binary crossover: half of the children lie
    between the parents (beta < 1), half outside, and a larger distribution
    index ``eta`` keeps children closer to their parents.
    """
    u = np.asarray(u, dtype=float)
    power = 1.0 / (eta + 1.0)
    return np.where(u <= 0.5, (2.0 * u) ** power, (1.0 / (2.0 * (1.0 - u))) ** power)


def sbx_crossover(parent1, parent2, lower, upper, rng: np.random.Generator,
                  eta: float = 20.0, gene_probability: float = 0.5):
    """Recombine two parent arrays (shape ``(k, D)`` or ``(D,)``) into two children.

    Each gene is crossed with probability ``gene_probability`` (otherwise the
    parents' values are copied):

        c1 = ((1 + beta) p1 + (1 - beta) p2) / 2
        c2 = ((1 - beta) p1 + (1 + beta) p2) / 2

    so ``c1 + c2 = p1 + p2`` and ``|c1 - c2| = beta |p1 - p2|``.  Children are
    clipped to ``[lower, upper]``.
    """
    p1 = np.asarray(parent1, dtype=float)
    p2 = np.asarray(parent2, dtype=float)
    beta = sbx_spread_factor(rng.random(p1.shape), eta)
    cross = rng.random(p1.shape) < gene_probability
    beta = np.where(cross, beta, 1.0)  # beta = 1 copies the parents unchanged
    c1 = 0.5 * ((1.0 + beta) * p1 + (1.0 - beta) * p2)
    c2 = 0.5 * ((1.0 - beta) * p1 + (1.0 + beta) * p2)
    return np.clip(c1, lower, upper), np.clip(c2, lower, upper)


def polynomial_mutation(x, lower, upper, rng: np.random.Generator,
                        eta: float = 20.0, gene_probability: float | None = None):
    """Perturb each gene with probability ``gene_probability`` (default ``1/D``).

    delta = (2u)^(1/(eta+1)) - 1              if u < 1/2
    delta = 1 - (2(1-u))^(1/(eta+1))          otherwise
    x'    = x + delta (upper - lower),         clipped to the box

    ``delta`` lies in (-1, 1) and is concentrated near 0 for large ``eta``.
    """
    x = np.asarray(x, dtype=float)
    lower = np.broadcast_to(np.asarray(lower, dtype=float), x.shape)
    upper = np.broadcast_to(np.asarray(upper, dtype=float), x.shape)
    if gene_probability is None:
        gene_probability = 1.0 / x.shape[-1]
    u = rng.random(x.shape)
    power = 1.0 / (eta + 1.0)
    delta = np.where(u < 0.5, (2.0 * u) ** power - 1.0, 1.0 - (2.0 * (1.0 - u)) ** power)
    mutate = rng.random(x.shape) < gene_probability
    return np.clip(np.where(mutate, x + delta * (upper - lower), x), lower, upper)


def binary_tournament(scores, k: int, rng: np.random.Generator) -> np.ndarray:
    """Indices of ``k`` winners of binary tournaments: two different
    individuals drawn uniformly from *all* ``n`` (every index can be drawn),
    the one with the larger score wins, ties are broken at random."""
    scores = np.asarray(scores, dtype=float)
    n = len(scores)
    if n == 1:
        return np.zeros(k, dtype=int)
    a = rng.integers(n, size=k)
    b = (a + rng.integers(1, n, size=k)) % n  # b != a
    a_wins = (scores[a] > scores[b]) | ((scores[a] == scores[b]) & (rng.random(k) < 0.5))
    return np.where(a_wins, a, b)


def offspring(parent_pool, scores, count: int, lower, upper, rng: np.random.Generator,
              eta_c: float = 20.0, eta_m: float = 20.0) -> np.ndarray:
    """``count`` children of ``parent_pool`` (shape ``(n, D)``): parents come from binary
    tournaments on ``scores`` (larger wins), pairs are recombined with SBX and every child is
    mutated with polynomial mutation.  Children lie in ``[lower, upper]``."""
    pool = np.asarray(parent_pool, dtype=float)
    pairs = (count + 1) // 2
    chosen = pool[binary_tournament(scores, 2 * pairs, rng)]
    c1, c2 = sbx_crossover(chosen[:pairs], chosen[pairs:], lower, upper, rng, eta=eta_c)
    children = np.vstack([c1, c2])[:count]
    return polynomial_mutation(children, lower, upper, rng, eta=eta_m)
