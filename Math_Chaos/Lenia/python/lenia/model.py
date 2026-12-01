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

from .shapes import GROWTH_MAPS, KERNEL_NAMES, LIFE, LIFE_CENTRE, life_patch, shell


@dataclass(frozen=True)
class Rule:
    """Parameters of the model.

    radius  R, kernel radius in cells (the spatial resolution)
    peaks   heights of the kernel's concentric rings, innermost first
    mu      potential at which growth is maximal (the preferred neighbourhood density)
    sigma   width of the growth band around mu
    dt      Euler time step, 1/T
    kernel  kernel core name, one of shapes.KERNEL_NAMES ("life" is the 3 x 3 Game of Life neighbourhood,
            for which radius and peaks play no part and the radius is 1)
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
        if self.kernel not in KERNEL_NAMES:
            raise ValueError(f"unknown kernel core {self.kernel!r}; choose from {sorted(KERNEL_NAMES)}")
        if self.kernel == LIFE:
            object.__setattr__(self, "radius", 1)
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


#: Conway's Game of Life as a Lenia rule: one step is one generation (see shapes.life_patch).
LIFE_RULE = Rule(radius=1, peaks=(1.0,), mu=3 / 8.5, sigma=0.75 / 8.5, dt=1.0, kernel=LIFE, growth="rectangle")


def kernel_patch(rule: Rule, normalise: bool = True) -> np.ndarray:
    """The kernel on the (2R+1) x (2R+1) square of offsets, centred at [R, R].

    Each cell gets shell(|d| / R) for its integer offset d from the centre. With normalise=True
    the weights sum to 1, so the potential of a uniform world equals its value.
    """
    if rule.kernel == LIFE:
        patch = life_patch()
        return patch if normalise else patch * (8.0 + LIFE_CENTRE)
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


def fast_length(n: int) -> int:
    """The smallest m >= n whose only prime factors are 2, 3 and 5 (FFTs of such lengths are fast)."""
    m = max(int(n), 1)
    while True:
        k = m
        for p in (2, 3, 5):
            while k % p == 0:
                k //= p
        if k == 1:
            return m
        m += 1


def occupied_arc(has: np.ndarray) -> tuple[int, int] | None:
    """The shortest arc (start, span) of a circular boolean array that holds every True; the whole
    circle when there is no False; None when nothing is True."""
    n = has.size
    ones = np.flatnonzero(has)
    if ones.size == 0:
        return None
    gaps = np.diff(np.concatenate([ones, [ones[0] + n]])) - 1   # empty cells after each occupied one
    k = int(np.argmax(gaps))
    if gaps[k] == 0:
        return 0, n
    return int(ones[(k + 1) % ones.size]), n - int(gaps[k])


@dataclass
class Automaton:
    """A world of shape H x W evolving under a rule. The world wraps round at its edges."""

    rule: Rule = field(default_factory=Rule)
    shape: tuple[int, int] = (128, 128)
    state: np.ndarray | None = None
    steps: int = 0
    #: potential and growth the last step used (they belong to the world before that step)
    last_potential: np.ndarray | None = field(default=None, repr=False)
    last_growth: np.ndarray | None = field(default=None, repr=False)
    #: convolve only a window around a small pattern (same result up to rounding, much faster in a large world)
    sparse: bool = True
    windowed: int = 0   # steps taken through a window

    def __post_init__(self) -> None:
        self.shape = (int(self.shape[0]), int(self.shape[1]))
        if self.state is None:
            self.state = np.zeros(self.shape, dtype=np.float64)
        else:
            self.state = np.array(self.state, dtype=np.float64)
            self.shape = self.state.shape
        self._windows: dict[tuple[int, int], np.ndarray] = {}
        self._refresh_rule()

    def _refresh_rule(self) -> None:
        self._spectrum = kernel_spectrum(self.rule, self.shape)
        self._windows.clear()
        self._rest = float(self.rule.growth_of(0.0))   # growth of an empty neighbourhood
        self._quiet = self._rest <= 0.0                # then empty space stays empty

    # --- configuration ---------------------------------------------------------------------

    def set_rule(self, rule: Rule) -> None:
        """Change the rule (and rebuild the kernel spectrum); the world is kept."""
        self.rule = rule
        self._refresh_rule()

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
            if not (self.sparse and self._quiet and self._step_window()):
                self.last_potential = convolve_fft(self.state, self._spectrum)
                self.last_growth = self.rule.growth_of(self.last_potential)
                np.clip(self.state + dt * self.last_growth, 0.0, 1.0, out=self.state)
            self.steps += 1
        return self

    def _window_spectrum(self, size: tuple[int, int]) -> np.ndarray:
        if size not in self._windows:
            self._windows[size] = kernel_spectrum(self.rule, size)
        return self._windows[size]

    def _step_window(self) -> bool:
        """One step that convolves only a window around the pattern: cells farther than R from every
        non-zero cell have potential 0, so their growth is G(0) <= 0 and they stay 0. Circular convolution
        in a window of at least span + 2R cells per axis equals the linear one. False when the pattern is
        too large for that to pay off (nothing is done then)."""
        H, W = self.shape
        R = self.rule.radius
        occupied = self.state != 0.0
        rows = occupied.any(axis=1)
        cols = occupied.any(axis=0)
        arc_y = occupied_arc(rows)
        if arc_y is None:                                 # an empty world stays empty
            self.last_potential = np.zeros(self.shape)
            self.last_growth = np.full(self.shape, self._rest)
            return True
        arc_x = occupied_arc(cols)
        pad = 1 if self.rule.kernel == "life" else R      # the kernel reaches R cells (1 for Life)
        wh = H if arc_y[1] + 2 * pad >= H else fast_length(arc_y[1] + 2 * pad)
        ww = W if arc_x[1] + 2 * pad >= W else fast_length(arc_x[1] + 2 * pad)
        if wh >= H and ww >= W or wh * ww * 2 > H * W:
            return False
        oy = 0 if wh >= H else (arc_y[0] - pad) % H
        ox = 0 if ww >= W else (arc_x[0] - pad) % W
        ys = (oy + np.arange(min(wh, H))) % H
        xs = (ox + np.arange(min(ww, W))) % W
        block = np.ix_(ys, xs)
        spectrum = self._window_spectrum((len(ys), len(xs)))
        potential = convolve_fft(self.state[block], spectrum)
        growth = self.rule.growth_of(potential)
        self.last_potential = np.zeros(self.shape)
        self.last_growth = np.full(self.shape, self._rest)
        self.last_potential[block] = potential
        self.last_growth[block] = growth
        self.state[block] = np.clip(self.state[block] + self.rule.dt * growth, 0.0, 1.0)
        self.windowed += 1
        return True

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
