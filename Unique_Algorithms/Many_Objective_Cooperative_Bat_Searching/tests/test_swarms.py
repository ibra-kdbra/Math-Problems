"""Swarms (regions, rings, leaders, migration), the bat moves and the optimiser's many-objective behaviour."""

import numpy as np
import pytest

from Bat import BatParameters, Bats
from mobat import MultiObjectiveBatSearch
from pareto import generational_distance, inverted_generational_distance, nondominated_mask
from problems import dtlz2, zdt1
from Swarm import Swarms, region_weights
from wfg import wfg

# --- weights, membership and rings ------------------------------------------------------------------------------

def test_region_weights_are_unit_vectors_spread_over_the_orthant():
    w1 = region_weights(1, 4)
    assert w1.shape == (1, 4) and np.allclose(np.linalg.norm(w1, axis=1), 1.0)
    for n_swarms, n_obj in ((2, 2), (4, 3), (6, 5), (8, 3)):
        w = region_weights(n_swarms, n_obj)
        assert w.shape == (n_swarms, n_obj) and np.all(w >= 0)
        assert np.allclose(np.linalg.norm(w, axis=1), 1.0)
        cos = w @ w.T
        np.fill_diagonal(cos, -1)
        assert cos.max() < 0.999  # all directions differ
    two = region_weights(2, 2)  # the diagonal first, then the farthest direction (an axis)
    assert np.allclose(two[0], [1 / np.sqrt(2)] * 2) and np.isclose(max(two[1]), 1.0)


def test_membership_and_rings():
    s = Swarms(10, 3, 2)
    assert [len(m) for m in s.members] == [4, 3, 3]
    assert sorted(np.concatenate(s.members)) == list(range(10))
    for idx in s.members:  # rings stay inside the swarm and every bat has two neighbours of its own swarm
        assert set(s.left[idx]) <= set(idx) and set(s.right[idx]) <= set(idx)
        assert sorted(s.left[idx]) == sorted(idx) == sorted(s.right[idx])
    assert np.all(s.left != np.arange(10))
    np.testing.assert_allclose(s.mean_per_swarm(np.arange(10.0)), [1.5] * 4 + [5.0] * 3 + [8.0] * 3)
    with pytest.raises(ValueError):
        Swarms(5, 6, 2)
    with pytest.raises(ValueError):
        Swarms(5, 0, 2)


def test_regions_and_leaders_follow_the_swarm_direction():
    s = Swarms(8, 2, 2)  # weights: the diagonal and one axis
    axis = int(np.argmax(s.weights[1]))
    f = np.array([[0.0, 1.0], [0.2, 0.8], [0.5, 0.5], [0.8, 0.2], [1.0, 0.0]])
    region = s.regions(f)
    assert region.shape == (5,) and set(region) == {0, 1}
    x = np.arange(5.0)[:, None]
    rng = np.random.default_rng(0)
    leaders = s.select_leaders(x, f, np.arange(5.0), rng)
    assert leaders.shape == (8, 1)
    for swarm, idx in enumerate(s.members):
        allowed = set(x[region == swarm, 0]) or set(x[:, 0])
        assert set(leaders[idx, 0]) <= allowed
    # a swarm without archive members in its region follows the whole archive
    one_sided = np.array([[0.0, 1.0], [0.1, 0.9]])
    s_axis = Swarms(8, 2, 2)
    leaders = s_axis.select_leaders(np.arange(2.0)[:, None], one_sided, np.zeros(2), rng)
    assert set(leaders[:, 0]) <= {0.0, 1.0}
    assert axis in (0, 1)


def test_single_swarm_regions_cover_the_whole_archive():
    s = Swarms(6, 1, 3)
    assert np.all(s.regions(np.random.default_rng(0).random((9, 3))) == 0)


