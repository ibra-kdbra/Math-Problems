"""Balanceable fitness estimation, hypervolume and the BFE archive."""

import numpy as np
import pytest

from bfe import (
    balance_at,
    bfe_fitness,
    bfe_truncate,
    convergence_scores,
    local_convergence,
    min_angles,
    normalise,
    pairwise_angles,
)
from pareto import ParetoArchive, hypervolume, nondominated_mask
from problems import dtlz2


def test_normalise_maps_ideal_to_zero_and_nadir_to_one():
    F = np.array([[1.0, 10.0], [3.0, 20.0], [2.0, 30.0]])
    g = normalise(F)
    np.testing.assert_allclose(g.min(axis=0), 0.0)
    np.testing.assert_allclose(g.max(axis=0), 1.0)
    np.testing.assert_allclose(normalise(F, ideal=[0, 0], nadir=[4, 40])[1], [0.75, 0.5])
    assert np.all(normalise(np.array([[1.0, 5.0], [2.0, 5.0]]))[:, 1] == 0.0)  # no spread: no division by zero


def test_convergence_scores():
    g = np.array([[0.0, 0.0], [1.0, 1.0], [0.5, 0.0]])
    np.testing.assert_allclose(convergence_scores(g, "sum"), [0.0, 1.0, 0.25])
    np.testing.assert_allclose(convergence_scores(g, "norm"), [0.0, 1.0, 0.5 / np.sqrt(2)])
    np.testing.assert_array_equal(convergence_scores(np.ones((3, 2))), [0, 0, 0])
    with pytest.raises(ValueError):
        convergence_scores(g, "median")


def test_angles_between_known_vectors():
    g = np.array([[1.0, 0.0], [0.0, 1.0], [1.0, 1.0], [0.0, 0.0]])
    a = pairwise_angles(g)
    assert np.isinf(np.diag(a)).all()
    assert a[0, 1] == pytest.approx(np.pi / 2) and a[0, 2] == pytest.approx(np.pi / 4)
    assert a[1, 2] == pytest.approx(np.pi / 4) and a[3, 0] == pytest.approx(np.pi / 2)  # a zero vector has no direction
    np.testing.assert_allclose(min_angles(g)[:3], [np.pi / 4] * 3)
    assert np.isinf(min_angles(g[:1])).all()


def test_the_angle_ignores_the_distance_from_the_ideal_point():
    g = np.array([[1.0, 2.0], [2.0, 4.0], [4.0, 1.0]])
    assert pairwise_angles(g)[0, 1] == pytest.approx(0.0, abs=1e-7)


def test_bfe_fitness_ranks_by_convergence_at_balance_zero_and_by_isolation_at_one():
    F = np.array([[0.0, 1.0], [1.0, 0.0], [0.5, 0.5], [0.52, 0.52], [3.0, 3.0]])
    only_c = bfe_fitness(F, balance=0.0)
    assert np.argmax(only_c) == 4 and only_c[3] > only_c[2] and only_c[0] == only_c[1] == only_c[2]  # equal sums
    only_d = bfe_fitness(F, balance=1.0)
    assert only_d[2] > only_d[0] and only_d[3] > only_d[1]
    mixed = bfe_fitness(F, balance=0.5)
    np.testing.assert_allclose(mixed, 0.5 * only_c + 0.5 * only_d)
    assert bfe_fitness(np.empty((0, 2))).shape == (0,)
    assert bfe_fitness(F[:1]).shape == (1,)
    with pytest.raises(ValueError):
        bfe_fitness(F, balance=1.5)


def test_local_convergence_is_zero_for_the_best_of_each_niche():
    # Two directions, two points each: the nearer one is the niche best.
    g = np.array([[0.1, 0.0], [0.4, 0.0], [0.0, 0.2], [0.0, 0.7]])
    c = np.array([0.1, 0.4, 0.2, 0.7])
    r = local_convergence(c, pairwise_angles(g), niche=1.0)
    assert r[0] == 0.0 and r[2] == 0.0 and r[1] > 0 and r[3] > 0 and r.max() == 1.0
    np.testing.assert_array_equal(local_convergence(c, pairwise_angles(g), 0.0), c)  # niche 0: unchanged


def test_balance_schedule():
    assert balance_at(0, 100, 0.1, 0.5) == pytest.approx(0.1)
    assert balance_at(50, 100, 0.1, 0.5) == pytest.approx(0.3)
    assert balance_at(500, 100, 0.1, 0.5) == pytest.approx(0.5)  # clamped
    assert balance_at(3, 0, 0.1, 0.5) == 0.5


def test_truncate_returns_the_requested_size_and_keeps_the_extremes():
    rng = np.random.default_rng(0)
    F = rng.random((80, 4))
    for balance in (0.0, 0.3, 1.0):
        keep = bfe_truncate(F, 30, balance)
        assert len(keep) == 30 and len(set(keep)) == 30 and np.all(np.diff(keep) > 0)
        for k in range(4):
            assert np.argmin(F[:, k]) in keep
    np.testing.assert_array_equal(bfe_truncate(F, 80), np.arange(80))
    np.testing.assert_array_equal(bfe_truncate(F, 200), np.arange(80))
    with pytest.raises(ValueError):
        bfe_truncate(F, 0)


