"""Search for creatures: run many random soups under one rule and keep what settles into
persistent, localised patterns.

1. Each trial fills a disc with random values ("soup") and runs the rule for a while. Many soups are
   evolved together as one stacked array, which keeps the FFTs efficient.
2. Soups that died out or flooded the world are dropped. In the others, every separate pattern
   (a connected group of live cells) that is compact enough becomes a candidate.
3. Each candidate is cropped around its centre of mass, quantised to the catalogue's 256 levels and
   run alone in a fresh world. It is kept when, over the last part of that run, it stays alive,
   compact and of steady mass. Its kind (glider, rotator, oscillator, stationary) and speed are
   measured on that solo run.
"""
from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np

from . import analysis
from .catalogue import Creature, quantise
from .model import Automaton, Rule, kernel_spectrum


@dataclass
class Trial:
    seed: int
    verdict: str                                  # "kept", or why the soup was dropped
    pieces: list[np.ndarray] = field(default_factory=list)


@dataclass
class Verdict:
    alive: bool
    reason: str
    kind: str = ""
    mass: float = 0.0
    speed: float = 0.0


def survey(rule: Rule, seeds, *, size: int = 96, steps: int = 1500, soup_radius: float | None = None,
           density: float = 0.5, batch: int = 16, max_pieces: int = 3) -> list[Trial]:
    """Run one soup per seed and collect candidate patterns from each."""
    seeds = list(seeds)
    radius = soup_radius if soup_radius is not None else 1.5 * rule.radius
    spectrum = kernel_spectrum(rule, (size, size))
    trials: list[Trial] = []
    for start in range(0, len(seeds), batch):
        chunk = seeds[start:start + batch]
        worlds = np.zeros((len(chunk), size, size))
        for k, seed in enumerate(chunk):
            soup = Automaton(rule, (size, size))
            soup.seed_noise(np.random.default_rng(seed), radius, density=density)
            worlds[k] = soup.state
        for _ in range(steps):
            rate = rule.growth_of(np.fft.irfft2(np.fft.rfft2(worlds) * spectrum, s=(size, size)))
            np.clip(worlds + rule.dt * rate, 0.0, 1.0, out=worlds)
        for k, seed in enumerate(chunk):
            trials.append(harvest(seed, worlds[k], rule, max_pieces))
    return trials


def harvest(seed: int, state: np.ndarray, rule: Rule, max_pieces: int) -> Trial:
    R2 = rule.radius ** 2
    if state.sum() < 0.05 * R2:
        return Trial(seed, "died")
    if (state > 0.1).mean() > 0.25:
        return Trial(seed, "filled the world")
    pieces = []
    for piece in analysis.components(state):
        if piece.sum() < 0.05 * R2 or analysis.gyration_radius(piece) > 1.6 * rule.radius:
            continue
        pieces.append(quantise(analysis.crop(piece)))
        if len(pieces) == max_pieces:
            break
    return Trial(seed, "kept" if pieces else "no compact pattern", pieces)


def judge(snapshots: list[np.ndarray], gap: float, rule: Rule, mass_tolerance: float = 0.15,
          max_gyration: float = 1.6) -> Verdict:
    """Is this sequence of snapshots (gap time units apart) one steady creature, and of what kind?"""
    last = snapshots[-1]
    masses = np.array([s.sum() for s in snapshots])
    if masses[-1] < 0.05 * rule.radius ** 2:
        return Verdict(False, "died")
    if (masses.max() - masses.min()) / masses.mean() > mass_tolerance:
        return Verdict(False, "mass not steady", mass=float(masses[-1]))
    # Separate patterns, ignoring specks (single cells just above the threshold at a creature's rim).
    parts = [p for p in analysis.components(last) if p.sum() > 0.05 * masses[-1]]
    if analysis.gyration_radius(last) > max_gyration * rule.radius or len(parts) > 1:
        return Verdict(False, "spread or split", mass=float(masses[-1]))
    kind, speed = classify(snapshots, gap, rule)
    return Verdict(True, "kept", kind, float(masses[-1]), speed)


