"""Call-signature compatibility, the object API, vectorised objectives, plots and the command line."""

import pathlib
import subprocess
import sys

import numpy as np
import pytest

from benchmarks import (
    FUNCTIONS,
    ackley,
    griewank,
    himmelblau,
    rastrigin,
    six_hump_camel,
    sphere,
    styblinski_tang,
)
from MH_flower_pollination_algorithm import (
    DEFAULTS,
    FlowerPollination,
    FPAResult,
    flower_pollination_algorithm,
    main,
)

PROJECT = pathlib.Path(__file__).resolve().parents[1]
SCRIPT = PROJECT / "MH_flower_pollination_algorithm.py"


# --- accepted call signatures --------------------------------------------------------------

def test_positional_order_flowers_p_gamma_lamb_min_max_generations_target():
    positional = flower_pollination_algorithm(20, 0.7, 0.2, 1.4, [-3, -3], [3, 3], 60, sphere, seed=4)
    keywords = flower_pollination_algorithm(
        flowers=20, p=0.7, gamma=0.2, lamb=1.4, min_values=[-3, -3], max_values=[3, 3],
        generations=60, target_function=sphere, seed=4)
    np.testing.assert_array_equal(positional, keywords)


def test_generations_is_an_alias_of_iterations():
    a = flower_pollination_algorithm(sphere, generations=40, seed=3)
    b = flower_pollination_algorithm(sphere, iterations=40, seed=3)
    c = flower_pollination_algorithm(sphere, generations=40, iterations=40, seed=3)
    np.testing.assert_array_equal(a, b)
    np.testing.assert_array_equal(a, c)
    with pytest.raises(TypeError):
        flower_pollination_algorithm(sphere, generations=40, iterations=41)


def test_target_function_first_positional_is_still_accepted():
    a = flower_pollination_algorithm(sphere, flowers=10, iterations=30, seed=1)
    b = flower_pollination_algorithm(flowers=10, iterations=30, target_function=sphere, seed=1)
    np.testing.assert_array_equal(a, b)
    with pytest.raises(TypeError):
        flower_pollination_algorithm(sphere, target_function=sphere)
    with pytest.raises(TypeError):
        flower_pollination_algorithm(flowers=10)


def test_small_population_settings_are_accepted():
    # flowers=3, gamma=0.5, lamb=1.4, 50 generations, bounds -5 and 5, the settings of a small textbook run.
    result = flower_pollination_algorithm(flowers=3, p=0.8, gamma=0.5, lamb=1.4, min_values=-5, max_values=5,
                                          generations=50, target_function=sphere, seed=0)
    assert result.shape == (3,)  # scalar bounds: two variables by default
    assert result[-1] == pytest.approx(sphere(result[:-1]))


def test_scalar_bounds_and_dimensions():
    result = flower_pollination_algorithm(sphere, min_values=-2, max_values=3, dimensions=4, iterations=30, seed=1)
    assert result.shape == (5,)
    assert np.all(result[:-1] >= -2) and np.all(result[:-1] <= 3)
    mixed = flower_pollination_algorithm(sphere, min_values=-2, max_values=[1, 2, 3], iterations=10, seed=1)
    assert mixed.shape == (4,)
    with pytest.raises(ValueError):
        flower_pollination_algorithm(sphere, min_values=[-1, -1], max_values=[1, 1], dimensions=3)


def test_documented_defaults():
    assert DEFAULTS["flowers"] == 25 and DEFAULTS["iterations"] == 500
    assert DEFAULTS["p"] == 0.8 and DEFAULTS["gamma"] == 0.1 and DEFAULTS["lamb"] == 1.5
    opt = FlowerPollination(sphere)
    assert (opt.flowers, opt.iterations, opt.dimensions) == (25, 500, 2)
    np.testing.assert_array_equal(opt.lower, [-5, -5])


@pytest.mark.parametrize("kwargs", [
    dict(gamma=-1.0),
    dict(gamma=float("nan")),
    dict(min_values=[float("-inf")], max_values=[1.0]),
    dict(flowers=10**9),
    dict(iterations=10**12),
    dict(dimensions=10**9),
])
def test_unreasonable_values_are_rejected(kwargs):
    with pytest.raises(ValueError):
        FlowerPollination(sphere, **kwargs)


# --- object API and vectorised objectives --------------------------------------------------------------

def test_result_fields_and_history():
    result = FlowerPollination(rastrigin, iterations=60, seed=5).run()
    assert isinstance(result, FPAResult)
    assert result.history.shape == (61,) == result.mean_history.shape
    assert np.all(np.diff(result.history) <= 0)           # the best never gets worse
    assert result.history[-1] == result.fun
    assert np.all(result.mean_history >= result.history)  # the mean is never below the best
    assert result.nfev == 25 * 61
    np.testing.assert_array_equal(result.as_array(), np.append(result.x, result.fun))


