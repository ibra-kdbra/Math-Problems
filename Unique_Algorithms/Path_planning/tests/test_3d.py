"""Three-dimensional planning: worlds, Bi-RRT, potential fields, plots, animations, command line and app."""

import math
import os
import subprocess
import sys

import numpy as np
import pytest
from conftest import PROJECT

from pathplan import (
    SCENARIOS,
    Grid,
    PotentialField,
    Sphere,
    World,
    World3D,
    neighbour_offsets,
    parse_obstacles,
    parse_spheres,
    path_length,
    plan_apf,
    plan_birrt,
    segment_hits_sphere,
    segment_sphere_distance,
    steer,
)
from pathplan.apf import LOCAL_MINIMUM, MAX_LATTICE_NODES, REACHED, SHAPES, descend_grid
from pathplan.birrt import Tree
from pathplan.plotting import animate_apf, animate_birrt, frame_counts, plot_apf, plot_birrt

SCENARIOS_3D = [n for n, s in SCENARIOS.items() if s.dim == 3]


# --- geometry -----------------------------------------------------------------------------------

def test_sphere_validation_and_parsing():
    with pytest.raises(ValueError):
        Sphere(0, 0, 0, 0)
    with pytest.raises(ValueError):
        Sphere(0, 0, float("nan"), 1)
    assert parse_spheres("1,2,3,4; 5, 6, 7, 8\n9,9,9,1") == (Sphere(1, 2, 3, 4), Sphere(5, 6, 7, 8), Sphere(9, 9, 9, 1))
    assert parse_spheres("none") == () and parse_obstacles("", 3) == ()
    for bad in ("1,2,3", "1,2,3,4,5", "a,b,c,d", "1,2,3,-1"):
        with pytest.raises(ValueError, match="bad obstacle"):
            parse_spheres(bad)
    with pytest.raises(ValueError):
        parse_obstacles("1,1,1", 4)


def test_world3d_rejects_wrong_obstacles_and_bad_bounds():
    with pytest.raises(ValueError):
        World3D.from_size(10, 10, 0)
    with pytest.raises(ValueError):
        World3D.from_size(10, 10, float("inf"))
    with pytest.raises(ValueError):
        World3D.from_size(10, 10, 10, [parse_obstacles("1,1,1", 2)[0]])  # a Circle in a 3-D world


def test_segment_sphere_distance_matches_dense_sampling():
    rng = np.random.default_rng(1)
    for _ in range(200):
        p, q, c = rng.uniform(-5, 5, (3, 3))
        t = np.linspace(0, 1, 4001)[:, None]
        sampled = np.min(np.linalg.norm(p + t * (q - p) - c, axis=1))
        assert segment_sphere_distance(p, q, c) == pytest.approx(sampled, abs=2e-3)
    ball = Sphere(0, 0, 0, 1)
    assert segment_hits_sphere((-2, 0.5, 0), (2, 0.5, 0), ball)
    assert not segment_hits_sphere((2, 0, 0), (3, 0, 0), ball)  # the line crosses the ball, the segment does not
    assert segment_hits_sphere((-2, 1, 0), (2, 1, 0), ball)  # tangent counts


def test_world3d_queries():
    w = World3D.from_size(10, 10, 10, [Sphere(5, 5, 5, 2)])
    assert w.dim == 3 and np.array_equal(w.upper, [10, 10, 10])
    assert w.point_free((1, 1, 1)) and not w.point_free((5, 5, 6.9)) and not w.point_free((5, 5, 11))
    assert w.clearance((5, 5, 9)) == pytest.approx(2.0)
    assert not w.segment_free((0, 5, 5), (10, 5, 5)) and w.segment_free((0, 0, 0), (10, 0, 10))
    assert not w.segment_free((1, 1, 1), (1, 1, 11))  # leaves the world
    assert w.path_free(np.array([[0, 0, 0], [0, 9, 0], [9, 9, 9]]))
    assert path_length(np.array([[0, 0, 0], [1, 2, 2]])) == pytest.approx(3.0)
    assert W2_equal_behaviour()


