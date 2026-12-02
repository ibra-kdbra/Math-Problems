"""Call conventions (positional order, aliases), the result object, vectorised objectives, plots and the CLI."""

import pathlib
import pickle
import subprocess
import sys

import numpy as np
import pytest

import benchmarks
from benchmarks import FUNCTIONS, RastriginFunc, StyblinskiTangFunc, ackley, himmelblau, rastrigin, sphere
from FireflyAlgorithm import FireflyAlgorithm, FireflyResult, main

PROJECT = pathlib.Path(__file__).resolve().parents[1]
SCRIPT = PROJECT / "FireflyAlgorithm.py"


# --- the call from the README: FireflyAlgorithm(D, Lb, Ub, n, alpha, beta0, gamma, theta, iter_max, func) ----------

def test_readme_example_with_f_of_x_and_d_signature():
    def test_fn(X, D):
        x1 = X[0]
        x2 = X[1]
        return x1**2 - x1 * x2 + x2**2 + 2 * x1 + 4 * x2 + 3

    FA = FireflyAlgorithm(2, -5, 5, 5, 1.0, 1.0, 0.01, 0.97, 1000, test_fn, seed=1)
    ans = FA.doRun()
    assert ans == pytest.approx(-19 / 3, abs=1e-6)
    assert f"Minimal {ans:.4f}" == "Minimal -6.3333"


def test_f_of_x_and_d_with_loops_as_written_in_the_readme():
    def rastrigin_func(X, D):
        funsum = 0
        for i in range(D):
            x = X[i]
            funsum += x**2 - 10 * np.cos(2 * np.pi * x)
        funsum += 10 * D
        return funsum

    def styblinski_tang_func(X, D):
        funsum = 0
        for i in range(D):
            x = X[i]
            funsum += (x**4) - 16 * (x**2) + 5 * x
        funsum *= 0.5
        return funsum

    ras = FireflyAlgorithm(2, -5.12, 5.12, 20, 1.0, 1.0, 0.01, 0.97, 300, rastrigin_func, seed=1).doRun()
    assert ras < 1e-3
    st = FireflyAlgorithm(2, -5, 5, 20, 1.0, 1.0, 0.01, 0.97, 300, styblinski_tang_func, seed=1).doRun()
    assert st < -78.3


def test_the_dimension_is_passed_to_two_argument_objectives_only():
    seen = []

    def two(X, D):
        seen.append(("two", D, X.shape))
        return float(X @ X)

    def one(x):
        seen.append(("one", x.shape))
        return float(x @ x)

    def with_default(x, scale=2.0):  # a second parameter with a default is not the dimension
        seen.append(("default", scale))
        return float(x @ x)

    for f in (two, one, with_default):
        FireflyAlgorithm(3, -1, 1, 4, max_iterations=1, objective_function=f, seed=0).run()
    kinds = {s[0] for s in seen}
    assert kinds == {"two", "one", "default"}
    assert ("two", 3, (3,)) in seen and ("one", (3,)) in seen and ("default", 2.0) in seen
    # Explicit override.
    calls = []
    FireflyAlgorithm(2, -1, 1, 3, max_iterations=0, objective_function=lambda x, d=0: calls.append(d) or 0.0,
                     pass_dimension=True, seed=0).run()
    assert calls == [2, 2, 2]


def test_alias_keyword_names_are_accepted():
    a = FireflyAlgorithm(D=3, Lb=-2, Ub=2, n=10, alpha=1.0, beta0=1.0, gamma=0.01, theta=0.97,
                         iter_max=40, func=sphere, seed=5).run()
    b = FireflyAlgorithm(dimensions=3, lower_bound=-2, upper_bound=2, population=10, alpha=1.0, beta0=1.0,
                         gamma=0.01, theta=0.97, max_iterations=40, objective_function=sphere, seed=5).run()
    c = FireflyAlgorithm(3, -2, 2, 10, 1.0, 1.0, 0.01, 0.97, 40, sphere, seed=5).run()
    np.testing.assert_array_equal(a.x, b.x)
    np.testing.assert_array_equal(a.x, c.x)
    with pytest.raises(TypeError):
        FireflyAlgorithm(3, -2, 2, 10, n=11, objective_function=sphere)
    with pytest.raises(TypeError):
        FireflyAlgorithm(3, -2, 2, 10, iter_max=5, max_iterations=6, objective_function=sphere)
    # The dimension may be left out when a bound is a sequence.
    assert FireflyAlgorithm(Lb=[-1, -1], Ub=[1, 1], func=sphere).dimensions == 2
    with pytest.raises(TypeError):
        FireflyAlgorithm(Lb=-1, Ub=1, func=sphere)


# --- the result of doRun() -------------------------------------------------------------------

