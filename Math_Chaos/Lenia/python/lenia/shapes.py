"""The two shape families of the model: radial kernel profiles and growth maps.

A *kernel core* is a bump on the unit interval: it is 0 at r = 0 and r = 1 and reaches 1 at
r = 1/2. A kernel *shell* stacks several cores side by side, one per ring, each scaled by its
peak height. A *growth map* turns the local potential u into a rate of change in [-1, 1]:
+1 when u is close to the target density mu, -1 when it is far from it.

All functions accept scalars or NumPy arrays and return float64 arrays of the same shape.
"""
from __future__ import annotations

from typing import Callable

import numpy as np

ArrayLike = np.ndarray | float


def _as_array(x: ArrayLike) -> np.ndarray:
    return np.asarray(x, dtype=np.float64)


# --- kernel cores -------------------------------------------------------------------------------

def core_polynomial(r: ArrayLike) -> np.ndarray:
    """(4 r (1 - r))^4 on [0, 1]: a smooth bump with compact support."""
    r = _as_array(r)
    q = 4.0 * r * (1.0 - r)
    return np.where((r >= 0.0) & (r <= 1.0), q ** 4, 0.0)


def core_exponential(r: ArrayLike) -> np.ndarray:
    """exp(4 - 1 / (r (1 - r))) on (0, 1): infinitely smooth, flat at both ends."""
    r = _as_array(r)
    inside = (r > 0.0) & (r < 1.0)
    denom = np.where(inside, r * (1.0 - r), 0.25)  # 0.25 is a harmless placeholder outside
    return np.where(inside, np.exp(4.0 - 1.0 / denom), 0.0)


def core_rectangle(r: ArrayLike) -> np.ndarray:
    """1 on the middle half [1/4, 3/4], 0 elsewhere: a sharp-edged annulus."""
    r = _as_array(r)
    return ((r >= 0.25) & (r <= 0.75)).astype(np.float64)


KERNEL_CORES: dict[str, Callable[[ArrayLike], np.ndarray]] = {
    "polynomial": core_polynomial,
    "exponential": core_exponential,
    "rectangle": core_rectangle,
}

#: The Moore neighbourhood kernel of Conway's Game of Life, a kernel "core" of its own: it has no ring
#: shape and no radius (R = 1). See :func:`life_patch`.
LIFE = "life"
KERNEL_NAMES: tuple[str, ...] = (*KERNEL_CORES, LIFE)
#: Weight of the cell itself in the Life kernel (the eight neighbours weigh 1).
LIFE_CENTRE = 0.5


def life_patch() -> np.ndarray:
    """3 x 3 weights of the Game of Life kernel, normalised to sum 1: the eight neighbours weigh 1 and the
    cell itself 1/2, all divided by 8.5.

    With ``n`` live neighbours the potential of a cell with value A in {0, 1} is u = (n + A/2) / 8.5. The
    rectangle growth map with mu = 3 / 8.5, sigma = 0.75 / 8.5 is +1 exactly when n + A/2 lies in [2.25, 3.75]:
    n = 3 for a dead cell (3.0), n = 2 or 3 for a live one (2.5, 3.5). So with dt = 1 the clipped update
    A + G(u) is one generation of Conway's rule."""
    patch = np.ones((3, 3))
    patch[1, 1] = LIFE_CENTRE
    return patch / patch.sum()


def shell(r: ArrayLike, peaks, core: str = "polynomial") -> np.ndarray:
    """Kernel value at normalised distance r (r = |x| / R).

    The interval [0, 1) is cut into len(peaks) equal rings. Ring i covers [i/B, (i+1)/B) and holds
    a copy of the core, squeezed to that width and scaled by peaks[i]. Beyond r = 1 the kernel is 0.
    """
    profile = KERNEL_CORES[core]
    heights = np.asarray(peaks, dtype=np.float64).ravel()
    rings = heights.size
    r = _as_array(r)
    scaled = rings * r
    index = np.clip(np.floor(scaled), 0, rings - 1).astype(np.intp)
    local = scaled - index  # position inside the ring, in [0, 1)
    inside = (r >= 0.0) & (r < 1.0)
    return np.where(inside, heights[index] * profile(local), 0.0)


# --- growth maps --------------------------------------------------------------------------------

def growth_polynomial(u: ArrayLike, mu: float, sigma: float) -> np.ndarray:
    """2 max(0, 1 - (u - mu)^2 / (9 sigma^2))^4 - 1: reaches -1 exactly at |u - mu| = 3 sigma."""
    u = _as_array(u)
    bump = np.maximum(0.0, 1.0 - (u - mu) ** 2 / (9.0 * sigma ** 2))
    return 2.0 * bump ** 4 - 1.0


def growth_gaussian(u: ArrayLike, mu: float, sigma: float) -> np.ndarray:
    """2 exp(-(u - mu)^2 / (2 sigma^2)) - 1: never quite reaches -1."""
    u = _as_array(u)
    return 2.0 * np.exp(-((u - mu) ** 2) / (2.0 * sigma ** 2)) - 1.0


def growth_rectangle(u: ArrayLike, mu: float, sigma: float) -> np.ndarray:
    """+1 when |u - mu| <= sigma, otherwise -1: the all-or-nothing rule of classic automata."""
    u = _as_array(u)
    return np.where(np.abs(u - mu) <= sigma, 1.0, -1.0)


GROWTH_MAPS: dict[str, Callable[[ArrayLike, float, float], np.ndarray]] = {
    "polynomial": growth_polynomial,
    "gaussian": growth_gaussian,
    "rectangle": growth_rectangle,
}