def test_migration_copies_elites_to_the_next_swarm():
    n, d = 9, 2
    x = np.arange(n * d, dtype=float).reshape(n, d)
    f = np.column_stack([np.arange(n, dtype=float), -np.arange(n, dtype=float)])
    bats = Bats(x, f, BatParameters())
    s = Swarms(n, 3, 2)
    quality = np.array([5, 1, 7, 2, 0, 9, 6, 3, 8], dtype=float)  # swarm 0: bats 0-2, swarm 1: 3-5, swarm 2: 6-8
    before = bats.x.copy()
    assert s.migrate(bats, quality, 1) == 3
    # swarm 0's best (bat 1) replaced swarm 1's worst (bat 5); swarm 1's best (bat 4) replaced bat 8; swarm 2's best (bat 7) replaced bat 2
    np.testing.assert_array_equal(bats.x[5], before[1])
    np.testing.assert_array_equal(bats.x[8], before[4])
    np.testing.assert_array_equal(bats.x[2], before[7])
    np.testing.assert_array_equal(bats.f[5], f[1])
    assert np.all(bats.v[[5, 8, 2]] == 0)
    assert Swarms(9, 1, 2).migrate(bats, quality) == 0
    assert Swarms(2, 2, 2).migrate(bats, quality[:2], 1) == 0  # one-bat swarms keep their bat


# --- bat moves -----------------------------------------------------------------------------------------------------

def test_bat_parameters_are_validated():
    for kwargs in ({"alpha": 1.0}, {"gamma": 0.0}, {"pulse_rate": 2.0}, {"f_min": 3.0, "f_max": 1.0},
                   {"loudness": 0.0}, {"walk_scale": -1.0}, {"cooperation": -0.1}):
        with pytest.raises(ValueError):
            BatParameters(**kwargs)


def test_proposals_stay_inside_the_box_and_use_the_leader():
    rng = np.random.default_rng(1)
    n, d = 20, 3
    lower, upper = np.zeros(d), np.ones(d)
    x = rng.random((n, d))
    bats = Bats(x, rng.random((n, 2)), BatParameters(pulse_rate=0.0))  # pulse rate 0: every bat random-walks
    leaders = np.full((n, d), 0.5)
    left, right = np.roll(np.arange(n), 1), np.roll(np.arange(n), -1)
    cand, vel = bats.propose(leaders, left, right, np.full(n, 0.01), lower, upper, rng)
    assert cand.shape == (n, d) and np.all(cand >= 0) and np.all(cand <= 1)
    assert np.all(np.abs(cand - 0.5) <= 0.01 * 0.1 + 1e-12)  # a walk of size A s width around the leader
    assert vel.shape == (n, d)


# --- the optimiser ---------------------------------------------------------------------------------------------------

def make(problem, **kwargs):
    return MultiObjectiveBatSearch(problem.evaluate, problem.lower, problem.upper, **kwargs)


def test_swarm_options_are_validated():
    p = zdt1(6)
    for kwargs in ({"n_swarms": 0}, {"n_swarms": 99}, {"selection": "x"}, {"convergence": "x"}, {"balance": 2.0},
                   {"balance": (0.1, 0.2, 0.3)}, {"migration_interval": -1}, {"n_bats": 10**7},
                   {"archive_size": 10**6}, {"offspring": 10**7}):
        with pytest.raises(ValueError):
            make(p, **kwargs)
    with pytest.raises(ValueError):
        MultiObjectiveBatSearch(p.evaluate, [0, 0], [1, np.inf])


def test_auto_selection_uses_bfe_beyond_three_objectives():
    assert make(zdt1(6), seed=0).run(3).selection == "crowding"
    assert make(dtlz2(3), seed=0).run(3).selection == "crowding"
    assert make(dtlz2(4), seed=0).run(3).selection == "bfe"
    assert make(dtlz2(4), selection="crowding", seed=0).run(3).selection == "crowding"
    assert make(zdt1(6), selection="bfe", seed=0).run(3).selection == "bfe"