def test_result_is_the_best_value_and_still_unpacks():
    result = FireflyAlgorithm(2, -5, 5, 10, 1.0, 1.0, 0.01, 0.97, 100, benchmarks.quadratic, seed=2).doRun()
    assert isinstance(result, FireflyResult) and isinstance(result, float)
    assert result == result.fun == result[1] and result < -6.0 and result + 1 < -5.0
    best_x, best_f, history = result
    assert best_f == result and best_x is result.x and history is result.history
    assert len(result) == 3 and len(history) == 101
    assert "Minimal" in f"Minimal {result:.4f}" and f"{result}" == str(float(result))
    assert benchmarks.quadratic(best_x) == pytest.approx(best_f)
    assert result[0] is result.x and result[:2][1] == best_f
    clone = pickle.loads(pickle.dumps(result))
    assert float(clone) == float(result) and np.array_equal(clone.x, result.x)
    assert "FireflyResult" in repr(result)


def test_result_collects_mean_history_and_evaluations():
    result = FireflyAlgorithm(3, -2, 2, 12, max_iterations=30, objective_function=sphere, seed=0).run()
    assert result.nfev == 12 * 31
    assert result.mean_history.shape == (31,) and np.all(result.mean_history >= result.history - 1e-12)
    assert result.snapshots == []


def test_snapshots_for_animations():
    result = FireflyAlgorithm(2, -2, 2, 7, max_iterations=25, objective_function=sphere, seed=0).run(
        snapshot_every=10)
    assert len(result.snapshots) == 4  # generations 0, 10, 20 and the last (25)
    assert all(s.shape == (7, 2) for s in result.snapshots)


# --- vectorised objectives and the vectorised move ---------------------------------------------------

def test_vectorized_objective_gives_the_same_run():
    kwargs = {"max_iterations": 60, "seed": 4}
    a = FireflyAlgorithm(5, -5.12, 5.12, 15, 1.0, 1.0, 0.01, 0.97, objective_function=rastrigin, **kwargs).run()
    calls = []

    def batch(points):
        calls.append(points.shape)
        return rastrigin(points)

    b = FireflyAlgorithm(5, -5.12, 5.12, 15, 1.0, 1.0, 0.01, 0.97, objective_function=batch, vectorized=True,
                         **kwargs).run()
    np.testing.assert_array_equal(a.x, b.x)
    np.testing.assert_array_equal(a.history, b.history)
    assert calls == [(15, 5)] * 61
    with pytest.raises(ValueError):
        FireflyAlgorithm(2, -1, 1, 5, objective_function=lambda X: 1.0, vectorized=True, max_iterations=1).run()
    with pytest.raises(ValueError):
        FireflyAlgorithm(2, -1, 1, 5, objective_function=sphere, vectorized=True, pass_dimension=True)


def test_batched_and_unbatched_random_draws_agree(monkeypatch):
    def run():
        return FireflyAlgorithm(4, -5, 5, 12, 1.0, 1.0, 0.01, 0.97, 40, rastrigin, seed=8).run()

    batched = run()
    monkeypatch.setattr(FireflyAlgorithm, "BATCH_LIMIT", 0)
    unbatched = run()
    np.testing.assert_allclose(batched.x, unbatched.x, atol=1e-12)
    np.testing.assert_allclose(batched.history, unbatched.history, atol=1e-12)


def test_move_matches_a_straightforward_double_loop():
    """The sorted, sliced move equals Yang's ``for i: for j:`` loop written out directly."""
    rng = np.random.default_rng(3)
    n, d, alpha = 9, 3, 0.4
    fa = FireflyAlgorithm(d, -5, 5, n, alpha, 1.0, 0.05, 0.97, 1, sphere, seed=11)
    x = rng.uniform(-5, 5, (n, d))
    f = np.array([sphere(row) for row in x])
    got, brightest = fa._move(x, f, alpha)

    # Reference with an identically seeded generator: draws are consumed per attractor j
    # (dimmest first), one row per mover in index order.
    ref_rng = np.random.default_rng(11)
    new = x.copy()
    width = np.full(d, 10.0)
    for j in np.argsort(f, kind="stable")[::-1]:
        movers = [i for i in range(n) if f[i] > f[j]]
        if not movers:
            continue
        noise = alpha * (ref_rng.random((len(movers), d)) - 0.5) * width
        for row, i in enumerate(movers):
            r2 = float(np.sum((x[j] - new[i]) ** 2))
            new[i] = new[i] + np.exp(-0.05 * r2) * (x[j] - new[i]) + noise[row]
    top = f == f.min()
    new[top] += alpha * (ref_rng.random((int(top.sum()), d)) - 0.5) * width
    np.testing.assert_allclose(got, np.clip(new, -5, 5), atol=1e-12)
    np.testing.assert_array_equal(brightest, top)