def W2_equal_behaviour():
    """The shared implementation gives the 2-D answers too."""
    w = World.from_size(10, 10, [])
    return w.dim == 2 and w.segment_free((0, 0), (10, 10))


def test_with_obstacles_keeps_bounds():
    w = World3D.from_size(4, 5, 6).with_obstacles([Sphere(1, 1, 1, 0.5)])
    assert len(w.obstacles) == 1 and w.zmax == 6


# --- Bi-RRT ----------------------------------------------------------------------------------------------

def test_steer_in_three_dimensions():
    q, hit = steer((0, 0, 0), (0, 0, 10), 2.0)
    assert not hit and np.allclose(q, [0, 0, 2])
    q, hit = steer((1, 1, 1), (2, 2, 2), 5.0)
    assert hit and np.allclose(q, [2, 2, 2])
    q, _ = steer((0, 0, 0), (3, 4, 12), 1.0)
    assert np.linalg.norm(q) == pytest.approx(1.0) and np.allclose(q, np.array([3, 4, 12]) / 13)


@pytest.mark.parametrize("name", SCENARIOS_3D)
@pytest.mark.parametrize("seed", [1, 2, 3])
def test_birrt_3d_finds_collision_free_paths(name, seed):
    sc = SCENARIOS[name]
    result = plan_birrt(sc.world, sc.start, sc.goal, seed=seed, max_iter=4000)
    assert result.success, result.message
    assert result.path.shape[1] == 3 and result.world is sc.world
    assert np.array_equal(result.path[0], sc.start) and np.array_equal(result.path[-1], sc.goal)
    assert sc.world.path_free(result.path) and sc.world.path_free(result.raw_path)
    assert result.length <= path_length(result.raw_path) + 1e-9
    for tree in (result.start_tree, result.goal_tree):
        assert tree.dim == 3
        edges = tree.edges()
        assert edges.shape[1:] == (2, 3)
        assert all(sc.world.segment_free(a, b) for a, b in edges)
        assert np.all(np.linalg.norm(edges[:, 1] - edges[:, 0], axis=1) <= 1.0 + 1e-9)


def test_tree_records_the_iteration_of_every_node():
    sc = SCENARIOS["wall3d"]
    result = plan_birrt(sc.world, sc.start, sc.goal, seed=4, max_iter=3000)
    for tree in (result.start_tree, result.goal_tree):
        born = np.array(tree.born)
        assert born[0] == 0 and np.all(np.diff(born) >= 0) and born.max() <= result.iterations
        assert len(tree.edges(upto=0)) == 0
        assert len(tree.edges(upto=result.iterations)) == len(tree) - 1
        half = result.iterations // 2
        assert len(tree.edges(upto=half)) == int(np.sum(born[1:] <= half))
    assert isinstance(Tree((0, 0, 0)).root, np.ndarray)


def test_birrt_3d_unreachable_goal_and_invalid_input():
    ring = [Sphere(10 + 4 * math.cos(a) * math.sin(b), 10 + 4 * math.sin(a) * math.sin(b), 10 + 4 * math.cos(b), 1.6)
            for a in np.linspace(0, 2 * math.pi, 12) for b in np.linspace(0.2, math.pi - 0.2, 7)]
    world = World3D.from_size(20, 20, 20, ring)
    result = plan_birrt(world, (1, 1, 1), (10, 10, 10), max_iter=300, seed=1)
    assert not result.success and result.path is None and result.iterations == 300
    sc = SCENARIOS["scattered3d"]
    for start, goal in (((2, 2), sc.goal), (sc.start, (1, 2, float("nan"))), (sc.start, (99, 1, 1)),
                        (sc.start, (8, 6, 9))):
        with pytest.raises(ValueError):
            plan_birrt(sc.world, start, goal)
    with pytest.raises(ValueError):
        plan_birrt(sc.world, sc.start, sc.goal, max_iter=10**12)


