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


def test_presets_are_closed_loops_without_black():
    from palette import PRESET_NAMES, preset_palette

    for name in PRESET_NAMES:
        palette = preset_palette(name)
        assert palette.shape == (CYCLE + 1, 3) and palette.dtype == np.uint8
        assert tuple(palette[0]) == (0, 0, 0)
        assert palette[1:].min() >= 1, name
        loop = palette[1:].astype(int)
        steps = np.abs(np.diff(np.vstack([loop, loop[:1]]), axis=0))
        assert steps.max() <= 40, (name, steps.max())  # no seam where the cycle wraps


def test_unknown_preset_is_an_error():
    import pytest
    from palette import named_palette, preset_palette

    with pytest.raises(ValueError, match="unknown palette"):
        preset_palette("plaid")
    with pytest.raises(ValueError, match="unknown palette"):
        named_palette("plaid")


def test_smooth_colouring_interpolates_between_rows():
    from palette import colorize_smooth, preset_palette

    palette = preset_palette("fire")
    values = np.array([[10.0, 10.5, 11.0, INSIDE, 256.5, 0.0]], dtype=np.float32)
    image = colorize_smooth(values, palette)
    assert image.shape == (1, 6, 3) and image.dtype == np.uint8
    assert (image[0, 0] == palette[10]).all()  # value n is the colour of row n
    assert (image[0, 2] == palette[11]).all()
    middle = (palette[10].astype(int) + palette[11].astype(int)) / 2
    assert np.abs(image[0, 1].astype(float) - middle).max() <= 1
    assert (image[0, 3] == 0).all()  # inside stays black
    wrap = (palette[256].astype(int) + palette[1].astype(int)) / 2
    assert np.abs(image[0, 4].astype(float) - wrap).max() <= 1  # the loop closes: 256.5 is between rows 256 and 1
    assert not (image[0, 5] == 0).all()  # an escaping point of value 0 is not drawn as the inside


def test_smooth_colouring_at_whole_numbers_is_the_banded_colouring():
    from palette import colorize_smooth

    palette = random_palette(random.Random(3))
    counts = np.arange(1, 600)
    assert np.array_equal(colorize_smooth(counts.astype(np.float32), palette), colorize(counts, palette))


def test_palette_files_round_trip_and_reject_bad_files(tmp_path):
    import json

    import pytest
    from palette import load_palette, preset_palette, save_palette

    palette = preset_palette("ice")
    path = tmp_path / "p.json"
    save_palette(path, palette)
    assert np.array_equal(load_palette(path), palette)
    assert not (tmp_path / "p.json.tmp").exists()
    document = json.loads(path.read_text())
    assert document["format"] == "mandelbrot-palette" and len(document["colours"]) == CYCLE + 1

    def write(content):
        bad = tmp_path / "bad.json"
        bad.write_text(content if isinstance(content, str) else json.dumps(content))
        return bad

    colours = palette.tolist()
    for content in ["not json", "[]", {"format": "other", "colours": colours}, {"format": "mandelbrot-palette"},
                    {"format": "mandelbrot-palette", "colours": colours[:-1]},
                    {"format": "mandelbrot-palette", "colours": [[1, 2, 3]] + colours[1:]},
                    {"format": "mandelbrot-palette", "colours": [[0, 0, 0]] + [[256, 0, 0]] * CYCLE},
                    {"format": "mandelbrot-palette", "colours": [[0, 0, 0]] + [[-1, 0, 0]] * CYCLE},
                    {"format": "mandelbrot-palette", "colours": [[0, 0, 0]] + [[1.5, 0, 0]] * CYCLE},
                    {"format": "mandelbrot-palette", "colours": [[0, 0, 0]] + [["a", 0, 0]] * CYCLE},
                    {"format": "mandelbrot-palette", "colours": [[0, 0, 0]] + [[1, 2]] * CYCLE}]:
        with pytest.raises(ValueError):
            load_palette(write(content))
    huge = tmp_path / "huge.json"
    huge.write_text(" " * 70000)
    with pytest.raises(ValueError, match="too large"):
        load_palette(huge)