@pytest.mark.parametrize("kwargs", [
    {"gamma": float("nan")},
    {"alpha": float("inf")},
    {"population": 10**7},
    {"max_iterations": 10**12},
    {"dimensions": 10**7},
    {"lower_bound": float("-inf")},
    {"theta": 0.0},
    {"theta": 1.5},
])
def test_unreasonable_values_are_rejected(kwargs):
    base = {"dimensions": 2, "lower_bound": -1, "upper_bound": 1, "objective_function": sphere}
    with pytest.raises(ValueError):
        FireflyAlgorithm(**{**base, **kwargs})


# --- benchmark library --------------------------------------------------------------------------------

def test_benchmarks_batch_equals_pointwise():
    rng = np.random.default_rng(0)
    for name, spec in FUNCTIONS.items():
        lo, hi = spec.bounds(max(spec.default_dim, spec.min_dim))
        x = lo + rng.random((6, lo.size)) * (hi - lo)
        np.testing.assert_allclose(spec.batch(x), [spec.function(row) for row in x], rtol=1e-12, err_msg=name)


def test_legacy_function_names_with_the_dimension_argument():
    x = np.array([-2.903534, -2.903534, 5.0])
    assert StyblinskiTangFunc(x, 2) == pytest.approx(-78.33233, abs=1e-3)   # only the first D coordinates count
    assert RastriginFunc(np.array([0.0, 0.0, 9.0]), 2) == pytest.approx(0.0, abs=1e-12)
    assert RastriginFunc(np.zeros(4)) == pytest.approx(0.0, abs=1e-12)
    assert benchmarks.test(np.array([-8 / 3, -10 / 3]), 2) == pytest.approx(-19 / 3)
    assert ackley(np.zeros(3)) == pytest.approx(0.0, abs=1e-12) and himmelblau([3.0, 2.0]) == 0.0


def test_each_function_is_solved_in_its_default_dimension():
    for name, spec in FUNCTIONS.items():
        dim = spec.default_dim
        lo, hi = spec.bounds(dim)
        width = float(np.max(hi - lo))
        fa = FireflyAlgorithm(dim, lo, hi, 25, 0.5, 1.0, 1.0 / width**2, 0.97, 500, spec.batch,
                              seed=3, vectorized=True)
        assert float(fa.run()) - spec.minimum(dim) < (0.5 if name == "griewank" else 1e-2), name


# --- command line and plots -------------------------------------------------------------------------------

def run_cli(*args):
    return subprocess.run([sys.executable, str(SCRIPT), *args], cwd=PROJECT, capture_output=True,
                          text=True, timeout=120, env={"MPLBACKEND": "Agg", "PATH": ""})


def test_importing_has_no_side_effects():
    out = subprocess.run([sys.executable, "-c", "import FireflyAlgorithm"], cwd=PROJECT,
                         capture_output=True, text=True, timeout=30)
    assert out.returncode == 0 and out.stdout == "" and out.stderr == ""


def test_help_and_list():
    out = run_cli("--help")
    assert out.returncode == 0
    for option in ("--function", "--dim", "--population", "--iterations", "--alpha", "--beta0", "--gamma",
                   "--theta", "--seed", "--runs", "--plot", "--animate", "--list"):
        assert option in out.stdout
    listing = run_cli("--list")
    assert listing.returncode == 0 and "rastrigin" in listing.stdout and "quadratic" in listing.stdout


def test_cli_single_function_and_runs(capsys):
    assert main(["-f", "quadratic", "-i", "300", "-n", "10"]) == 0
    assert capsys.readouterr().out.startswith("quadratic")
    assert main(["-f", "sphere", "-d", "3", "-i", "100", "--runs", "4"]) == 0
    summary = capsys.readouterr().out
    assert "median" in summary and "over 4 runs" in summary


def test_cli_rejects_bad_input():
    for args in (["-f", "nope"], ["-d", "0"], ["--theta", "2"], ["--gamma", "-1"], ["-n", "x"],
                 ["-f", "rosenbrock", "-d", "1"], ["--plot", "x.png"], ["-f", "sphere", "--animate", "x.gif"]):
        out = run_cli(*args)
        assert out.returncode == 2, args
        assert "Traceback" not in out.stderr


def test_cli_plot_and_animation(tmp_path):
    png = tmp_path / "sub" / "ff.png"
    gif = tmp_path / "ff.gif"
    out = run_cli("-f", "himmelblau", "-i", "60", "--plot", str(png), "--animate", str(gif))
    assert out.returncode == 0, out.stderr
    assert png.read_bytes()[:8] == b"\x89PNG\r\n\x1a\n"
    assert gif.read_bytes()[:3] == b"GIF"
    assert sorted(p.name for p in tmp_path.rglob("*") if p.is_file()) == ["ff.gif", "ff.png"]


def test_plots_for_higher_dimensions():
    from ff_plots import summary_figure

    spec = FUNCTIONS["sphere"]
    result = FireflyAlgorithm(5, -5, 5, 10, max_iterations=20, objective_function=spec.batch, vectorized=True,
                              seed=0).run()
    assert len(summary_figure(spec, 5, result).axes) == 1
