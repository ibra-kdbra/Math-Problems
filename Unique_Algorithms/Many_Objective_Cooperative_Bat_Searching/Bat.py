"""The bats: state and the echolocation moves, vectorised over all bats.

Bat ``i`` has a position ``x_i``, velocity ``v_i``, loudness ``A_i`` (starts at ``A0``) and
pulse rate ``r_i`` (starts at 0).  In iteration ``t`` it proposes a candidate:

    f_i = f_min + (f_max - f_min) b,                       b ~ U(0, 1)
    v_i <- w v_i + f_i (x*_i - x_i) + c b' (mean(x_left, x_right) - x_i),   y_i = x_i + v_i

where ``x*_i`` is its leader (an archive member) and the last term pulls it towards the mean of
its two neighbours on the communication ring of its swarm (the cooperation).  With probability
``1 - r_i`` the candidate is instead a local random walk around the leader,

    y_i = x*_i + eps * mean(A) * s * (ub - lb),            eps ~ U(-1, 1)^D,

and it is accepted when ``rand < A_i`` and the old position does not dominate it; on acceptance

    A_i <- alpha A_i,        r_i = r0 (1 - exp(-gamma t)).

Yang writes the velocity term as ``(x_i - x*) f_i`` with ``w = 1``; with that sign the distance to
the leader grows geometrically, so the attracting sign and an inertia ``w < 1`` are used.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from pareto import dominates

__all__ = ["BatParameters", "Bats"]


@dataclass(frozen=True)
class BatParameters:
    """The tunable constants of the bat dynamics (see the optimiser's docstring)."""

    f_min: float = 0.0
    f_max: float = 2.0
    inertia: float = 0.7
    cooperation: float = 0.5
    loudness: float = 1.0
    pulse_rate: float = 0.5
    alpha: float = 0.9
    gamma: float = 0.9
    walk_scale: float = 0.1

    def __post_init__(self) -> None:
        if not 0 < self.alpha < 1:
            raise ValueError("alpha must lie in (0, 1)")
        if self.gamma <= 0:
            raise ValueError("gamma must be positive")
        if not 0 <= self.pulse_rate <= 1:
            raise ValueError("pulse_rate must lie in [0, 1]")
        if self.f_max < self.f_min:
            raise ValueError("f_max must not be smaller than f_min")
        if self.loudness <= 0:
            raise ValueError("loudness must be positive")
        if self.walk_scale < 0 or self.cooperation < 0:
            raise ValueError("walk_scale and cooperation must be non-negative")


class Bats:
    """Positions, velocities, objective values, loudness and pulse rate of all bats."""

    def __init__(self, x: np.ndarray, f: np.ndarray, parameters: BatParameters) -> None:
        self.parameters = parameters
        self.x = np.asarray(x, dtype=float).copy()
        self.v = np.zeros_like(self.x)
        self.f = np.asarray(f, dtype=float).copy()
        self.loudness = np.full(len(self.x), parameters.loudness)
        self.pulse_rate = np.zeros(len(self.x))

    def __len__(self) -> int:
        return len(self.x)

    def propose(self, leaders: np.ndarray, left: np.ndarray, right: np.ndarray, mean_loudness: np.ndarray,
                lower: np.ndarray, upper: np.ndarray, rng: np.random.Generator):
        """Candidate positions of every bat and their velocities.

        ``left`` and ``right`` are the indices of each bat's ring neighbours and
        ``mean_loudness`` the loudness ``mean(A)`` that scales each bat's random walk (per swarm).
        Returns ``(candidates, velocities)``; candidates are clipped to the box and a bat that hits
        the wall loses that velocity component.
        """
        p = self.parameters
        n, d = self.x.shape
        width = upper - lower
        freq = p.f_min + (p.f_max - p.f_min) * rng.random((n, 1))
        neighbours = 0.5 * (self.x[left] + self.x[right])
        v = (p.inertia * self.v + freq * (leaders - self.x)
             + p.cooperation * rng.random((n, 1)) * (neighbours - self.x))
        np.clip(v, -width, width, out=v)
        candidates = self.x + v

        walk = rng.random(n) > self.pulse_rate
        eps = rng.uniform(-1.0, 1.0, (int(np.count_nonzero(walk)), d))
        candidates[walk] = leaders[walk] + eps * (mean_loudness[walk, None] * p.walk_scale * width)

        outside = (candidates < lower) | (candidates > upper)
        np.clip(candidates, lower, upper, out=candidates)
        v[outside] = 0.0
        return candidates, v

    def accept(self, candidates: np.ndarray, velocities: np.ndarray, f_candidates: np.ndarray, t: int,
               rng: np.random.Generator) -> np.ndarray:
        """Move the bats that accept their candidate; returns the acceptance mask."""
        p = self.parameters
        accept = (rng.random(len(self)) < self.loudness) & ~dominates(self.f, f_candidates)
        self.x = np.where(accept[:, None], candidates, self.x)
        self.f = np.where(accept[:, None], f_candidates, self.f)
        self.loudness[accept] *= p.alpha
        self.pulse_rate[accept] = p.pulse_rate * (1.0 - np.exp(-p.gamma * t))
        self.v = velocities
        return accept
