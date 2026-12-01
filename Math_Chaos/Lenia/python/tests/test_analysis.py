"""Measurements on the torus: centre of mass, spread, separate patterns, cropping, motion."""
import numpy as np
import pytest

from lenia import analysis
from lenia.model import Automaton, Rule


def blob(shape, centre, radius=3.0):
    y = np.arange(shape[0])[:, None]
    x = np.arange(shape[1])[None, :]
    dy = analysis.wrap_delta(y - centre[0], shape[0])
    dx = analysis.wrap_delta(x - centre[1], shape[1])
    return np.exp(-(dy ** 2 + dx ** 2) / (2 * radius ** 2))


def test_centroid_of_a_pattern_straddling_the_edge():
    state = blob((64, 48), (0.0, 47.0))
    row, col = analysis.centroid(state)
    assert analysis.wrap_delta(row - 0.0, 64) == pytest.approx(0.0, abs=1e-9)
    assert analysis.wrap_delta(col - 47.0, 48) == pytest.approx(0.0, abs=1e-9)
    assert analysis.centroid(blob((64, 48), (20.0, 10.0))) == pytest.approx((20.0, 10.0), abs=1e-9)


def test_gyration_radius_of_a_gaussian_blob():
    # For a 2D Gaussian with standard deviation s the root-mean-square radius is s * sqrt(2).
    for centre in [(32, 32), (0, 63)]:
        assert analysis.gyration_radius(blob((64, 64), centre, 4.0)) == pytest.approx(4.0 * np.sqrt(2), rel=1e-3)


def test_components_and_crop():
    state = blob((64, 64), (10, 10), 1.5) + blob((64, 64), (40, 50), 2.5)
    state[state < 0.02] = 0
    pieces = analysis.components(state)
    assert len(pieces) == 2
    assert pieces[0].sum() > pieces[1].sum()  # largest first
    np.testing.assert_allclose(pieces[0] + pieces[1], state)
    cropped = analysis.crop(pieces[1], threshold=0.0, margin=0)
    assert cropped.sum() == pytest.approx(pieces[1].sum())
    assert max(cropped.shape) < 12
    edge = blob((32, 32), (0, 0), 1.5)
    edge[edge < 0.02] = 0
    assert len(analysis.components(edge)) == 1  # joined across the wrap-around


def test_tracker_measures_speed_of_a_translated_pattern():
    world = Automaton(Rule(radius=3), (64, 64), state=blob((64, 64), (30, 30)))
    tracker = analysis.Tracker()
    tracker.record(world)
    world.state = np.roll(world.state, (3, 4), axis=(0, 1))  # move by 5 cells...
    world.steps = 10  # ...in 10 steps of dt = 0.1, i.e. one unit of time
    sample = tracker.record(world)
    assert sample.speed == pytest.approx(5.0)
    assert sample.heading == pytest.approx(np.degrees(np.arctan2(-3, 4)) % 360)
    assert sample.growth == pytest.approx(0.0, abs=1e-9)
