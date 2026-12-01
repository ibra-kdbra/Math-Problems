"""Colour palettes for escape counts (no GUI code).

A palette is a (CYCLE + 1) x 3 array of RGB bytes. Row 0 is black and is used only for points
inside the set. Rows 1..CYCLE form a closed loop of colours, so the last colour runs smoothly back
into the first and the bands never show a seam when counts wrap around. `random_palette` makes
loops of three cosine waves; `preset_palette` makes named gradients; palettes can be saved to and
loaded from small JSON files.
"""

from __future__ import annotations

import json
import math
import os
import random

import numpy as np
from render import INSIDE

CYCLE = 256  # escape counts n and n + CYCLE get the same colour
INSIDE_COLOUR = (0, 0, 0)
FORMAT = "mandelbrot-palette"
MAX_FILE_BYTES = 64 * 1024

# Gradients of one turn: colour stops evenly spaced over the cycle; the last stop equals the first.
_PRESETS: dict[str, list[tuple[int, int, int]]] = {
    "fire": [(1, 1, 1), (128, 1, 1), (255, 80, 1), (255, 220, 40), (255, 255, 255), (255, 160, 40),
             (150, 20, 1), (1, 1, 1)],
    "ice": [(2, 6, 40), (10, 60, 160), (60, 170, 230), (230, 250, 255), (60, 170, 230), (10, 60, 160),
            (2, 6, 40)],
    "rainbow": [(230, 40, 40), (240, 200, 40), (60, 210, 80), (40, 200, 230), (80, 80, 240),
                (210, 60, 220), (230, 40, 40)],
    "grey": [(1, 1, 1), (255, 255, 255), (1, 1, 1)],
    "sunset": [(40, 10, 80), (200, 40, 90), (255, 150, 40), (255, 235, 150), (120, 60, 140), (40, 10, 80)],
}
PRESET_NAMES = tuple(_PRESETS)
PALETTE_NAMES = ("random", *PRESET_NAMES)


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


def preset_palette(name: str) -> np.ndarray:
    """The named gradient as a palette (see PRESET_NAMES). Channel values lie in 1..255."""
    try:
        stops = np.array(_PRESETS[name], dtype=float)
    except KeyError:
        raise ValueError(f"unknown palette {name!r}; choose from {', '.join(PALETTE_NAMES)}") from None
    positions = np.linspace(0.0, 1.0, len(stops))
    steps = np.arange(CYCLE) / CYCLE
    palette = np.zeros((CYCLE + 1, 3), dtype=np.uint8)
    for channel in range(3):
        palette[1:, channel] = np.clip(np.rint(np.interp(steps, positions, stops[:, channel])), 1, 255)
    return palette


def palette_indices(counts: np.ndarray) -> np.ndarray:
    """Palette row of each escape count: 0 for INSIDE, else 1 + (n - 1) mod CYCLE."""
    counts = np.asarray(counts)
    return np.where(counts == INSIDE, 0, 1 + (counts - 1) % CYCLE)


def colorize(counts: np.ndarray, palette: np.ndarray) -> np.ndarray:
    """RGB image (height x width x 3 bytes) of an array of integer escape counts."""
    return palette[palette_indices(counts)]


def colorize_smooth(values: np.ndarray, palette: np.ndarray) -> np.ndarray:
    """RGB image of an array of continuous escape counts (INSIDE inside): the colours of the two
    neighbouring palette rows are mixed, so there are no bands."""
    values = np.asarray(values)
    inside = values < 0
    position = np.mod(np.where(inside, 1.0, values) - 1.0, CYCLE)  # 0 <= position < CYCLE
    low = np.floor(position).astype(np.intp)
    fraction = (position - low)[..., None]
    first = palette[1 + low].astype(np.float32)
    second = palette[1 + (low + 1) % CYCLE].astype(np.float32)
    image = np.rint(first + (second - first) * fraction).astype(np.uint8)
    image[inside] = palette[0]
    return image


def paint(values: np.ndarray, palette: np.ndarray) -> np.ndarray:
    """colorize() for integer counts, colorize_smooth() for floating-point values."""
    values = np.asarray(values)
    return colorize_smooth(values, palette) if values.dtype.kind == "f" else colorize(values, palette)


def save_palette(path: str | os.PathLike, palette: np.ndarray) -> None:
    """Write the palette as JSON: {"format": "mandelbrot-palette", "colours": [[r, g, b], ...]}."""
    palette = check_palette(palette)
    document = {"format": FORMAT, "colours": palette.tolist()}
    temporary = f"{os.fspath(path)}.tmp"
    with open(temporary, "w", encoding="utf-8") as handle:
        json.dump(document, handle)
    os.replace(temporary, path)


def check_palette(data: object) -> np.ndarray:
    """The palette as a (CYCLE + 1) x 3 uint8 array; ValueError if it is not one (wrong shape,
    values that are not whole numbers from 0 to 255, or a first row that is not black)."""
    try:
        array = np.asarray(data)
    except (ValueError, TypeError) as error:
        raise ValueError("the palette is not a list of colours") from error
    if array.shape != (CYCLE + 1, 3):
        raise ValueError(f"a palette has {CYCLE + 1} rows of 3 numbers, not shape {array.shape}")
    if array.dtype.kind not in "iu" and not (array.dtype.kind == "f" and np.all(array == np.floor(array))):
        raise ValueError("palette values must be whole numbers")
    if array.min() < 0 or array.max() > 255:
        raise ValueError("palette values must be from 0 to 255")
    if array[0].any():
        raise ValueError("the first palette row is the colour of the inside and must be black")
    return array.astype(np.uint8)


def load_palette(path: str | os.PathLike) -> np.ndarray:
    """Read a palette file written by save_palette(). ValueError for anything that is not one."""
    path = os.fspath(path)
    if os.path.getsize(path) > MAX_FILE_BYTES:
        raise ValueError("the palette file is too large")
    try:
        with open(path, encoding="utf-8") as handle:
            document = json.load(handle)
    except json.JSONDecodeError as error:
        raise ValueError(f"not a palette file: {error}") from error
    if not isinstance(document, dict) or document.get("format") != FORMAT:
        raise ValueError(f"not a palette file (no \"format\": \"{FORMAT}\")")
    return check_palette(document.get("colours"))


def named_palette(name: str, rng: random.Random | None = None) -> np.ndarray:
    """'random', a preset name, or the path of a palette file."""
    if name == "random":
        return random_palette(rng)
    if name in _PRESETS:
        return preset_palette(name)
    if os.path.isfile(name):
        return load_palette(name)
    raise ValueError(f"unknown palette {name!r}: use one of {', '.join(PALETTE_NAMES)} or a palette file")