def test_vectorized_objective_gives_the_same_run():
    a = FlowerPollination(rastrigin, min_values=[-5.12] * 6, max_values=[5.12] * 6, iterations=80, seed=9).run()
    calls = []

    def batch(points):
        calls.append(points.shape)
        return rastrigin(points)

    b = FlowerPollination(batch, min_values=[-5.12] * 6, max_values=[5.12] * 6, iterations=80, seed=9,
                          vectorized=True).run()
    np.testing.assert_array_equal(a.x, b.x)
    np.testing.assert_array_equal(a.history, b.history)
    assert calls == [(25, 6)] * 81
    with pytest.raises(ValueError):
        FlowerPollination(lambda X: 1.0, vectorized=True, iterations=1).run()


def test_nan_objective_counts_as_infinite():
    def objective(x):
        return float("nan") if x[0] > 0 else float(x @ x)

    result = FlowerPollination(objective, iterations=60, seed=1).run()
    assert np.isfinite(result.fun)


def test_snapshots_for_animations():
    result = FlowerPollination(sphere, iterations=50, seed=2).run(snapshot_every=10)
    assert len(result.snapshots) == 6  # generations 0, 10, ..., 50
    assert all(s.shape == (25, 2) for s in result.snapshots)
    assert FlowerPollination(sphere, iterations=5, seed=2).run().snapshots == []


# --- benchmark library ------------------------------------------------------------------------------

def test_benchmarks_batch_equals_pointwise_and_known_minima():
    rng = np.random.default_rng(0)
    for name, spec in FUNCTIONS.items():
        lo, hi = spec.bounds(max(spec.default_dim, spec.min_dim))
        x = lo + rng.random((7, lo.size)) * (hi - lo)
        np.testing.assert_allclose(spec.batch(x), [spec.function(row) for row in x], rtol=1e-12, err_msg=name)
    assert ackley(np.zeros(5)) == pytest.approx(0.0, abs=1e-12)
    assert griewank(np.zeros(3)) == 0.0
    assert himmelblau([3.0, 2.0]) == 0.0 and himmelblau([-2.805118, 3.131312]) == pytest.approx(0.0, abs=1e-8)
    assert styblinski_tang(np.full(3, -2.903534)) == pytest.approx(FUNCTIONS["styblinski_tang"].minimum(3), abs=1e-4)
    assert six_hump_camel([[0.08984201, -0.7126564]]).shape == (1,)


def test_each_function_is_solved_in_its_default_dimension():
    for name, spec in FUNCTIONS.items():
        dim = spec.default_dim
        lo, hi = spec.bounds(dim)
        out = FlowerPollination(spec.batch, min_values=lo, max_values=hi, iterations=1500, seed=3,
                                vectorized=True).run()
        tolerance = 0.5 if name == "griewank" else 1e-2
        assert out.fun - spec.minimum(dim) < tolerance, name


# --- command line and plots ------------------------------------------------------------------------

def run_cli(*args):
    return subprocess.run([sys.executable, str(SCRIPT), *args], cwd=PROJECT, capture_output=True,
                          text=True, timeout=120, env={"MPLBACKEND": "Agg", "PATH": ""})


def test_help_and_list():
    out = run_cli("--help")
    assert out.returncode == 0
    for option in ("--function", "--dim", "--flowers", "--generations", "--switch-probability", "--gamma",
                   "--lamb", "--seed", "--runs", "--plot", "--animate", "--list"):
        assert option in out.stdout
    listing = run_cli("--list")
    assert listing.returncode == 0 and "rastrigin" in listing.stdout and "himmelblau" in listing.stdout


def test_cli_single_function_and_runs(capsys):
    assert main(["-f", "sphere", "-d", "3", "-i", "400", "--seed", "2"]) == 0
    line = capsys.readouterr().out
    assert line.startswith("sphere") and "D=3" in line
    assert main(["-f", "sphere", "-d", "3", "-i", "200", "--runs", "4"]) == 0
    summary = capsys.readouterr().out
    assert "median" in summary and "over 4 runs" in summary


def test_cli_rejects_bad_input():
    for args in (["-f", "nope"], ["-d", "0"], ["-p", "2"], ["--lamb", "0"], ["-n", "x"],
                 ["-f", "rosenbrock", "-d", "1"], ["--plot", "x.png"], ["-f", "sphere", "--animate", "x.gif"]):
        out = run_cli(*args)
        assert out.returncode == 2, args
        assert "Traceback" not in out.stderr


def test_cli_plot_and_animation(tmp_path):
    png = tmp_path / "sub" / "fpa.png"
    gif = tmp_path / "fpa.gif"
    out = run_cli("-f", "himmelblau", "-i", "60", "--plot", str(png), "--animate", str(gif))
    assert out.returncode == 0, out.stderr
    assert png.read_bytes()[:8] == b"\x89PNG\r\n\x1a\n"
    assert gif.read_bytes()[:3] == b"GIF"
    assert sorted(p.name for p in tmp_path.rglob("*") if p.is_file()) == ["fpa.gif", "fpa.png"]


def test_plot_functions_work_for_non_2d_runs():
    from fpa_plots import summary_figure

    spec = FUNCTIONS["sphere"]
    result = FlowerPollination(spec.batch, dimensions=5, iterations=30, seed=0, vectorized=True).run()
    fig = summary_figure(spec, 5, result)
    assert len(fig.axes) == 1