def classify(snapshots: list[np.ndarray], gap: float, rule: Rule) -> tuple[str, float]:
    """Kind and speed of a steady creature from snapshots taken gap time units apart.

    glider      its centre of mass travels more than 0.01 R per unit time (along its path), and its
                net displacement is more than half the distance travelled;
    orbiter     it travels as fast but returns near where it was: it circles round a point;
    rotator     it turns steadily: the orientation of its strongest m-fold part (m = 2..6) advances
                by more than 15 degrees in the same direction between every pair of snapshots;
    stationary  otherwise, if its shape (the power spectrum) changes by less than 1.5 %;
    oscillator  otherwise: it keeps changing shape in place.
    """
    H, W = snapshots[0].shape
    path = 0.0
    drift = np.zeros(2)
    prev = analysis.centroid(snapshots[0])
    for snap in snapshots[1:]:
        cur = analysis.centroid(snap)
        step = np.array([analysis.wrap_delta(cur[0] - prev[0], H), analysis.wrap_delta(cur[1] - prev[1], W)])
        path += float(np.hypot(*step))
        drift += step
        prev = cur
    elapsed = gap * (len(snapshots) - 1)
    speed = path / elapsed
    if speed > 0.01 * rule.radius:
        return ("glider" if np.hypot(*drift) / elapsed > 0.5 * speed else "orbiter"), speed
    moments = {m: [analysis.angular_moment(s, m) for s in snapshots] for m in range(2, 7)}
    m = max(moments, key=lambda k: np.mean(np.abs(moments[k])))
    turns = np.diff(np.unwrap(np.angle(moments[m]))) / m
    if np.all(np.abs(turns) > 1e-3) and abs(np.sum(turns)) > np.radians(15) and np.all(np.sign(turns) == np.sign(turns[0])):
        return "rotator", speed
    if max(analysis.spectrum_change(a, b) for a, b in zip(snapshots, snapshots[1:])) < 0.015:
        return "stationary", speed
    return "oscillator", speed


def confirm(cells: np.ndarray, rule: Rule, *, size: int | None = None, steps: int = 2000) -> Verdict:
    """Run a pattern alone and judge the last 400 steps."""
    if size is None:
        size = max(128, 2 * (max(cells.shape) + 2 * rule.radius))
    world = Automaton(rule, (size, size))
    world.place(cells)
    sample_every = 50
    snapshots = []
    for t in range(1, steps + 1):
        world.step()
        if t > steps - 400 - 1 and (steps - t) % sample_every == 0:
            snapshots.append(world.state.copy())
    return judge(snapshots, sample_every * rule.dt, rule)


def creatures_from(trials: list[Trial], rule: Rule, *, prefix: str = "found", confirm_steps: int = 2000,
                   discovered: dict | None = None, limit: int = 12) -> list[Creature]:
    """Confirmed candidates as catalogue entries, one per distinct (kind, mass, speed)."""
    found: list[Creature] = []
    seen: list[Verdict] = []
    tried_masses: list[float] = []
    for trial in trials:
        for number, cells in enumerate(trial.pieces):
            m = float(cells.sum())
            if sum(abs(m - t) < 0.02 * m for t in tried_masses) >= 2:
                continue  # this mass has been tried twice already: very likely a known creature
            tried_masses.append(m)
            verdict = confirm(cells, rule, steps=confirm_steps)
            if not verdict.alive:
                continue
            if any(v.kind == verdict.kind and abs(v.mass - verdict.mass) < 0.03 * verdict.mass for v in seen):
                continue
            seen.append(verdict)
            info = dict(discovered or {})
            info.update(seed=trial.seed, piece=number)
            found.append(Creature(id=f"{prefix}-{trial.seed}-{number}", name=f"{prefix} {trial.seed}.{number}",
                                  rule=rule, cells=cells, kind=verdict.kind, speed=verdict.speed, discovered=info))
            if len(found) >= limit:
                return found
    return found