def test_histories_have_one_row_per_iteration():
    p = dtlz2(4)
    result = make(p, seed=1).run(25)
    assert result.best_f.shape == (25, 4) == result.mean_f.shape
    assert np.all(np.diff(result.best_f, axis=0) <= 1e-12)             # the best value of an objective never worsens
    assert np.all(result.mean_f >= result.best_f - 1e-12)              # the mean is above the archive minimum (bats are in the box)
    np.testing.assert_allclose(result.best_f[-1], result.f.min(axis=0))
    assert make(p, seed=1).run(0).best_f.shape == (0, 4)


@pytest.mark.parametrize("n_swarms", [1, 2, 4, 7])
def test_runs_with_any_number_of_swarms_are_valid(n_swarms):
    p = dtlz2(4)
    result = make(p, n_swarms=n_swarms, migration_interval=5, seed=2).run(30)
    assert result.n_evaluations == 50 + 30 * (50 + 50)
    assert nondominated_mask(result.f).all() and len(result.f) <= 100
    assert np.all(result.x >= p.lower) and np.all(result.x <= p.upper)
    np.testing.assert_allclose(p.evaluate(result.x), result.f)


def test_migration_changes_the_run_only_with_several_swarms():
    p = dtlz2(4)
    a = make(p, n_swarms=1, migration_interval=3, seed=5).run(20)
    b = make(p, n_swarms=1, migration_interval=0, seed=5).run(20)
    np.testing.assert_array_equal(a.f, b.f)
    c = make(p, n_swarms=4, migration_interval=3, seed=5).run(20)
    d = make(p, n_swarms=4, migration_interval=0, seed=5).run(20)
    assert not np.array_equal(c.f, d.f)


def test_runs_are_reproducible_with_swarms_and_bfe():
    p = dtlz2(5)
    a = make(p, n_swarms=3, seed=9).run(20)
    b = make(p, n_swarms=3, seed=np.random.default_rng(9)).run(20)
    np.testing.assert_array_equal(a.x, b.x)
    assert not np.array_equal(a.f, make(p, n_swarms=3, seed=10).run(20).f)


# --- many objectives: convergence (crowding-only selection does not converge) ------------------------------

def metrics(problem, result):
    ref = problem.reference_front(1000)
    return generational_distance(result.f, ref), inverted_generational_distance(result.f, ref)


def test_five_objective_dtlz2_converges_with_bfe_but_not_with_crowding():
    p = dtlz2(5)
    crowd_gd, crowd_igd = metrics(p, make(p, selection="crowding", seed=1).run(200))
    for seed in (1, 2):
        gd, igd = metrics(p, make(p, n_swarms=4, seed=seed).run(200))
        assert gd < 0.35 and igd < 0.40          # measured: GD 0.14, IGD 0.27 (random 100-point sample of the front: 0.21)
        assert gd < crowd_gd / 3 and igd < crowd_igd / 1.5
    assert crowd_gd > 0.8  # crowding distance loses selection pressure: the archive stays far from the front


def test_bfe_balance_trades_convergence_against_spread():
    """With the diversity weight at 1 the archive spreads without being pushed towards the front."""
    p = dtlz2(5)
    converged = metrics(p, make(p, selection="bfe", balance=0.02, seed=3).run(120))
    spread = metrics(p, make(p, selection="bfe", balance=1.0, seed=3).run(120))
    assert converged[0] < spread[0]


def test_wfg_three_objective_problems_are_approximated():
    p = wfg(4, 3)
    result = make(p, n_swarms=4, seed=0).run(150)
    gd, igd = metrics(p, result)
    start_gd, start_igd = metrics(p, make(p, n_swarms=4, seed=0).run(1))
    assert gd < 0.7 * start_gd and igd < start_igd and nondominated_mask(result.f).all()


def test_single_objective_problem_returns_its_minimum():
    from Objective import power2_x2

    p = power2_x2(4, 10.0)
    result = make(p, selection="bfe", seed=0).run(200)
    assert len(result.f) == 1 and result.f[0, 0] < 0.05
