import math

import numpy as np
import pytest

from pathplan import SCENARIOS, Circle, Grid, PotentialField, World, normalise_shape, plan_apf
from pathplan.apf import LOCAL_MINIMUM, MAX_STEPS, REACHED, SHAPES
from pathplan.plotting import plot_apf

SQRT2 = math.sqrt(2.0)


def step_lengths(path):
    return np.hypot(*np.diff(path, axis=0).T)


# -- potential functions --------------------------------------------------------

@pytest.mark.parametrize(
    "name, expected",
    [("c", "conical"), ("Conical", "conical"), (" P ", "paraboloid"), ("Paraboloid", "paraboloid"),
     ("parabolic", "paraboloid"), ("COMBINED", "combined")],
)
def test_shape_names(name, expected):
    assert normalise_shape(name) == expected


def test_unknown_shape_is_rejected():
    with pytest.raises(ValueError):
        normalise_shape("xyz")


def test_attractive_formulas():
    world = World.from_size(20, 20)
    q = np.array([[3.0, 4.0], [0.0, 0.0], [12.0, 16.0]])  # distances 5, 0, 20 from the origin goal
    rho = np.array([5.0, 0.0, 20.0])
    cone = PotentialField(world, (0, 0), "conical", k_att=2.0)
    bowl = PotentialField(world, (0, 0), "paraboloid", k_att=2.0)
    both = PotentialField(world, (0, 0), "combined", k_att=2.0, switch_distance=5.0)
    assert np.allclose(cone.attractive(q), 2.0 * rho)
    assert np.allclose(bowl.attractive(q), 0.5 * 2.0 * rho**2)
    assert np.allclose(both.attractive(q), [25.0, 0.0, 2.0 * 5.0 * 20.0 - 25.0])
    # The combined shape is continuous at d*.
    eps = 1e-7
    near = both.attractive(np.array([[5.0 - eps, 0.0], [5.0 + eps, 0.0]]))
    assert abs(near[0] - near[1]) < 1e-5


def test_repulsive_formula_and_range():
    world = World.from_size(20, 20, [Circle(10, 10, 2.0)])
    field = PotentialField(world, (1, 1), k_rep=3.0, influence=2.5)
    s = 1.0  # one unit from the surface
    expected = 0.5 * 3.0 * (1 / s - 1 / 2.5) ** 2
    assert field.repulsive(np.array([13.0, 10.0])) == pytest.approx(expected)
    assert field.repulsive(np.array([10.0, 14.6])) == 0.0  # beyond the influence radius
    assert field.repulsive(np.array([10.0, 11.0])) == math.inf  # inside
    assert field.potential(np.array([25.0, 1.0])) == math.inf  # outside the world


@pytest.mark.parametrize("shape", SHAPES)
def test_gradient_matches_finite_differences(shape):
    sc = SCENARIOS["scattered"]
    field = PotentialField(sc.world, sc.goal, shape, k_att=1.3, k_rep=7.0, influence=2.5, switch_distance=6.0)
    rng = np.random.default_rng(3)
    checked = 0
    h = 1e-6
    while checked < 60:
        q = rng.uniform(0.5, 29.5, size=2)
        if sc.world.clearance(q) < 0.2 or abs(math.dist(q, sc.goal) - 6.0) < 0.01:
            continue
        numeric = np.array([
            (field.potential(q + e) - field.potential(q - e)) / (2 * h) for e in (np.array([h, 0]), np.array([0, h]))
        ])
        assert np.allclose(field.gradient(q), numeric, rtol=1e-5, atol=1e-6)
        checked += 1


# -- grid / world coordinates (issue #221) ---------------------------------------

@pytest.mark.parametrize("h", [0.5, 1.0, 2.0])
def test_first_and_last_cells_map_back_to_start_and_goal(h):
    world = World.from_size(24, 24, [Circle(12, 11, 2.5)])
    start, goal = (1.3, 1.7), (21.6, 22.9)
    result = plan_apf(world, start, goal, mode="grid", grid_size=h)
    assert result.status == REACHED, result.message
    assert math.dist(result.path[0], start) <= h * SQRT2 / 2 + 1e-12
    assert math.dist(result.path[-1], goal) <= h * SQRT2 / 2 + 1e-12
    grid = result.grid
    assert np.allclose(result.path[0], grid.to_world(grid.to_index(start)))


def test_grid_index_round_trip():
    grid = Grid(World(-3, 2, 7, 9), 0.5)
    assert grid.shape == (21, 15)
    nodes = grid.nodes()
    for i, j in [(0, 0), (20, 14), (7, 3)]:
        assert grid.to_index(nodes[i, j]) == (i, j)
        assert np.allclose(grid.to_world((i, j)), nodes[i, j])


# -- descent behaviour ----------------------------------------------------------

