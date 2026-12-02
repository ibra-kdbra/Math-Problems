"""The session: history, navigation and colour settings (no GUI)."""

import math
from dataclasses import replace

import numpy as np
import pytest
from palette import CYCLE
from render import View
from session import MAX_ITERATIONS, MAX_RADIUS, MIN_RADIUS, Session


def session(**kwargs):
    return Session(View(width=300, height=200, iterations=100), seed=1, **kwargs)


def test_history_goes_back_and_forward():
    s = session()
    first = s.view
    assert s.zoom_in(100, 50)
    second = s.view
    assert s.zoom_in(10, 10)
    third = s.view
    assert s.back() and s.view == second
    assert s.back() and s.view == first
    assert not s.back()
    assert s.forward() and s.view == second
    assert s.forward() and s.view == third
    assert not s.forward()
    # a new view after going back drops the views that were ahead
    s.back()
    s.zoom_out(5, 5)
    assert not s.forward()
    assert s.reset() and s.view == first


def test_history_is_bounded():
    s = session()
    for i in range(500):
        s.drag(1, 0) if i % 2 else s.drag(0, 1)
    assert len(s.back_stack) <= 200


def test_a_view_that_changes_nothing_is_not_recorded():
    s = session()
    assert not s.reset()
    assert not s.drag(0, 0)
    assert s.back_stack == []


def test_zoom_stays_within_the_supported_range():
    s = session()
    for _ in range(40):
        s.zoom_in(150, 100)
    assert s.view.radius == pytest.approx(MIN_RADIUS)
    assert not s.zoom_in(150, 100)
    for _ in range(40):
        s.zoom_out(150, 100)
    assert s.view.radius == pytest.approx(MAX_RADIUS)


def test_iterations_scale_and_clamp():
    s = session()
    assert s.scale_iterations(2.0) and s.view.iterations == 200
    assert s.scale_iterations(0.5) and s.view.iterations == 100
    for _ in range(40):
        s.scale_iterations(0.5)
    assert s.view.iterations == 1
    assert s.scale_iterations(2.0) and s.view.iterations == 2
    for _ in range(40):
        s.scale_iterations(2.0)
    assert s.view.iterations == MAX_ITERATIONS
    assert not s.scale_iterations(2.0)


def test_pan_by_key_moves_a_tenth_of_the_shorter_side():
    s = session()
    x, y = s.view.x, s.view.y
    s.pan_by_key(1, 0)
    assert s.view.x == pytest.approx(x + 0.1 * 3.0) and s.view.y == y
    s.pan_by_key(0, 1)
    assert s.view.y == pytest.approx(y + 0.3)


def test_resize_keeps_centre_and_radius_without_history():
    s = session()
    s.zoom_in(100, 80)
    before = s.view
    assert s.resize(640, 480)
    assert (s.view.x, s.view.y, s.view.radius) == (before.x, before.y, before.radius)
    assert (s.view.width, s.view.height) == (640, 480)
    assert all((v.width, v.height) == (640, 480) for v in s.back_stack)
    assert not s.resize(640, 480)
    assert not s.resize(0, 10)


def test_invalid_views_are_refused():
    s = session()
    assert not s.go(replace(s.view, x=float("nan")))
    assert not s.go(replace(s.view, width=0))
    assert s.back_stack == []


def test_palettes_follow_the_session_seed():
    a, b = session(), session()
    assert np.array_equal(a.palette, b.palette)
    a.new_random_palette()
    assert not np.array_equal(a.palette, b.palette)
    assert a.palette.shape == (CYCLE + 1, 3)
    names = [a.palette_name]
    for _ in range(8):
        names.append(a.next_palette())
    assert names[:3] == ["random", "fire", "ice"] and "random" in names[1:]
    with pytest.raises(ValueError):
        a.use_palette("no such palette")
    assert a.palette_name == names[-1]


def test_texts():
    s = session()
    assert s.options_text() == "-x -0.75 -y 0.0 -r 1.5 -i 100"
    assert "x1" in s.status() and "100 it" in s.status() and "smooth" in s.status()
    assert s.magnification() == pytest.approx(1.0)
    s.zoom_in(150, 100)
    assert s.magnification() == pytest.approx(10.0)
    assert s.pointer_text(150, 100).count("i") == 1
    assert "radius 0.15" in s.title()
    s.smooth = False
    assert "bands" in s.status()
    assert math.isfinite(s.view.x)
