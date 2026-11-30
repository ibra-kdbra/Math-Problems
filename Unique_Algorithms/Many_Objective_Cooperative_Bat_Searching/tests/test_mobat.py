"""Behavioural tests of the bat search and benchmark checks on ZDT1, ZDT2, DTLZ2."""

import pathlib
import subprocess
import sys
import time

import numpy as np
import pytest

from mobat import MultiObjectiveBatSearch
from pareto import generational_distance, inverted_generational_distance, nondominated_mask
from problems import dtlz2, schaffer, zdt1, zdt2

PROJECT = pathlib.Path(__file__).resolve().parents[1]


def make(problem, **kwargs):
    return MultiObjectiveBatSearch(problem.evaluate, problem.lower, problem.upper, **kwargs)


# --- problems -------------------------------------------------------------------------

def test_problem_fronts_are_reached_by_their_pareto_sets():
    for problem in (zdt1(30), zdt2(30)):
        x = np.zeros((11, 30))
        x[:, 0] = np.linspace(0, 1, 11)
        f = problem.evaluate(x)
        np.testing.assert_allclose(f, problem.reference_front(11), atol=1e-12)
    p = dtlz2(4)
    x = np.full((50, p.n_var), 0.5)
    x[:, :3] = np.random.default_rng(0).random((50, 3))
    assert np.allclose(np.linalg.norm(p.evaluate(x), axis=1), 1.0)
    assert np.allclose(np.linalg.norm(p.reference_front(200), axis=1), 1.0)
    assert len(p.reference_front(200)) <= 200
    f = schaffer().evaluate(np.array([[0.0], [2.0]]))
    np.testing.assert_array_equal(f, [[0.0, 4.0], [4.0, 0.0]])


# --- swarm mechanics (issues #149, #150, #151) -----------------------------------------------

def test_initial_bats_are_distinct_and_inside_the_box():
    p = zdt1(30)
    opt = make(p, n_bats=50, seed=0)
    opt.initialize()
    assert len(np.unique(opt.x, axis=0)) == 50
    assert np.all(opt.x >= p.lower) and np.all(opt.x <= p.upper)


def test_same_seed_same_run_different_seed_different_run():
    p = zdt1(10)
    a = make(p, seed=9).run(30)
    b = make(p, seed=np.random.default_rng(9)).run(30)
    c = make(p, seed=10).run(30)
    np.testing.assert_array_equal(a.f, b.f)
    np.testing.assert_array_equal(a.x, b.x)
    assert not (a.f.shape == c.f.shape and np.array_equal(a.f, c.f))


def test_vectorized_and_pointwise_objectives_agree():
    p = zdt2(8)
    a = make(p, seed=4).run(25)

    def one_point(x):
        return p.evaluate(x[None, :])[0]

    b = MultiObjectiveBatSearch(one_point, p.lower, p.upper, vectorized=False, seed=4).run(25)
    np.testing.assert_array_equal(a.f, b.f)


def test_loudness_falls_and_pulse_rate_rises_to_r0():
    p = zdt1(10)
    opt = make(p, n_bats=30, alpha=0.9, gamma=0.9, pulse_rate=0.6, seed=1)
    opt.initialize()
    loudness, pulse = [opt.loudness.copy()], [opt.pulse_rate.copy()]
    for t in range(1, 61):
        opt.step(t)
        loudness.append(opt.loudness.copy())
        pulse.append(opt.pulse_rate.copy())
    loudness, pulse = np.array(loudness), np.array(pulse)
    # Per bat: loudness never rises; it drops by exactly alpha at each accepted move.
    steps = loudness[1:] / loudness[:-1]
    assert np.all(np.isclose(steps, 1.0) | np.isclose(steps, 0.9))
    assert np.all(loudness[-1] < loudness[0])          # every bat has accepted moves
    # Per bat: the pulse rate never falls and stays below r0, ending close to it.
    assert np.all(np.diff(pulse, axis=0) >= -1e-15)
    assert pulse.max() <= 0.6 and pulse[-1].mean() > 0.55
    # The schedule r = r0 (1 - exp(-gamma t)) is used, not a product that collapses to 0.
    assert pulse[1][pulse[1] > 0] == pytest.approx(0.6 * (1 - np.exp(-0.9)))