def test_birrt_3d_is_deterministic():
    sc = SCENARIOS["cup3d"]
    a = plan_birrt(sc.world, sc.start, sc.goal, seed=8)
    b = plan_birrt(sc.world, sc.start, sc.goal, seed=8)
    assert np.array_equal(a.path, b.path) and np.array_equal(a.start_tree.points, b.start_tree.points)


# --- artificial potential field -----------------------------------------------------------------------------

def test_neighbour_offsets():
    assert neighbour_offsets(2).shape == (8, 2) and neighbour_offsets(3).shape == (26, 3)
    assert not np.any(np.all(neighbour_offsets(3) == 0, axis=1))
    assert len({tuple(o) for o in neighbour_offsets(3)}) == 26


def test_3d_potential_formulas():
    w = World3D.from_size(20, 20, 20, [Sphere(10, 10, 10, 2)])
    field = PotentialField(w, (18, 18, 18), "paraboloid", k_att=2.0, k_rep=3.0, influence=2.0)
    q = np.array([10.0, 10.0, 13.0])  # distance 3 from the centre, s = 1
    rho2 = float(np.sum((q - 18) ** 2))
    expected = 0.5 * 2.0 * rho2 + 0.5 * 3.0 * (1 / 1.0 - 1 / 2.0) ** 2
    assert field.potential(q) == pytest.approx(expected)
    assert field.repulsive(np.array([10.0, 10.0, 16.0])) == 0.0  # beyond the influence radius
    assert np.isinf(field.potential(np.array([10.0, 10.0, 11.0])))  # inside the sphere
    assert np.isinf(field.potential(np.array([10.0, 10.0, 21.0])))  # outside the world
    assert field.potential(np.array([[1.0, 1, 1], [2.0, 2, 2]])).shape == (2,)
    with pytest.raises(ValueError):
        PotentialField(w, (1, 2), "conical")


@pytest.mark.parametrize("shape", SHAPES)
def test_3d_gradient_matches_finite_differences(shape):
    w = World3D.from_size(30, 30, 30, [Sphere(10, 10, 10, 2), Sphere(15, 12, 9, 1.5)])
    field = PotentialField(w, (25, 25, 25), shape, k_att=1.5, k_rep=4.0, influence=3.0, switch_distance=6.0)
    for q in ([12.5, 10.0, 11.0], [3.0, 4.0, 5.0], [24.0, 20.0, 18.0], [14.0, 12.0, 11.0]):
        q = np.array(q)
        numeric = np.array([(field.potential(q + e) - field.potential(q - e)) / 2e-6
                            for e in np.eye(3) * 1e-6])
        np.testing.assert_allclose(field.gradient(q), numeric, rtol=1e-4, atol=1e-5)
    with pytest.raises(ValueError):
        field.gradient(np.array([10.0, 10.0, 10.5]))


def test_3d_grid_mapping():
    w = World3D.from_size(10, 6, 4)
    grid = Grid(w, 0.5)
    assert grid.shape == (21, 13, 9) and grid.n_nodes == 21 * 13 * 9
    assert grid.to_index((10, 6, 4)) == (20, 12, 8) and grid.to_index((0.26, 0.24, 0)) == (1, 0, 0)
    assert np.allclose(grid.to_world((2, 4, 6)), [1.0, 2.0, 3.0])
    assert grid.nodes().shape == (21, 13, 9, 3)
    with pytest.raises(ValueError):
        Grid(w, 10.0)
    big = Grid(World3D.from_size(100, 100, 100), 0.1)  # 1e9 nodes: usable for a descent, not for a listing
    assert big.n_nodes > MAX_LATTICE_NODES
    with pytest.raises(ValueError, match="limit"):
        big.nodes()