def test_truncate_removes_duplicates_and_the_worse_of_a_crowded_pair_first():
    base = np.array([[0.0, 1.0, 1.0], [1.0, 0.0, 1.0], [1.0, 1.0, 0.0], [0.5, 0.5, 0.5]])
    F = np.vstack([base, base[3] + [0.004, 0.003, -0.002], base[3] + [0.3, 0.3, 0.3]])
    keep = bfe_truncate(F, 5, balance=0.5, niche=2.0)
    removed = set(range(6)) - set(keep)
    assert len(removed) == 1
    assert removed & {3, 4, 5}  # one of the crowded or the poorly converged points goes, never an extreme
    keep4 = bfe_truncate(F, 4, balance=0.5, niche=2.0)
    assert {0, 1, 2} <= set(keep4)


def test_truncate_matches_a_slow_reference_implementation():
    """Remove, one at a time, the worst point of a freshly computed fitness (no incremental update)."""
    rng = np.random.default_rng(5)
    F = rng.random((25, 3))
    balance, size = 0.4, 12
    keep = list(range(25))
    while len(keep) > size:
        sub = F[keep]
        fit = bfe_fitness_fixed(F, keep, balance)
        protected = {int(np.argmin(F[:, k])) for k in range(3)}
        order = np.argsort(-fit)
        worst = next(i for i in order if keep[i] not in protected)
        keep.pop(int(worst))
        del sub
    np.testing.assert_array_equal(bfe_truncate(F, size, balance, niche=0.0), sorted(keep))


def bfe_fitness_fixed(F, keep, balance):
    """Fitness with the normalisation of the full set and the convergence scale of the full set."""
    full = normalise(F)
    raw = full.sum(axis=1)
    c = (raw - raw.min()) / (raw.max() - raw.min())
    a = min_angles(full[keep])
    top = a.max()
    return (1 - balance) * c[keep] + balance * (1 - a / top)


# --- hypervolume -------------------------------------------------------------------------------------

def test_hypervolume_exact_cases():
    assert hypervolume([[1.0]], [3.0]) == 2.0
    assert hypervolume([[1, 1]], [2, 2]) == 1.0
    assert hypervolume([[0, 1], [1, 0]], [2, 2]) == 3.0
    assert hypervolume([[0.5, 0.5, 0.5]], [1, 1, 1]) == pytest.approx(0.125)
    assert hypervolume([[0, 1, 1], [1, 0, 1], [1, 1, 0]], [2, 2, 2]) == pytest.approx(4.0)
    assert hypervolume([[3, 3]], [2, 2]) == 0.0 and hypervolume(np.empty((0, 2)), [1, 1]) == 0.0
    # Dominated points and points beyond the reference change nothing.
    assert hypervolume([[0, 1], [1, 0], [1.5, 1.5], [5, 0]], [2, 2]) == 3.0
    with pytest.raises(ValueError):
        hypervolume([[1, 1]], [2, 2, 2])


def test_hypervolume_of_the_dtlz2_front_matches_the_sphere_volume():
    # A point of the cube is dominated by the front iff it lies outside the unit ball: HV = 1 - pi/6 (a finite
    # sample of the front leaves small gaps, so the sample's HV is slightly smaller).
    p = dtlz2(3)
    front = p.reference_front(3000)
    hv = hypervolume(front, [1.0, 1.0, 1.0])
    assert hv == pytest.approx(1.0 - np.pi / 6, abs=0.02)


def test_monte_carlo_hypervolume_in_four_objectives():
    assert hypervolume([[0.5] * 4], [1.0] * 4, n_samples=20000, seed=1) == pytest.approx(0.0625, abs=1e-9)
    a = hypervolume([[0, 0.5, 0.5, 0.5], [0.5, 0, 0.5, 0.5]], [1] * 4, n_samples=200_000, seed=3)
    # union of boxes of volume 0.5^3 = 0.125 each, overlap [0.5,1]x[0.5,1]x[0.5,1]x[0.5,1] = 0.0625
    assert a == pytest.approx(0.125 * 2 - 0.0625, abs=0.004)


# --- the BFE archive ------------------------------------------------------------------------------------

def test_bfe_archive_invariants():
    rng = np.random.default_rng(7)
    archive = ParetoArchive(40, 3, 4, selection="bfe", balance=0.2, convergence="sum", niche=4.0)
    for _ in range(25):
        x = rng.random((30, 3))
        f = np.column_stack([x, 1.0 - x[:, 0] * x[:, 1]])
        archive.update(x, f)
        assert len(archive) <= 40
        assert nondominated_mask(archive.f).all()
        assert len(np.unique(archive.f, axis=0)) == len(archive)
        np.testing.assert_array_equal(archive.f[:, :3], archive.x)
    scores = archive.scores()
    assert scores.shape == (len(archive),) and np.all(np.isfinite(scores))
    with pytest.raises(ValueError):
        ParetoArchive(5, 2, 2, selection="mystery")
    with pytest.raises(ValueError):
        ParetoArchive(5, 2, 2, selection="bfe", balance=2.0)
    with pytest.raises(ValueError):
        ParetoArchive(5, 2, 2, convergence="max")


def test_crowding_and_bfe_archives_differ_beyond_three_objectives():
    p = dtlz2(5)
    rng = np.random.default_rng(0)
    x = rng.random((400, p.n_var))
    f = p.evaluate(x)
    crowd = ParetoArchive(100, p.n_var, 5, "crowding")
    bfe = ParetoArchive(100, p.n_var, 5, "bfe", 0.05, "sum", 4.0)
    crowd.update(x, f)
    bfe.update(x, f)
    assert np.linalg.norm(bfe.f, axis=1).mean() < np.linalg.norm(crowd.f, axis=1).mean()  # BFE keeps the better converged
