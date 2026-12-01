"""Behavioural tests for the Firefly Algorithm (run with ``python3 -m pytest``)."""

import numpy as np
import pytest

from benchmarks import quadratic, rastrigin, sphere, styblinski_tang
from FireflyAlgorithm import FireflyAlgorithm, FireflyResult

SEEDS = range(5)
# Settings from the README example: alpha=1, beta0=1, gamma=0.01, theta=0.97.
README = dict(alpha=1.0, beta0=1.0, gamma=0.01, theta=0.97)


def best_values(func, dim, lo, hi, population, iterations, seeds=SEEDS, **params):
    settings = {**README, **params}
    return np.array([
        FireflyAlgorithm(dim, lo, hi, population, max_iterations=iterations,
                         objective_function=func, seed=s, **settings).run().fun
        for s in seeds
    ])


def test_benchmark_functions_have_their_known_minima():
    assert quadratic(np.array([-8 / 3, -10 / 3])) == pytest.approx(-19 / 3)
    assert sphere(np.zeros(7)) == 0.0
    assert rastrigin(np.zeros(7)) == pytest.approx(0.0, abs=1e-12)
    assert styblinski_tang(np.full(3, -2.903534)) == pytest.approx(-39.16617 * 3, abs=1e-3)


def test_readme_quadratic_reaches_minus_19_over_3():
    # Exactly the README call: 5 fireflies, 1000 generations.
    for seed in SEEDS:
        fa = FireflyAlgorithm(2, -5, 5, 5, 1.0, 1.0, 0.01, 0.97, 1000, quadratic, seed=seed)
        best_x, best_f, history = fa.run()
        assert best_f == pytest.approx(-19 / 3, abs=1e-3)
        np.testing.assert_allclose(best_x, [-8 / 3, -10 / 3], atol=1e-3)
        assert len(history) == 1001


def test_sphere_2d_converges_tightly():
    assert np.all(best_values(sphere, 2, -5, 5, 5, 1000) < 1e-6)


def test_sphere_10d_with_readme_parameters():
    # Issue #148: median below 1e-3 over 5 seeds (20 fireflies, 200 generations).
    assert np.median(best_values(sphere, 10, -5, 5, 20, 200)) < 1e-3
    assert np.median(best_values(sphere, 10, -5, 5, 5, 1000)) < 1e-12


def test_alpha_decay_is_what_makes_sphere_converge():
    decaying = np.median(best_values(sphere, 10, -5, 5, 20, 200, theta=0.97))
    constant = np.median(best_values(sphere, 10, -5, 5, 20, 200, theta=1.0))
    assert decaying < 1e-3 < 1.0 < constant


def test_rastrigin_2d_finds_the_global_basin():
    assert np.all(best_values(rastrigin, 2, -5.12, 5.12, 20, 200) < 1e-2)


def test_rastrigin_10d_improves_far_beyond_random_search():
    # Random points in the box score about 10 * D * 2 = 200 on average.
    assert np.median(best_values(rastrigin, 10, -5.12, 5.12, 20, 200)) < 30


def test_styblinski_tang_2d():
    values = best_values(styblinski_tang, 2, -5, 5, 20, 200)
    assert np.all(np.abs(values - 2 * -39.16616570377142) < 1e-3)


def test_every_evaluated_point_lies_inside_the_box():
    lower = np.array([-1.0, 0.0, 2.0])
    upper = np.array([1.0, 0.5, 9.0])
    seen = []

    def recording(x):
        seen.append(x.copy())
        return float(np.sum((x - 10.0) ** 2))  # optimum outside the box

    fa = FireflyAlgorithm(3, lower, upper, 8, 1.0, 1.0, 0.01, 0.97, 60, recording, seed=0)
    result = fa.run()
    seen = np.array(seen)
    assert len(seen) == fa.nfev == 8 * 61
    assert np.all(seen >= lower) and np.all(seen <= upper)
    assert np.all(fa.positions >= lower) and np.all(fa.positions <= upper)
    # The constrained optimum is the corner nearest to (10, 10, 10).
    np.testing.assert_allclose(result.x, upper, atol=1e-6)


def test_same_seed_same_run_and_different_seed_different_run():
    def run(seed):
        return FireflyAlgorithm(4, -5, 5, 10, 1.0, 1.0, 0.01, 0.97, 50, rastrigin, seed=seed).run()

    a, b, c = run(42), run(42), run(43)
    np.testing.assert_array_equal(a.x, b.x)
    np.testing.assert_array_equal(a.history, b.history)
    assert not np.array_equal(a.x, c.x)


def test_generator_can_be_passed_as_seed():
    a = FireflyAlgorithm(2, -5, 5, 5, max_iterations=20, objective_function=sphere,
                         seed=np.random.default_rng(7)).run()
    b = FireflyAlgorithm(2, -5, 5, 5, max_iterations=20, objective_function=sphere, seed=7).run()
    np.testing.assert_array_equal(a.x, b.x)


def test_history_is_best_so_far_and_monotone():
    result = FireflyAlgorithm(5, -5, 5, 10, 1.0, 1.0, 0.01, 0.97, 100, rastrigin, seed=3).run()
    assert isinstance(result, FireflyResult)
    assert np.all(np.diff(result.history) <= 0)
    assert result.history[-1] == result.fun == pytest.approx(rastrigin(result.x))


def test_quiet_by_default_and_verbose_on_request(capsys):
    FireflyAlgorithm(2, -5, 5, 5, max_iterations=30, objective_function=sphere, seed=0).run()
    assert capsys.readouterr().out == ""
    FireflyAlgorithm(2, -5, 5, 5, max_iterations=30, objective_function=sphere, seed=0,
                     verbose=True).run()
    lines = capsys.readouterr().out.splitlines()
    assert len(lines) == 30 and lines[0].startswith("generation")


def test_documented_keyword_call_and_legacy_method_name():
    # The configuration snippet from the docs page, verbatim.
    FA = FireflyAlgorithm(
        dimensions=2,
        lower_bound=-5,
        upper_bound=5,
        population=5,
        alpha=1.0,
        beta0=1.0,
        gamma=0.01,
        theta=0.97,
        max_iterations=1000,
        objective_function=quadratic,
    )
    _best_x, best_f, _history = FA.doRun()
    assert best_f == pytest.approx(-19 / 3, abs=1e-3)


@pytest.mark.parametrize("kwargs", [
    dict(dimensions=0),
    dict(population=0),
    dict(theta=0.0),
    dict(theta=1.5),
    dict(alpha=-1.0),
    dict(lower_bound=5, upper_bound=-5),
    dict(lower_bound=[0, 0, 0]),
    dict(max_iterations=-1),
])
def test_invalid_arguments_are_rejected(kwargs):
    args = dict(dimensions=2, lower_bound=-5, upper_bound=5, objective_function=sphere)
    args.update(kwargs)
    with pytest.raises(ValueError):
        FireflyAlgorithm(**args)


def test_objective_function_is_required():
    with pytest.raises(TypeError):
        FireflyAlgorithm(2, -5, 5)
