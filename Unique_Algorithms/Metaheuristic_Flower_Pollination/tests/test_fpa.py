"""Tests for the Flower Pollination Algorithm (run with ``python3 -m pytest``)."""

import pathlib
import subprocess
import sys

import numpy as np
import pytest

from benchmarks import rastrigin, rosenbrock, six_hump_camel, sphere
from MH_flower_pollination_algorithm import (
    flower_pollination_algorithm,
    levy_steps,
    mantegna_sigma,
)

PROJECT = pathlib.Path(__file__).resolve().parents[1]
CAMEL_MIN = -1.031628453489877
# Settings of issue #153: 25 flowers, gamma=0.1, lambda=1.5, p=0.8.
SETTINGS = dict(flowers=25, gamma=0.1, lamb=1.5, p=0.8)


def best_values(func, bounds, iterations, seeds=range(5), **overrides):
    lo, hi = zip(*bounds, strict=False)
    params = {**SETTINGS, **overrides}
    return np.array([
        flower_pollination_algorithm(func, min_values=lo, max_values=hi,
                                     iterations=iterations, seed=s, **params)[-1]
        for s in seeds
    ])


# --- benchmark helpers ------------------------------------------------------

def test_rosenbrock_any_dimension():
    assert rosenbrock([1.0] * 5) == 0.0
    assert rosenbrock([0.5, 0.25, 0.0625]) == pytest.approx(0.8125)
    assert rosenbrock([0.0, 0.0]) == pytest.approx(1.0)
    assert rosenbrock([-1.0, 1.0, 1.0, 1.0]) == pytest.approx(4.0)


def test_six_hump_camel_minima():
    assert six_hump_camel([0.08984201, -0.71265640]) == pytest.approx(CAMEL_MIN, abs=1e-8)
    assert six_hump_camel([-0.08984201, 0.71265640]) == pytest.approx(CAMEL_MIN, abs=1e-8)
    assert six_hump_camel([0.0, 0.0]) == 0.0


# --- Levy steps (issue #153) ---------------------------------------------------

def test_mantegna_sigma_known_value():
    # sigma_u for lambda = 1.5, as tabulated in Yang's FPA and cuckoo-search codes.
    assert mantegna_sigma(1.5) == pytest.approx(0.6965745, abs=1e-6)
    # lambda = 1 gives the Cauchy case of the ratio, where sigma_u = 1.
    assert mantegna_sigma(1.0) == pytest.approx(1.0)


def test_levy_steps_are_symmetric_and_heavy_tailed():
    steps = levy_steps(1.5, 200_000, np.random.default_rng(0))
    assert 0.49 < np.mean(steps < 0) < 0.51
    assert abs(np.median(steps)) < 0.01
    # Hill estimator of the tail index on the largest 1 % of |steps|:
    # P(|L| > x) ~ x^(-lambda), so it should be close to 1.5 (a Gaussian has no
    # power-law tail and gives a much larger value).
    tail = np.sort(np.abs(steps))[::-1]
    k = 2000
    hill = 1.0 / np.mean(np.log(tail[:k] / tail[k]))
    assert 1.35 < hill < 1.65


def test_levy_steps_shape_and_reproducibility():
    a = levy_steps(1.5, (4, 3), np.random.default_rng(5))
    b = levy_steps(1.5, (4, 3), np.random.default_rng(5))
    assert a.shape == (4, 3)
    np.testing.assert_array_equal(a, b)


# --- optimisation results (issue #278) --------------------------------------------

def test_six_hump_camel_back_is_solved():
    values = best_values(six_hump_camel, [(-3, 3), (-2, 2)], 100)
    assert np.all(np.abs(values - CAMEL_MIN) < 1e-3)


def test_six_hump_camel_solution_is_one_of_the_two_minimisers():
    result = flower_pollination_algorithm(six_hump_camel, min_values=(-3, -2), max_values=(3, 2),
                                          iterations=300, seed=0)
    x = result[:2]
    nearest = min(np.linalg.norm(x - m) for m in ([0.0898, -0.7126], [-0.0898, 0.7126]))
    assert nearest < 1e-3


