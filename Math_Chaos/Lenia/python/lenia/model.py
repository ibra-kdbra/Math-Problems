"""The automaton itself: a rule, its kernel, and a world that evolves on a torus.

One time step is

    U = K * A                       potential: weighted average of the neighbourhood
    A <- clip(A + dt G(U), 0, 1)    Euler step of dA/dt = G(U), kept inside [0, 1]

where K is the normalised ring kernel and G the growth map. The circular convolution is done in
Fourier space: the kernel's spectrum is computed once per rule and grid size, so a step costs one
forward and one inverse real FFT.
"""
from __future__ import annotations

from dataclasses import dataclass, field, replace

import numpy as np

from .shapes import GROWTH_MAPS, KERNEL_CORES, shell


@dataclass(frozen=True)
class Rule:
    """Parameters of the model.

    radius  R, kernel radius in cells (the spatial resolution)
    peaks   heights of the kernel's concentric rings, innermost first
    mu      potential at which growth is maximal (the preferred neighbourhood density)
    sigma   width of the growth band around mu
    dt      Euler time step, 1/T
    kernel  kernel core name, one of shapes.KERNEL_CORES
    growth  growth map name, one of shapes.GROWTH_MAPS
    """

    radius: int = 13
    peaks: tuple[float, ...] = (1.0,)
    mu: float = 0.15
    sigma: float = 0.015
    dt: float = 0.1
    kernel: str = "polynomial"
    growth: str = "polynomial"

    def __post_init__(self) -> None:
        object.__setattr__(self, "peaks", tuple(float(p) for p in np.ravel(self.peaks)))
        object.__setattr__(self, "radius", int(self.radius))
        if self.radius < 1:
            raise ValueError("radius must be at least 1 cell")
        if not self.peaks or max(self.peaks) <= 0 or min(self.peaks) < 0:
            raise ValueError("peaks must be non-negative with at least one positive height")
        if self.sigma <= 0:
            raise ValueError("sigma must be positive")
        if not 0 < self.dt <= 1:
            raise ValueError("dt must be in (0, 1]")
        if self.kernel not in KERNEL_CORES:
            raise ValueError(f"unknown kernel core {self.kernel!r}; choose from {sorted(KERNEL_CORES)}")
        if self.growth not in GROWTH_MAPS:
            raise ValueError(f"unknown growth map {self.growth!r}; choose from {sorted(GROWTH_MAPS)}")

    def with_(self, **changes) -> "Rule":
        """A copy with some fields changed."""
        return replace(self, **changes)

    def to_dict(self) -> dict:
        return {"radius": self.radius, "peaks": list(self.peaks), "mu": self.mu, "sigma": self.sigma,
                "dt": self.dt, "kernel": self.kernel, "growth": self.growth}

    @classmethod
    def from_dict(cls, data: dict) -> "Rule":
        return cls(**{k: data[k] for k in ("radius", "peaks", "mu", "sigma", "dt", "kernel", "growth") if k in data})

    def growth_of(self, u) -> np.ndarray:
        """G(u) for this rule."""
        return GROWTH_MAPS[self.growth](u, self.mu, self.sigma)


def kernel_patch(rule: Rule, normalise: bool = True) -> np.ndarray:
    """The kernel on the (2R+1) x (2R+1) square of offsets, centred at [R, R].

    Each cell gets shell(|d| / R) for its integer offset d from the centre. With normalise=True
    the weights sum to 1, so the potential of a uniform world equals its value.
    """
    R = rule.radius
    d = np.arange(-R, R + 1, dtype=np.float64)
    distance = np.hypot(d[:, None], d[None, :]) / R
    weights = shell(distance, rule.peaks, rule.kernel)
    if normalise:
        total = weights.sum()
        if total <= 0:
            raise ValueError("the kernel has no weight: increase the radius or the peaks")
        weights = weights / total
    return weights


def kernel_on_torus(rule: Rule, shape: tuple[int, int]) -> np.ndarray:
    """The normalised kernel laid out on an H x W torus with its centre at cell (0, 0).

    In this layout the circular convolution with the world needs no shift afterwards.
    """
    H, W = shape
    R = rule.radius
    if 2 * R + 1 > min(H, W):
        raise ValueError(f"a kernel of radius {R} needs a world of at least {2 * R + 1} cells per side")
    grid = np.zeros(shape, dtype=np.float64)
    patch = kernel_patch(rule)
    rows = np.arange(-R, R + 1) % H
    cols = np.arange(-R, R + 1) % W
    grid[np.ix_(rows, cols)] = patch
    return grid