@pytest.mark.parametrize("mode", ["grid", "continuous"])
@pytest.mark.parametrize("shape", SHAPES)
def test_default_3d_scenario_reaches_goal(mode, shape):
    sc = SCENARIOS["scattered3d"]
    result = plan_apf(sc.world, sc.start, sc.goal, shape=shape, mode=mode)
    assert result.status == REACHED, result.message
    assert result.path.shape[1] == 3 and sc.world.path_free(result.path)
    field = PotentialField(sc.world, sc.goal, shape)
    assert np.all(np.diff(field.potential(result.path[:-1])) < 0)  # strictly descending, no cycling
    assert result.potential is not None and len(result.potential) == len(result.path)
    assert np.allclose(result.potential[:-1], field.potential(result.path[:-1]))
    if mode == "grid":
        lengths = np.linalg.norm(np.diff(result.path, axis=0), axis=1)
        assert np.all(lengths <= 0.5 * math.sqrt(3) + 1e-9) and result.grid.shape == (61, 61, 61)
        assert result.potential_grid.shape == (61, 61, 61)


@pytest.mark.parametrize("name", ["wall3d", "cup3d"])
@pytest.mark.parametrize("mode", ["grid", "continuous"])
def test_3d_traps_are_reported(name, mode):
    sc = SCENARIOS[name]
    result = plan_apf(sc.world, sc.start, sc.goal, mode=mode, max_steps=3000)
    assert result.status == LOCAL_MINIMUM and "local minimum" in result.message
    assert sc.world.path_free(result.path) and result.final_distance > 5.0
    assert "(" in result.message and result.message.count(",") >= 3  # the stuck position has three coordinates


def test_grid_descent_on_a_huge_lattice_only_pays_for_the_path():
    world = World3D.from_size(300, 300, 300, [Sphere(150, 150, 150, 20)])
    result = descend_grid(PotentialField(world, (290, 290, 290), "paraboloid"), (10, 10, 10), 1.0, 2000)
    assert result.steps < 2000 and result.status in (REACHED, LOCAL_MINIMUM)
    with pytest.raises(ValueError):
        result.potential_grid  # noqa: B018  (27 million nodes: refused)


def test_apf_3d_validation():
    sc = SCENARIOS["scattered3d"]
    for kwargs in ({"start": (2, 2)}, {"goal": (1, 1, float("inf"))}, {"start": (8, 6, 9)}, {"max_steps": 10**9}):
        args = {"start": sc.start, "goal": sc.goal, "max_steps": 10, **kwargs}
        with pytest.raises(ValueError):
            plan_apf(sc.world, args.pop("start"), args.pop("goal"), **args)


# --- plots and animations -----------------------------------------------------------------------------------

def test_frame_counts():
    assert frame_counts(10, 4) == [0, 3, 7, 10] and frame_counts(2, 50) == [0, 1, 2] and frame_counts(0, 5)[-1] == 0


def test_3d_plots_have_view_projections_and_profile():
    sc = SCENARIOS["wall3d"]
    rrt = plot_birrt(sc.world, plan_birrt(sc.world, sc.start, sc.goal, seed=1))
    assert len(rrt.axes) == 3 and rrt.axes[0].name == "3d"
    assert rrt.axes[0].get_title(loc="left").startswith("Bi-RRT: path length")
    field = PotentialField(sc.world, sc.goal)
    apf = plot_apf(field, sc.start, plan_apf(sc.world, sc.start, sc.goal, max_steps=500))
    assert len(apf.axes) == 4 and "local minimum" in apf.axes[0].get_title(loc="left")
    assert len(plot_apf(field, sc.start, plan_apf(sc.world, sc.start, sc.goal), profile=False).axes) == 3