def test_bats_move_differently():
    # Issue #149: displacements must differ between bats and between iterations.
    p = zdt1(10)
    opt = make(p, n_bats=20, seed=2)
    opt.initialize()
    moves = []
    for t in range(1, 6):
        before = opt.x.copy()
        opt.step(t)
        moves.append(opt.x - before)
    moves = np.array(moves).reshape(-1, p.n_var)
    moved = moves[np.any(moves != 0, axis=1)]
    assert len(moved) > 20
    assert len(np.unique(np.round(moved, 12), axis=0)) == len(moved)


def test_every_evaluated_point_is_inside_the_box():
    p = zdt1(12)
    seen = []

    def recording(x):
        seen.append(x.copy())
        return p.evaluate(x)

    result = MultiObjectiveBatSearch(recording, p.lower, p.upper, seed=5).run(40)
    seen = np.vstack(seen)
    assert len(seen) == result.n_evaluations == 50 + 40 * (50 + 50)
    assert np.all(seen >= p.lower) and np.all(seen <= p.upper)


def test_crowding_distances_are_never_negative_during_a_run():
    # Issue #218 reported negative "normalised fitness"; crowding distance is >= 0 by construction.
    p = zdt2(10)
    lowest = []
    make(p, seed=6).run(40, callback=lambda t, opt: lowest.append(opt.archive.crowding().min()))
    assert min(lowest) >= 0


def test_invalid_arguments():
    p = zdt1(5)
    for kwargs in (dict(alpha=1.0), dict(gamma=0.0), dict(pulse_rate=1.5), dict(n_bats=1),
                   dict(f_min=2.0, f_max=1.0), dict(offspring=-1)):
        with pytest.raises(ValueError):
            make(p, **kwargs)
    with pytest.raises(ValueError):
        MultiObjectiveBatSearch(p.evaluate, [0, 0], [1, 0])


def test_scalar_bounds_with_n_var():
    p = zdt1(6)
    r = MultiObjectiveBatSearch(p.evaluate, 0.0, 1.0, n_var=6, seed=0).run(5)
    assert r.x.shape[1] == 6


# --- multi-objective benchmarks (issue #277) ----------------------------------------------
# Thresholds are about twice the worst value measured over seeds 0-9 with the
# default parameters (see README): ZDT1 IGD <= 0.0108, ZDT2 IGD <= 0.0117,
# DTLZ2 (3 objectives) IGD <= 0.110.

@pytest.mark.parametrize("problem, igd_max, gd_max", [
    (zdt1(30), 0.02, 0.02),
    (zdt2(30), 0.02, 0.02),
])
def test_zdt_fronts_are_approximated(problem, igd_max, gd_max):
    reference = problem.reference_front(1000)
    for seed in range(3):
        result = make(problem, seed=seed).run(200)
        assert len(result.f) == 100
        assert nondominated_mask(result.f).all()          # mutually non-dominated archive
        assert inverted_generational_distance(result.f, reference) < igd_max
        assert generational_distance(result.f, reference) < gd_max


def test_dtlz2_three_objectives():
    problem = dtlz2(3)
    result = make(problem, seed=0).run(200)
    reference = problem.reference_front(1000)
    assert nondominated_mask(result.f).all()
    assert inverted_generational_distance(result.f, reference) < 0.15
    assert generational_distance(result.f, reference) < 0.1


def test_schaffer_archive_lies_on_the_pareto_set():
    problem = schaffer()
    result = make(problem, seed=0).run(100)
    assert np.all((result.x > -1e-3) & (result.x < 2 + 1e-3))
    assert inverted_generational_distance(result.f, problem.reference_front(1000)) < 0.025


def test_runtime_of_the_old_main_configuration():
    # Issue #59: 50 bats, 2 variables, 150 iterations used to take 5.5 minutes.
    problem = zdt1(2)
    start = time.perf_counter()
    make(problem, n_bats=50, seed=0).run(150)
    assert time.perf_counter() - start < 10


def test_demo_writes_plot_only_where_asked(tmp_path):
    pytest.importorskip("matplotlib")
    out = tmp_path / "front.png"
    before = set(PROJECT.iterdir())
    run = subprocess.run(
        [sys.executable, "demo.py", "--problem", "sch", "--iterations", "20", "--plot", str(out)],
        cwd=PROJECT, capture_output=True, text=True, timeout=120,
        env={"MPLBACKEND": "Agg", "PATH": "", "HOME": str(tmp_path)},
    )
    assert run.returncode == 0, run.stderr
    assert "mutually non-dominated: True" in run.stdout
    assert out.stat().st_size > 0
    assert {p for p in set(PROJECT.iterdir()) - before if p.name != "__pycache__"} == set()
