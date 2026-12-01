"""Conway's Game of Life inside the Lenia model: the rule (see model.LIFE_RULE) and a family of classic
patterns, drawn here as text ('O' live, '.' dead). The patterns are common knowledge of the Life
community; their kind and speed are measured with the same code as every other creature.
"""
from __future__ import annotations

import numpy as np

from .catalogue import Creature
from .discover import classify
from .model import LIFE_RULE, Automaton

# id -> (display name, note, rows of the pattern)
LIFE_PATTERNS: dict[str, tuple[str, str, tuple[str, ...]]] = {
    "life-glider": ("Life glider", "The smallest spaceship: five cells that crawl diagonally, one cell every four generations.",
                    (".O.", "..O", "OOO")),
    "life-lwss": ("Lightweight spaceship", "Travels sideways at half a cell per generation.",
                  (".O..O", "O....", "O...O", "OOOO.")),
    "life-blinker": ("Blinker", "Three cells that flip between a row and a column.", ("OOO",)),
    "life-toad": ("Toad", "Period 2: two rows of three, shifted against each other.", (".OOO", "OOO.")),
    "life-beacon": ("Life beacon", "Period 2: two blocks whose touching corners blink.",
                    ("OO..", "OO..", "..OO", "..OO")),
    "life-pulsar": ("Pulsar", "Period 3 and four-fold symmetric, the most common oscillator of its size.",
                    ("..OOO...OOO..", ".............", "O....O.O....O", "O....O.O....O", "O....O.O....O",
                     "..OOO...OOO..", ".............", "..OOO...OOO..", "O....O.O....O", "O....O.O....O",
                     "O....O.O....O", ".............", "..OOO...OOO..")),
    "life-pentadecathlon": ("Pentadecathlon", "Period 15: a bar of ten cells that blooms and collapses.",
                            ("..O....O..", "OO.OOOO.OO", "..O....O..")),
    "life-block": ("Block", "A 2 x 2 square, the simplest still life.", ("OO", "OO")),
    "life-beehive": ("Beehive", "A still life of six cells.", (".OO.", "O..O", ".OO.")),
}


def life_pattern(rows: tuple[str, ...]) -> np.ndarray:
    """A 0/1 array from the text rows of a pattern."""
    return np.array([[1.0 if ch == "O" else 0.0 for ch in row] for row in rows])


def measure_kind(cells: np.ndarray, size: int = 64, steps: int = 800) -> tuple[str, float]:
    """Kind and speed of a Life pattern run alone: nine snapshots 7 generations apart (a gap prime to the
    periods 2, 3 and 15 of the classic oscillators, so they are seen to change)."""
    world = Automaton(LIFE_RULE, (size, size))
    world.place(cells)
    snapshots = []
    for t in range(1, steps + 1):
        world.step()
        if t > steps - 57 and (steps - t) % 7 == 0:
            snapshots.append(world.state.copy())
    if snapshots[-1].sum() == 0:
        raise RuntimeError("the pattern died out")
    return classify(snapshots, 7 * LIFE_RULE.dt, LIFE_RULE)


def life_creatures() -> list[Creature]:
    """The Life family as catalogue entries, kinds and speeds measured by running each alone."""
    creatures = []
    for ident, (name, note, rows) in LIFE_PATTERNS.items():
        cells = life_pattern(rows)
        kind, speed = measure_kind(cells)
        creatures.append(Creature(ident, name, LIFE_RULE, cells, kind=kind, speed=speed, notes=note, family="Life"))
    return creatures


def life_step(grid: np.ndarray) -> np.ndarray:
    """One generation of Conway's rule on a 0/1 torus, counted directly (the reference for the Lenia form)."""
    n = sum(np.roll(grid, (dy, dx), axis=(0, 1)) for dy in (-1, 0, 1) for dx in (-1, 0, 1) if dy or dx)
    return ((n == 3) | ((grid == 1) & (n == 2))).astype(float)


def life_automaton(shape=(64, 64)) -> Automaton:
    """An empty world that runs Conway's rule."""
    return Automaton(LIFE_RULE, shape)
