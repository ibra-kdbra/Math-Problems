"""Random cyclic colour palettes for escape counts (no GUI code).

A palette is a (CYCLE + 1) x 3 array of RGB bytes. Row 0 is black and is used only for points
inside the set. Rows 1..CYCLE form a closed loop of colours: each channel is a cosine wave that
completes a whole number of periods over the loop, so the last colour runs smoothly back into the
first and the bands never show a seam when counts wrap around.
"""

from __future__ import annotations

import math
import random

import numpy as np

from render import INSIDE

CYCLE = 256  # escape counts n and n + CYCLE get the same colour
INSIDE_COLOUR = (0, 0, 0)


def random_palette(rng: random.Random | None = None) -> np.ndarray:
    """A palette whose red, green and blue channels are cosines with random phases and a random
    number (1, 2 or 3) of periods per cycle. Channel values lie in 1..255, so no escaping point
    can be drawn in the black reserved for the inside."""
    rng = rng or random.Random()
    steps = np.arange(CYCLE) / CYCLE
    palette = np.zeros((CYCLE + 1, 3), dtype=np.uint8)
    palette[0] = INSIDE_COLOUR
    for channel in range(3):
        periods = rng.randint(1, 3)
        phase = rng.uniform(0.0, 2.0 * math.pi)
        wave = np.cos(2.0 * math.pi * periods * steps + phase)  # in [-1, 1]
        palette[1:, channel] = 1 + np.rint(127.0 * (1.0 + wave)).astype(np.uint8)
    return palette


def palette_indices(counts: np.ndarray) -> np.ndarray:
    """Palette row of each escape count: 0 for INSIDE, else 1 + (n - 1) mod CYCLE."""
    counts = np.asarray(counts)
    return np.where(counts == INSIDE, 0, 1 + (counts - 1) % CYCLE)


def colorize(counts: np.ndarray, palette: np.ndarray) -> np.ndarray:
    """RGB image (height x width x 3 bytes) of an array of escape counts."""
    return palette[palette_indices(counts)]
