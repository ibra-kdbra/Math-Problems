import math

import numpy as np
import pytest

from pathplan import SCENARIOS, Circle, World, path_length, plan_birrt, shortcut, steer
from pathplan.plotting import plot_birrt


def edge_lengths(path):
    return np.hypot(*np.diff(path, axis=0).T)


@pytest.mark.parametrize("name", sorted(SCENARIOS))
@pytest.mark.parametrize("seed", [0, 1, 2])
def test_paths_are_valid(name, seed):
    sc = SCENARIOS[name]
    result = plan_birrt(sc.world, sc.start, sc.goal, step=1.0, max_iter=2000, seed=seed)
    assert result.success, result.message
    for path in (result.path, result.raw_path):
        assert np.array_equal(path[0], sc.start)
        assert np.array_equal(path[-1], sc.goal)
        assert sc.world.path_free(path)  # exact segment-circle tests on every edge
    # The tree path is made of tree edges, each at most one step long.
    assert np.all(edge_lengths(result.raw_path) <= 1.0 + 1e-9)
    assert result.length <= path_length(result.raw_path) + 1e-9
    assert 1 <= result.iterations <= 2000


@pytest.mark.parametrize("name", sorted(SCENARIOS))
def test_tree_edges_are_free_and_short(name):
    sc = SCENARIOS[name]
    step = 1.5
    result = plan_birrt(sc.world, sc.start, sc.goal, step=step, max_iter=300, seed=11)
    for tree in (result.start_tree, result.goal_tree):
        for a, b in tree.edges():
            assert sc.world.segment_free(a, b)
            assert math.dist(a, b) <= step + 1e-9
    assert np.array_equal(result.start_tree.root, sc.start)
    assert np.array_equal(result.goal_tree.root, sc.goal)


def test_seeded_runs_are_deterministic():
    sc = SCENARIOS["cup"]
    a = plan_birrt(sc.world, sc.start, sc.goal, seed=123)
    b = plan_birrt(sc.world, sc.start, sc.goal, seed=123)
    c = plan_birrt(sc.world, sc.start, sc.goal, seed=124)
    assert a.iterations == b.iterations
    assert np.array_equal(a.raw_path, b.raw_path) and np.array_equal(a.path, b.path)
    assert np.array_equal(a.start_tree.points, b.start_tree.points)
    assert np.array_equal(a.goal_tree.points, b.goal_tree.points)
    assert len(a.raw_path) != len(c.raw_path) or not np.array_equal(a.raw_path, c.raw_path)


def test_zero_iterations_reports_no_path_and_still_plots():
    sc = SCENARIOS["scattered"]
    result = plan_birrt(sc.world, sc.start, sc.goal, max_iter=0, seed=0)
    assert not result.success and result.path is None and result.raw_path is None
    assert "No path found" in result.message
    assert result.length == math.inf
    fig = plot_birrt(sc.world, result)  # trees only, no exception
    assert fig.axes[0].get_title(loc="left").startswith("Bi-RRT: no path")


def test_unreachable_goal_terminates_without_path():
    # The goal sits inside a closed ring of overlapping discs.
    ring = [Circle(10 + 3 * math.cos(a), 10 + 3 * math.sin(a), 1.0) for a in np.linspace(0, 2 * math.pi, 16)]
    world = World.from_size(20, 20, ring)
    result = plan_birrt(world, (2, 2), (10, 10), max_iter=400, seed=5)
    assert not result.success
    assert result.iterations == 400
    for tree in (result.start_tree, result.goal_tree):
        assert all(world.segment_free(a, b) for a, b in tree.edges())


def test_open_world_with_full_goal_bias_connects_at_once():
    world = World.from_size(10, 10)
    result = plan_birrt(world, (1, 1), (9, 5), step=0.5, goal_bias=1.0, seed=0)
    assert result.success and result.iterations == 1
    assert np.allclose(result.path, [[1, 1], [9, 5]])  # smoothing removes every intermediate node


def test_start_equals_goal():
    world = World.from_size(5, 5)
    result = plan_birrt(world, (2, 2), (2, 2), seed=0)
    assert result.success and result.length == 0.0


@pytest.mark.parametrize(
    "kwargs, start, goal",
    [
        ({}, (7, 5), (27, 27)),  # start inside an obstacle
        ({}, (2, 2), (31, 2)),  # goal outside the world
        ({"step": 0}, (2, 2), (27, 27)),
        ({"goal_bias": 1.5}, (2, 2), (27, 27)),
        ({"max_iter": -1}, (2, 2), (27, 27)),
    ],
)
def test_invalid_input(kwargs, start, goal):
    with pytest.raises(ValueError):
        plan_birrt(SCENARIOS["scattered"].world, start, goal, **kwargs)


@pytest.mark.parametrize(
    "target, expected",
    [
        ((0, 5), (0, 1)),  # dx = 0: no division by zero
        ((0, -5), (0, -1)),
        ((-3, -4), (-0.6, -0.8)),  # third quadrant, which a plain atan(dy/dx) would get wrong
        ((-5, 0), (-1, 0)),
        ((0.3, 0.4), (0.3, 0.4)),  # within one step: land on the target
    ],
)
def test_steer_uses_full_heading(target, expected):
    point, reached = steer((0, 0), target, 1.0)
    assert np.allclose(point, expected)
    assert reached == np.allclose(point, target)


def test_shortcut_keeps_endpoints_and_validity():
    world = World.from_size(10, 10, [Circle(5, 5, 1.0)])
    zigzag = np.array([[1, 1], [2, 3], [3, 1], [4, 3], [5, 1.5], [6, 3], [7, 1], [9, 9]])
    assert world.path_free(zigzag)
    short = shortcut(zigzag, world)
    assert np.array_equal(short[0], zigzag[0]) and np.array_equal(short[-1], zigzag[-1])
    assert world.path_free(short)
    assert path_length(short) < path_length(zigzag)
    assert len(short) < len(zigzag)