@pytest.mark.parametrize("mode", ["grid", "continuous"])
@pytest.mark.parametrize("shape", SHAPES)
def test_default_scenario_reaches_goal_collision_free(mode, shape):
    sc = SCENARIOS["scattered"]
    result = plan_apf(sc.world, sc.start, sc.goal, shape=shape, mode=mode)
    assert result.status == REACHED and result.success, result.message
    assert sc.world.path_free(result.path)
    if mode == "continuous":
        assert np.array_equal(result.path[0], sc.start) and np.array_equal(result.path[-1], sc.goal)
        assert np.all(step_lengths(result.path) <= 0.25 + 1e-12)
    else:  # 8-connected moves on the 0.5 grid
        lengths = step_lengths(result.path)
        assert np.all(np.isclose(lengths, 0.5) | np.isclose(lengths, 0.5 * SQRT2))
    # Every move but the final arrival lowers the potential, so the robot cannot cycle.
    field = PotentialField(sc.world, sc.goal, shape)
    u = field.potential(result.path[:-1])
    assert np.all(np.diff(u) < 0)


@pytest.mark.parametrize("mode", ["grid", "continuous"])
@pytest.mark.parametrize("shape", SHAPES)
def test_moves_in_negative_directions(mode, shape):
    # Issue #154: the goal lies down and to the left of the start, past an obstacle.
    world = World.from_size(25, 25, [Circle(12.5, 11.0, 2.0)])
    result = plan_apf(world, (20, 20), (5, 5), shape=shape, mode=mode, max_steps=500)
    assert result.status == REACHED, result.message
    assert world.path_free(result.path)
    moves = np.diff(result.path, axis=0)
    assert np.any(moves[:, 0] < 0) and np.any(moves[:, 1] < 0)
    assert result.final_distance <= 0.5 * SQRT2 / 2 + 1e-12


@pytest.mark.parametrize("mode", ["grid", "continuous"])
@pytest.mark.parametrize("shape", SHAPES)
def test_trap_is_reported_as_local_minimum(mode, shape):
    sc = SCENARIOS["cup"]
    result = plan_apf(sc.world, sc.start, sc.goal, shape=shape, mode=mode, max_steps=5000)
    assert result.status == LOCAL_MINIMUM and not result.success
    assert result.steps < 5000
    assert "local minimum" in result.message
    assert sc.world.path_free(result.path)
    assert result.final_distance > 5.0
    fig = plot_apf(PotentialField(sc.world, sc.goal, shape), sc.start, result)
    assert "local minimum" in fig.axes[0].get_title(loc="left")


@pytest.mark.parametrize("mode", ["grid", "continuous"])
def test_move_cap(mode):
    sc = SCENARIOS["scattered"]
    result = plan_apf(sc.world, sc.start, sc.goal, mode=mode, max_steps=5)
    assert result.status == MAX_STEPS
    assert result.steps == 5 and len(result.path) == 6
    assert "maximum of 5 moves" in result.message


def test_grid_size_is_honoured():
    # Issue #220: a coarser grid gives fewer, longer moves.
    sc = SCENARIOS["scattered"]
    fine = plan_apf(sc.world, sc.start, sc.goal, grid_size=0.5)
    coarse = plan_apf(sc.world, sc.start, sc.goal, grid_size=1.0)
    assert fine.success and coarse.success
    assert coarse.steps < fine.steps
    for result, h in ((fine, 0.5), (coarse, 1.0)):
        lengths = step_lengths(result.path)
        assert np.all(np.isclose(lengths, h) | np.isclose(lengths, h * SQRT2))


def test_shape_is_honoured():
    # Issue #220: the attractive shape changes the result.
    sc = SCENARIOS["scattered"]
    paths = {shape: plan_apf(sc.world, sc.start, sc.goal, shape=shape).path for shape in ("c", "Paraboloid")}
    assert not np.array_equal(paths["c"], paths["Paraboloid"]) or len(paths["c"]) != len(paths["Paraboloid"])


def test_runs_are_deterministic():
    sc = SCENARIOS["gap"]
    for mode in ("grid", "continuous"):
        a = plan_apf(sc.world, sc.start, sc.goal, mode=mode)
        b = plan_apf(sc.world, sc.start, sc.goal, mode=mode)
        assert a.status == b.status and np.array_equal(a.path, b.path)


@pytest.mark.parametrize(
    "kwargs, start",
    [
        ({}, (7.0, 5.0)),  # inside an obstacle
        ({}, (-1.0, 5.0)),  # outside the world
        ({"mode": "spiral"}, (2.0, 2.0)),
        ({"shape": "xyz"}, (2.0, 2.0)),
        ({"grid_size": 0.0}, (2.0, 2.0)),
        ({"grid_size": 40.0}, (2.0, 2.0)),
        ({"mode": "continuous", "step": -1.0}, (2.0, 2.0)),
        ({"k_att": 0.0}, (2.0, 2.0)),
        ({"influence": 0.0}, (2.0, 2.0)),
        ({"max_steps": -1}, (2.0, 2.0)),
    ],
)
def test_invalid_input(kwargs, start):
    sc = SCENARIOS["scattered"]
    with pytest.raises(ValueError):
        plan_apf(sc.world, start, sc.goal, **kwargs)


def test_start_snapping_into_obstacle_is_reported():
    world = World.from_size(10, 10, [Circle(4.0, 4.0, 1.0)])
    # (4.6, 4.95) is free, but on a 2.0 grid it snaps to the node (4, 4), the disc's centre.
    with pytest.raises(ValueError, match="smaller grid"):
        plan_apf(world, (4.6, 4.95), (9, 9), grid_size=2.0)
