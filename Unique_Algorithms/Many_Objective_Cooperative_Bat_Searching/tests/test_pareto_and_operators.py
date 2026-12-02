"""Unit tests for dominance, the archive, metrics and the EA operators."""

import numpy as np
import pytest

from EA import binary_tournament, polynomial_mutation, sbx_crossover, sbx_spread_factor
from pareto import (
    ParetoArchive,
    crowding_distance,
    dominance_matrix,
    dominates,
    generational_distance,
    inverted_generational_distance,
    nondominated_mask,
    truncate_by_crowding,
)

# --- dominance ------------------------------------------------------------------

@pytest.mark.parametrize("a, b, expected", [
    ([1, 2], [2, 3], True),     # better in both
    ([1, 3], [1, 4], True),     # equal in one, better in the other
    ([1, 3], [1, 3], False),    # identical points do not dominate each other
    ([1, 3], [2, 2], False),    # trade-off
    ([2, 2], [1, 3], False),
    ([2, 3], [1, 2], False),    # worse in both
    ([0, 0, 0], [0, 0, 1e-12], True),
])
def test_dominance_truth_table(a, b, expected):
    assert bool(dominates(a, b)) is expected


def test_dominance_is_irreflexive_and_antisymmetric():
    F = np.random.default_rng(0).random((60, 3)).round(1)  # rounding creates ties
    D = dominance_matrix(F)
    assert not D.diagonal().any()
    assert not (D & D.T).any()


def test_nondominated_mask_on_known_set():
    F = np.array([[1, 5], [2, 3], [3, 4], [4, 1], [2, 3], [5, 5]])
    np.testing.assert_array_equal(nondominated_mask(F), [True, True, False, True, True, False])


# --- crowding distance --------------------------------------------------------------

def test_crowding_distance_values():
    F = np.array([[0.0, 4.0], [1.0, 2.0], [2.0, 1.0], [4.0, 0.0]])
    cd = crowding_distance(F)
    assert np.isinf(cd[0]) and np.isinf(cd[3])
    # Point 1: (2 - 0)/4 + (4 - 1)/4; point 2: (4 - 1)/4 + (2 - 0)/4.
    np.testing.assert_allclose(cd[1:3], [1.25, 1.25])


def test_crowding_distance_constant_objective_is_safe():
    F = np.column_stack([np.linspace(0, 1, 6), np.full(6, 3.0)])
    cd = crowding_distance(F)
    assert not np.isnan(cd).any() and np.all(cd >= 0)
    np.testing.assert_allclose(cd[1:-1], 0.4)
    assert np.all(np.isinf(crowding_distance(np.ones((2, 2)))))


def test_truncation_keeps_extremes_and_size():
    f1 = np.linspace(0, 1, 50)
    F = np.column_stack([f1, 1 - np.sqrt(f1)])
    keep = truncate_by_crowding(F, 10)
    assert len(keep) == 10 and len(set(keep)) == 10
    assert 0 in keep and 49 in keep


# --- archive ------------------------------------------------------------------------

def test_archive_invariants_under_random_updates():
    rng = np.random.default_rng(3)
    archive = ParetoArchive(capacity=20, n_var=2, n_obj=2)
    offered = []
    for _ in range(30):
        x = rng.random((15, 2))
        f = np.column_stack([x[:, 0], 1.0 + x[:, 1] - np.sqrt(x[:, 0])])
        offered.append(f)
        archive.update(x, f)
        assert len(archive) <= 20
        assert nondominated_mask(archive.f).all()
        # x and f stay paired.
        np.testing.assert_allclose(archive.f[:, 0], archive.x[:, 0])
    offered = np.vstack(offered)
    # The best point for each objective can never be dominated and has an
    # infinite crowding distance, so it is always kept.
    np.testing.assert_allclose(archive.f.min(axis=0), offered.min(axis=0))
    # Nothing offered dominates an archive member.
    assert not dominates(offered[:, None, :], archive.f[None, :, :]).any()


def test_archive_drops_duplicates_and_dominated_points():
    archive = ParetoArchive(capacity=10, n_var=1, n_obj=2)
    archive.update([[0.0], [1.0], [2.0]], [[1.0, 1.0], [1.0, 1.0], [2.0, 2.0]])
    assert len(archive) == 1
    np.testing.assert_array_equal(archive.f, [[1.0, 1.0]])


