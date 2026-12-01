"""Random cyclic palettes and the mapping from escape counts to colours."""

import random

import numpy as np

from palette import CYCLE, colorize, palette_indices, random_palette
from render import INSIDE, View, escape_time, escape_times


def test_palette_shape_and_range():
    for seed in range(30):
        palette = random_palette(random.Random(seed))
        assert palette.shape == (CYCLE + 1, 3) and palette.dtype == np.uint8
        assert tuple(palette[0]) == (0, 0, 0)
        assert palette[1:].min() >= 1  # escaping points can never look like the inside
        assert palette[1:].max() <= 255


def test_palette_is_a_smooth_closed_loop():
    # each channel is a cosine with 1 to 3 whole periods per cycle, so neighbouring entries,
    # including the last and the first, differ by at most 127 * 2 * pi * 3 / 256 (about 9.4)
    for seed in range(30):
        loop = random_palette(random.Random(seed))[1:].astype(int)
        steps = np.abs(np.diff(np.vstack([loop, loop[:1]]), axis=0))
        assert steps.max() <= 10, seed


def test_palettes_differ_and_a_seed_repeats_them():
    first = random_palette(random.Random(7))
    assert np.array_equal(first, random_palette(random.Random(7)))
    assert not np.array_equal(first, random_palette(random.Random(8)))


def test_palette_indices_wrap_without_reaching_the_inside_colour():
    counts = np.array([INSIDE, 1, 2, 255, 256, 257, 512, 513, 768])
    assert palette_indices(counts).tolist() == [0, 1, 2, 255, 256, 1, 256, 1, 256]


def test_no_escaping_pixel_is_black_even_when_counts_wrap():
    # c = 0.25014776 escapes after exactly 256 steps; a palette lookup of n % 256 would give
    # it the inside colour
    assert escape_time(0.25014776, 0, 1000) == 256
    view = View(x=0.25, y=0.0, radius=2e-4, width=64, height=8, iterations=1000)
    counts = escape_times(view)
    assert (counts >= 256).any() and (counts == INSIDE).any()
    for seed in range(5):
        image = colorize(counts, random_palette(random.Random(seed)))
        assert image.shape == (8, 64, 3)
        black = (image == 0).all(axis=2)
        assert not black[counts != INSIDE].any()
        assert black[counts == INSIDE].all()
