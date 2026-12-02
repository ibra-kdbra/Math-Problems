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


# --- the extended statistics --------------------------------------------------------------------

class Fake:
    """Just enough of an automaton for the Tracker."""

    def __init__(self, state, steps, dt=1.0, growth=None):
        self.state, self.steps, self.time = state, steps, steps * dt
        self.last_growth = growth if growth is not None else np.full(state.shape, -1.0)


def test_statistics_of_a_translated_pattern():
    pattern = np.full((5, 5), 0.3)
    pattern[2, :] = 1.0
    pattern[:, 2] = 1.0
    tracker = analysis.Tracker()
    for i in range(6):
        state = np.zeros((64, 64))
        state[10:15, (60 + 2 * i + np.arange(5)) % 64] = pattern   # two cells to the right per unit time
        sample = tracker.record(Fake(state, i))
    assert sample.speed == pytest.approx(2.0) and sample.heading == pytest.approx(0.0, abs=1e-9)
    assert sample.angular_speed == pytest.approx(0.0, abs=1e-9)
    assert sample.asymmetry == pytest.approx(0.0, abs=1e-9)
    assert sample.area == int((pattern > 0.1).sum()) and sample.peak == 1.0
    assert sample.density == pytest.approx(pattern.sum() / sample.area)
    assert sample.growth_area == 0 and sample.growth_density == 0.0


def test_gyration_kurtosis_and_skewness_of_known_shapes():
    # A thin ring has kurtosis 1 (every point at the same distance); a symmetric pattern has no skewness.
    n = 65
    y, x = np.mgrid[0:n, 0:n]
    ring = (np.abs(np.hypot(y - 32, x - 32) - 15) < 0.5).astype(float)
    g, a, s, k = analysis.shape_moments(ring, analysis.centroid(ring), 0.0)
    assert g == pytest.approx(15, rel=0.03) and k == pytest.approx(1.0, rel=0.05)
    assert abs(s) < 1e-9 and abs(a) < 1e-9
    # A comet heading right with its mass piled at the front has a thin tail behind it: negative skewness
    # along the heading, and no asymmetry across it.
    state = np.zeros((64, 64))
    state[32, 20:30] = np.linspace(0.1, 1.0, 10)
    _, asym, skew, _ = analysis.shape_moments(state, analysis.centroid(state), 0.0)
    assert skew < 0 and abs(asym) < 1e-9
    # Heading up the screen, with three times the mass on the left of the centre as on the right: (3 - 1) / 4.
    two = np.zeros((64, 64))
    two[32, 30], two[32, 40] = 3.0, 1.0
    _, asym, _, _ = analysis.shape_moments(two, analysis.centroid(two), 90.0)
    assert asym == pytest.approx(0.5)
    _, asym, _, _ = analysis.shape_moments(two, analysis.centroid(two), 270.0)   # heading down: left and right swap
    assert asym == pytest.approx(-0.5)


def test_rotation_rate_of_a_turning_bar():
    n = 64
    tracker = analysis.Tracker()
    for i in range(5):
        state = np.zeros((n, n))
        a = np.radians(6 * i)
        for t in np.linspace(-10, 10, 81):
            yy, xx = 32 - t * np.sin(a), 32 + t * np.cos(a)
            y0, x0 = int(np.floor(yy)), int(np.floor(xx))
            for dy, dx, w in ((0, 0, (1 - (yy - y0)) * (1 - (xx - x0))), (0, 1, (1 - (yy - y0)) * (xx - x0)),
                              (1, 0, (yy - y0) * (1 - (xx - x0))), (1, 1, (yy - y0) * (xx - x0))):
                state[y0 + dy, x0 + dx] += 0.25 * w
        sample = tracker.record(Fake(state, i))
    assert sample.rotation == pytest.approx(6.0, abs=0.4)


def test_tracker_csv_and_names(tmp_path):
    tracker = analysis.Tracker()
    for i in range(3):
        state = np.zeros((16, 16))
        state[4, 4 + i] = 1.0
        tracker.record(Fake(state, i))
    tracker.to_csv(tmp_path / "s.csv")
    lines = (tmp_path / "s.csv").read_text().splitlines()
    assert lines[0].split(",") == list(analysis.STATISTICS)
    assert len(lines) == 4 and all(len(line.split(",")) == len(analysis.STATISTICS) for line in lines)
    assert set(analysis.Sample.__dataclass_fields__) == set(analysis.STATISTICS)