def test_partial_replay_draws_fewer_edges_and_no_path():
    sc = SCENARIOS["scattered3d"]
    result = plan_birrt(sc.world, sc.start, sc.goal, seed=2)
    part = plot_birrt(sc.world, result, upto=result.iterations // 2)
    assert "iteration" in part.axes[0].get_title(loc="left")
    labels = [t.get_text() for t in part.axes[0].get_legend().get_texts()]
    assert "path" not in labels and "start tree" in labels


@pytest.mark.parametrize("name", ["scattered", "scattered3d"])
def test_animations_are_gifs(tmp_path, name):
    sc = SCENARIOS[name]
    rrt = plan_birrt(sc.world, sc.start, sc.goal, seed=1)
    animate_birrt(sc.world, rrt, tmp_path / "sub" / "rrt.gif", frames=4)
    field = PotentialField(sc.world, sc.goal)
    animate_apf(field, sc.start, plan_apf(sc.world, sc.start, sc.goal, grid_size=1.0), tmp_path / "apf.gif", frames=4)
    for f in ("sub/rrt.gif", "apf.gif"):
        assert (tmp_path / f).read_bytes()[:3] == b"GIF"


# --- command line and app ---------------------------------------------------------------------------------

def run(script, *args, cwd):
    env = {**os.environ, "MPLBACKEND": "Agg", "PYTHONDONTWRITEBYTECODE": "1"}
    return subprocess.run([sys.executable, str(PROJECT / script), *args], cwd=cwd, env=env,
                          capture_output=True, text=True, timeout=120)


def test_cli_3d_default_and_scenarios(tmp_path, project_untouched):
    proc = run("bi_rrt.py", "--dim", "3", "--seed", "1", "--save", "rrt3.png", cwd=tmp_path)
    assert proc.returncode == 0, proc.stderr
    assert "Path found" in proc.stdout and (tmp_path / "rrt3.png").read_bytes()[:4] == b"\x89PNG"
    proc = run("bi_rrt.py", "--scenario", "wall3d", "--seed", "2", cwd=tmp_path)  # the scenario implies --dim 3
    assert proc.returncode == 0 and "Path found" in proc.stdout
    proc = run("pf.py", "--scenario", "scattered3d", "--save", "apf3.svg", "--view", "30", "-40", cwd=tmp_path)
    assert proc.returncode == 0, proc.stderr
    assert "Reached the goal" in proc.stdout and (tmp_path / "apf3.svg").exists()
    proc = run("pf.py", "--dim", "3", "-m", "continuous", "--scenario", "cup3d", "--no-profile", cwd=tmp_path)
    assert proc.returncode == 1 and "Stuck in a local minimum" in proc.stdout


def test_cli_3d_custom_world_and_animation(tmp_path):
    args = ["--dim", "3", "--size", "20", "10", "10", "--obstacles", "10,5,5,2", "--start", "1", "5", "5",
            "--goal", "19", "5", "5.5"]
    proc = run("pf.py", *args, "--animate", "out/apf.gif", "--frames", "3", cwd=tmp_path)
    assert proc.returncode == 0, proc.stdout + proc.stderr
    assert (tmp_path / "out" / "apf.gif").read_bytes()[:3] == b"GIF"
    assert "No display" not in proc.stdout
    proc = run("bi_rrt.py", *args, "--seed", "3", cwd=tmp_path)
    assert proc.returncode == 0, proc.stdout + proc.stderr


@pytest.mark.parametrize("script, args", [
    ("pf.py", ["--dim", "3", "--start", "1", "2"]),
    ("pf.py", ["--dim", "2", "--scenario", "cup3d"]),
    ("pf.py", ["--dim", "3", "--size", "5", "5"]),
    ("pf.py", ["--scenario", "wall3d", "--obstacles", "1,2,3"]),  # circles in a 3-D world
    ("pf.py", ["--dim", "3", "--start", "7", "6", "9"]),  # inside a sphere of the default 3-D world
    ("pf.py", ["--frames", "1"]),
    ("bi_rrt.py", ["--dim", "3", "--goal", "1", "2"]),
    ("bi_rrt.py", ["--dim", "4"]),
    ("bi_rrt.py", ["--frames", "9999", "--animate", "x.gif"]),
])
def test_cli_3d_bad_arguments(tmp_path, script, args):
    proc = run(script, *args, cwd=tmp_path)
    assert proc.returncode == 2 and "error:" in proc.stderr and "Traceback" not in proc.stderr
    assert list(tmp_path.iterdir()) == []


def test_help_lists_the_3d_options(tmp_path):
    for script in ("pf.py", "bi_rrt.py"):
        out = run(script, "--help", cwd=tmp_path).stdout
        for option in ("--dim", "--animate", "--frames", "--view", "scattered3d"):
            assert option in out