def test_sphere_10d_issue_settings():
    # Issue #153 acceptance: median < 1e-2 after 200 iterations.
    assert np.median(best_values(sphere, [(-5, 5)] * 10, 200, seeds=range(9))) < 1e-2
    # With more iterations the search keeps refining.
    assert np.median(best_values(sphere, [(-5, 5)] * 10, 500)) < 1e-5


def test_sphere_2d():
    assert np.all(best_values(sphere, [(-5, 5)] * 2, 200) < 1e-8)


def test_rastrigin_2d():
    values = best_values(rastrigin, [(-5.12, 5.12)] * 2, 300)
    assert np.median(values) < 1e-3
    assert np.all(values < 0.05)


def test_rosenbrock_5d():
    assert np.median(best_values(rosenbrock, [(-5, 5)] * 5, 2000, seeds=range(3))) < 1e-6


# --- behaviour (issues #60 and #356) -----------------------------------------------

def test_import_has_no_side_effects():
    result = subprocess.run(
        [sys.executable, "-c", "import MH_flower_pollination_algorithm"],
        cwd=PROJECT, capture_output=True, text=True, timeout=30,
    )
    assert result.returncode == 0
    assert result.stdout == "" and result.stderr == ""


def test_same_seed_same_result_and_generator_accepted():
    kwargs = dict(min_values=[-5] * 4, max_values=[5] * 4, iterations=50)
    a = flower_pollination_algorithm(rastrigin, seed=11, **kwargs)
    b = flower_pollination_algorithm(rastrigin, seed=np.random.default_rng(11), **kwargs)
    c = flower_pollination_algorithm(rastrigin, seed=12, **kwargs)
    np.testing.assert_array_equal(a, b)
    assert not np.array_equal(a, c)


def test_output_format_and_bounds():
    lower = np.array([-1.0, 2.0, 0.0])
    upper = np.array([1.0, 3.0, 0.1])
    seen = []

    def objective(x):
        return float(np.sum((x + 5.0) ** 2))  # optimum outside the box

    def recording(x):
        seen.append(x.copy())
        return objective(x)

    result = flower_pollination_algorithm(recording, flowers=10, min_values=lower, max_values=upper,
                                          iterations=40, seed=2)
    seen = np.array(seen)
    assert result.shape == (4,)
    assert result[-1] == pytest.approx(objective(result[:-1]))
    assert len(seen) == 10 * 41
    assert np.all(seen >= lower) and np.all(seen <= upper)
    np.testing.assert_allclose(result[:-1], lower, atol=1e-6)


def test_quiet_unless_verbose(capsys):
    flower_pollination_algorithm(sphere, iterations=20, seed=0)
    assert capsys.readouterr().out == ""
    flower_pollination_algorithm(sphere, iterations=20, seed=0, verbose=True)
    assert len(capsys.readouterr().out.splitlines()) == 20


def test_docs_example_runs():
    # The call shown in the README and on the docs page.
    best_solution = flower_pollination_algorithm(
        flowers=50,
        iterations=100,
        target_function=six_hump_camel,
        min_values=[-3, -2],
        max_values=[3, 2],
        seed=1,
    )
    assert best_solution[-1] == pytest.approx(CAMEL_MIN, abs=1e-4)


@pytest.mark.parametrize("kwargs", [
    dict(flowers=1),
    dict(p=1.5),
    dict(lamb=0.0),
    dict(lamb=2.5),
    dict(iterations=-1),
    dict(min_values=[0, 0], max_values=[0, 1]),
    dict(min_values=[0, 0, 0], max_values=[1, 1]),
])
def test_invalid_arguments_are_rejected(kwargs):
    with pytest.raises(ValueError):
        flower_pollination_algorithm(sphere, **kwargs)
