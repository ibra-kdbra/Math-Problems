"""The matplotlib figures: they draw, validate their arguments and save."""
import matplotlib
import numpy as np
import pytest

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

from lenia import Automaton, Tracker, find, plots  # noqa: E402
from lenia.model import LIFE_RULE, Rule  # noqa: E402


@pytest.fixture(scope="module")
def run():
    creature = find("comet")
    world = Automaton(creature.rule, (96, 96))
    world.place(creature.cells)
    tracker = Tracker()
    tracker.record(world)
    for _ in range(30):
        world.step(5)
        tracker.record(world)
    return world, tracker


def test_fields_have_the_world_shape(run):
    world, _ = run
    for name in plots.FIELDS:
        assert plots.field(world, name).shape == world.shape
    kernel = plots.field(world, "kernel")
    assert kernel.sum() == pytest.approx(1.0)
    np.testing.assert_allclose(plots.field(world, "cells"), world.state)
    with pytest.raises(ValueError):
        plots.field(world, "entropy")


def test_surface_and_trajectory_draw_every_sample(run):
    world, tracker = run
    ax = plots.plot_surface(plots.field(world, "potential"), title="potential")
    assert ax.get_title() == "potential" and len(ax.collections) == 1
    plt.close(ax.figure)
    ax = plots.plot_trajectory(tracker, ("mass", "speed", "gyration"))
    segments = ax.collections[0].get_colors()   # one colour per segment
    assert len(segments) == len(tracker.samples) - 2          # the first sample has no speed
    assert ax.get_xlabel() == "mass" and ax.get_zlabel() == "radius of gyration"
    plt.close(ax.figure)
    ax = plots.plot_trajectory(tracker, ("mass", "area", "gyration"))
    assert len(ax.collections[0].get_colors()) == len(tracker.samples) - 1
    plt.close(ax.figure)
    with pytest.raises(ValueError):
        plots.plot_trajectory(tracker, ("mass", "speed"))
    with pytest.raises(ValueError):
        plots.plot_trajectory(tracker, ("mass", "speed", "entropy"))


def test_statistics_panels_and_profiles(run):
    _, tracker = run
    axes = plots.plot_statistics(tracker, ("mass", "speed"))
    assert len(axes) == 2 and len(axes[0].lines[0].get_xdata()) == len(tracker.samples)
    assert len(axes[1].lines[0].get_xdata()) == len(tracker.samples) - 1
    plt.close(axes[0].figure)
    with pytest.raises(ValueError):
        plots.plot_statistics(tracker, ("nonsense",))
    ax = plots.plot_kernel(Rule(radius=10, peaks=(1.0, 0.5)))
    assert len(ax.lines) == 1
    plt.close(ax.figure)
    ax = plots.plot_kernel(LIFE_RULE)
    assert len(ax.images) == 1
    plt.close(ax.figure)
    ax = plots.plot_growth(Rule(mu=0.2, sigma=0.02))
    y = ax.lines[0].get_ydata()
    assert y.max() == pytest.approx(1.0, abs=1e-3) and y.min() == pytest.approx(-1.0)
    plt.close(ax.figure)


def test_beta_cube_and_overview(run, tmp_path):
    from lenia import read_catalogue

    ax = plots.plot_beta_cube(read_catalogue(), highlight="comet")
    assert len(ax.collections) >= 3
    plt.close(ax.figure)
    world, tracker = run
    out = tmp_path / "overview.png"
    plots.save_overview(world, tracker, str(out))
    assert out.read_bytes()[:8] == b"\x89PNG\r\n\x1a\n"