def kernel_spectrum(rule: Rule, shape: tuple[int, int]) -> np.ndarray:
    """Real FFT of the torus kernel, the multiplier used by every step."""
    return np.fft.rfft2(kernel_on_torus(rule, shape))


def convolve_fft(world: np.ndarray, spectrum: np.ndarray) -> np.ndarray:
    """Circular convolution of world (or a stack of worlds) with the kernel whose rfft2 is spectrum."""
    shape = world.shape[-2:]
    return np.fft.irfft2(np.fft.rfft2(world) * spectrum, s=shape)


def convolve_direct(world: np.ndarray, patch: np.ndarray) -> np.ndarray:
    """The same circular convolution as a plain sum over kernel offsets (slow; used as a reference)."""
    R = patch.shape[0] // 2
    out = np.zeros_like(world, dtype=np.float64)
    for i in range(patch.shape[0]):
        for j in range(patch.shape[1]):
            w = patch[i, j]
            if w:
                # U(x) = sum_d K(d) A(x - d); K is symmetric, so x + d gives the same result.
                out += w * np.roll(world, (i - R, j - R), axis=(-2, -1))
    return out


@dataclass
class Automaton:
    """A world of shape H x W evolving under a rule. The world wraps round at its edges."""

    rule: Rule = field(default_factory=Rule)
    shape: tuple[int, int] = (128, 128)
    state: np.ndarray | None = None
    steps: int = 0

    def __post_init__(self) -> None:
        self.shape = (int(self.shape[0]), int(self.shape[1]))
        if self.state is None:
            self.state = np.zeros(self.shape, dtype=np.float64)
        else:
            self.state = np.array(self.state, dtype=np.float64)
            self.shape = self.state.shape
        self._spectrum = kernel_spectrum(self.rule, self.shape)

    # --- configuration ---------------------------------------------------------------------

    def set_rule(self, rule: Rule) -> None:
        """Change the rule (and rebuild the kernel spectrum); the world is kept."""
        self.rule = rule
        self._spectrum = kernel_spectrum(rule, self.shape)

    @property
    def time(self) -> float:
        """Simulated time: steps times dt (exact only while dt has not been changed)."""
        return self.steps * self.rule.dt

    # --- dynamics --------------------------------------------------------------------------

    def potential(self) -> np.ndarray:
        """U = K * A."""
        return convolve_fft(self.state, self._spectrum)

    def growth(self) -> np.ndarray:
        """G(K * A), the rate of change before clipping."""
        return self.rule.growth_of(self.potential())

    def step(self, count: int = 1) -> "Automaton":
        dt = self.rule.dt
        for _ in range(count):
            rate = self.rule.growth_of(convolve_fft(self.state, self._spectrum))
            np.clip(self.state + dt * rate, 0.0, 1.0, out=self.state)
            self.steps += 1
        return self

    # --- editing ---------------------------------------------------------------------------

    def clear(self) -> None:
        self.state[...] = 0.0
        self.steps = 0

    def place(self, cells: np.ndarray, centre: tuple[int, int] | None = None, add: bool = False) -> None:
        """Write a pattern into the world with its middle at centre (default: the world's middle)."""
        cells = np.asarray(cells, dtype=np.float64)
        h, w = cells.shape
        H, W = self.shape
        cy, cx = centre if centre is not None else (H // 2, W // 2)
        rows = (np.arange(h) + cy - h // 2) % H
        cols = (np.arange(w) + cx - w // 2) % W
        block = np.ix_(rows, cols)
        if add:
            self.state[block] = np.clip(self.state[block] + cells, 0.0, 1.0)
        else:
            self.state[block] = cells

    def seed_noise(self, rng: np.random.Generator, radius: float, centre=None, density: float = 0.5) -> None:
        """Fill a disc with uniform random values (a 'primordial soup')."""
        H, W = self.shape
        cy, cx = centre if centre is not None else (H // 2, W // 2)
        y = (np.arange(H) - cy + H // 2) % H - H // 2
        x = (np.arange(W) - cx + W // 2) % W - W // 2
        disc = np.hypot(y[:, None], x[None, :]) <= radius
        values = rng.random(self.shape) * (rng.random(self.shape) < density)
        self.state[disc] = values[disc]