# --- metrics -------------------------------------------------------------------------

def test_gd_and_igd():
    ref = np.column_stack([np.linspace(0, 1, 101), np.zeros(101)])
    assert generational_distance(ref, ref) == 0.0
    assert inverted_generational_distance(ref, ref) == 0.0
    shifted = ref + [0.0, 0.25]  # noqa: RUF005  (ref is an array: element-wise shift)
    assert generational_distance(shifted, ref) == pytest.approx(0.25)
    assert inverted_generational_distance(shifted, ref) == pytest.approx(0.25)
    # A single point on the front converges (GD = 0) but covers it badly (IGD > 0).
    one = np.array([[0.5, 0.0]])
    assert generational_distance(one, ref) == 0.0
    # mean |t - 0.5| over t = 0, 0.01, ..., 1  =  2 * 0.01 * (1 + ... + 50) / 101
    assert inverted_generational_distance(one, ref) == pytest.approx(25.5 / 101)


# --- evolutionary operators (issue #218) ---------------------------------------------

def test_sbx_preserves_the_parents_mean_and_mixes():
    rng = np.random.default_rng(0)
    p1 = rng.random((2000, 5))
    p2 = rng.random((2000, 5))
    c1, c2 = sbx_crossover(p1, p2, -1e9, 1e9, rng, eta=15, gene_probability=1.0)
    np.testing.assert_allclose(c1 + c2, p1 + p2)
    # Children are not copies of either parent.
    assert not np.allclose(c1, p2) and not np.allclose(c1, p1)
    # beta = |c1 - c2| / |p1 - p2| has median 1: half the children lie between the parents.
    beta = np.abs(c1 - c2) / np.abs(p1 - p2)
    assert 0.47 < np.mean(beta < 1) < 0.53


def test_sbx_spread_factor_is_monotone_and_one_at_half():
    u = np.linspace(0, 0.999, 500)
    beta = sbx_spread_factor(u, 20)
    assert np.all(np.diff(beta) > 0)
    assert sbx_spread_factor(0.5, 20) == pytest.approx(1.0)


def test_sbx_respects_bounds_and_probability():
    rng = np.random.default_rng(1)
    p1, p2 = rng.random((500, 4)), rng.random((500, 4))
    c1, c2 = sbx_crossover(p1, p2, 0.0, 1.0, rng, eta=1.0, gene_probability=1.0)
    assert c1.min() >= 0 and c2.min() >= 0 and c1.max() <= 1 and c2.max() <= 1
    c1, c2 = sbx_crossover(p1, p2, 0.0, 1.0, rng, gene_probability=0.0)
    np.testing.assert_array_equal(c1, p1)
    np.testing.assert_array_equal(c2, p2)


def test_polynomial_mutation():
    rng = np.random.default_rng(2)
    lower, upper = np.array([0.0, -2.0, 10.0]), np.array([1.0, 2.0, 11.0])
    x = lower + rng.random((1000, 3)) * (upper - lower)
    y = polynomial_mutation(x, lower, upper, rng, eta=5, gene_probability=1.0)
    assert np.all(y >= lower) and np.all(y <= upper)
    assert np.mean(y != x) > 0.99
    assert np.all(np.abs(y - x) <= (upper - lower))
    np.testing.assert_array_equal(polynomial_mutation(x, lower, upper, rng, gene_probability=0.0), x)
    # Default rate 1/D changes about one gene in three here.
    z = polynomial_mutation(x, lower, upper, rng)
    assert 0.28 < np.mean(z != x) < 0.39


def test_binary_tournament_reaches_every_index():
    rng = np.random.default_rng(4)
    winners = binary_tournament(np.zeros(5), 20_000, rng)
    counts = np.bincount(winners, minlength=5)
    assert counts.min() > 3500  # uniform when all scores tie, last index included


def test_binary_tournament_prefers_larger_scores():
    rng = np.random.default_rng(5)
    scores = np.array([3.0, 1.0, np.inf, 2.0, 0.0])
    winners = binary_tournament(scores, 20_000, rng)
    counts = np.bincount(winners, minlength=5)
    assert counts[4] == 0                       # the worst never wins a duel
    assert counts[2] == pytest.approx(20_000 * 2 / 5, rel=0.05)  # the best wins every duel it is in
    assert binary_tournament([7.0], 3, rng).tolist() == [0, 0, 0]
