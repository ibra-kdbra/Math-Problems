"""Headless tests of the maths, renderer and palettes (mandelbrot.py has no GUI code)."""

import random
from types import SimpleNamespace

import numpy as np
import pytest

from mandelbrot import (INSIDE, Mandelbrot, colorize, escape_time, escape_times, palette_indices,
                        random_palette, row_bands, translate)


def test_translate():
    assert translate(5, 0, 10, -1, 1) == 0
    assert translate(0, 0, 10, -1, 1) == -1
    assert translate(10, 0, 10, -1, 1) == 1


@pytest.mark.parametrize("c", [0, -1, -2, 0.25, 1j, -0.1 + 0.1j, -1.75])
def test_points_of_the_set_never_escape(c):
    assert escape_time(c.real, c.imag, 1000) == INSIDE


@pytest.mark.parametrize("c, n", [(2, 2), (1, 3), (-2.1, 1), (3j, 1), (0.5, 5)])
def test_escape_counts(c, n):
    # z0 = 0, z1 = c, ...; n is the first index with |z_n| > 2
    assert escape_time(c.real, c.imag, 200) == n


def test_cardioid_cusp():
    assert escape_time(0.25, 0, 5000) == INSIDE
    assert 1 < escape_time(0.26, 0, 200) < 200


def test_default_image_size_is_90_percent_of_canvas():
    m = Mandelbrot(100, 100)
    assert (m.w, m.h) == (90, 90)
    m = Mandelbrot(200, 100)
    assert (m.w, m.h) == (180, 90)
    assert Mandelbrot(100, 100, w=40, h=30).w == 40


def test_zoom_in_then_out_at_the_centre_restores_the_view():
    m = Mandelbrot(300, 200, w=300, h=200, x=-0.5, y=0.25, m=1.2)
    before = (m.xmin, m.xmax, m.ymin, m.ymax)
    centre = SimpleNamespace(x=150, y=100)
    m.zoomIn(centre)
    assert m.delta == pytest.approx(0.12)
    m.zoomOut(centre)
    assert (m.xmin, m.xmax, m.ymin, m.ymax) == pytest.approx(before, abs=1e-12)


def test_upper_half_of_the_image_has_positive_imaginary_part():
    m = Mandelbrot(100, 100, w=100, h=100, x=0, y=0, m=1)
    m.zoomIn(SimpleNamespace(x=50, y=10))
    assert m.yCenter > 0
    assert translate(0, 0, m.h, m.ymax, m.ymin) == m.ymax


def test_vectorised_renderer_matches_point_by_point_reference():
    m = Mandelbrot(48, 36, w=48, h=36, x=-0.7436, y=0.1318, m=0.02, iterations=400, multi=False)
    pixels = m.getPixels()
    reference = np.array([[m.getEscapeTime(x, y) for x in range(m.w)] for y in range(m.h)])
    assert pixels.shape == (36, 48)
    assert np.array_equal(pixels, reference)
    assert (pixels == INSIDE).any() and (pixels != INSIDE).any()


def test_multiprocessing_and_single_core_paths_agree():
    single = Mandelbrot(20, 20, w=20, h=20, multi=False)
    multi = Mandelbrot(20, 20, w=20, h=20, multi=True)
    try:
        first = multi.getPixels().copy()
        assert np.array_equal(first, single.getPixels())
        multi.zoomIn(SimpleNamespace(x=5, y=5))
        single.zoomIn(SimpleNamespace(x=5, y=5))
        assert np.array_equal(multi.getPixels(), single.getPixels())
    finally:
        multi.close()


def test_row_bands_cover_every_row_once():
    for height in (1, 7, 600, 601):
        for parts in range(1, 70):
            rows = [r for start, stop in row_bands(height, parts) for r in range(start, stop)]
            assert rows == list(range(height))


def test_palette_shape_and_range():
    for seed in range(20):
        palette = random_palette(random.Random(seed))
        assert len(palette) == 257
        assert palette[0] == (0, 0, 0)
        assert all(len(c) == 3 and all(0 <= v <= 255 for v in c) for c in palette)
        assert (0, 0, 0) not in palette[1:]


def test_palette_indices_never_alias_the_inside_colour():
    times = np.array([INSIDE, 1, 2, 255, 256, 257, 512, 513, 768])
    assert palette_indices(times).tolist() == [0, 1, 2, 255, 256, 1, 256, 1, 256]


def test_no_escaping_pixel_is_black_with_1000_iterations():
    # c = 0.25014776 escaped at 256 iterations and was drawn black before
    assert escape_time(0.25014776, 0, 1000) == 256
    # pixel (0, 4) of this view is exactly c = 0.25014776
    times = escape_times(0.25014776, 0.2503, -2e-5, 2e-5, 64, 8, 1000)
    assert times[4, 0] == 256
    for seed in range(5):
        image = colorize(times, random_palette(random.Random(seed)))
        black = (image == 0).all(axis=2)
        assert not black[times != INSIDE].any()
        assert black[times == INSIDE].all()
