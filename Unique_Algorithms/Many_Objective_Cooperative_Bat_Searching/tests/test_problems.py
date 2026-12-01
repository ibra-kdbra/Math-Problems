"""The benchmark problems: ZDT, DTLZ, WFG and the Power2/Fitness objectives."""

import numpy as np
import pytest

import wfg as wfgmod
from Objective import PROBLEMS, fitness, get_problem, power2_x2, power2_x2_reverse, problem_names
from pareto import dominates, nondominated_mask
from problems import dtlz1, dtlz2, dtlz3, dtlz4, schaffer, zdt1, zdt2, zdt3, zdt4, zdt6
from wfg import pareto_optimal_variables, wfg

# --- ZDT and DTLZ -------------------------------------------------------------------------------

def zdt_pareto_points(problem, f1_values):
    x = np.zeros((len(f1_values), problem.n_var))
    x[:, 0] = f1_values
    return x


def test_zdt_fronts_follow_from_their_pareto_sets():
    for problem in (zdt1(10), zdt2(10)):
        x = zdt_pareto_points(problem, np.linspace(0, 1, 9))
        f = problem.evaluate(x)
        ref = problem.reference_front(500)
        # every evaluated Pareto-set point lies on the sampled front curve
        for point in f[nondominated_mask(f)]:
            assert np.min(np.linalg.norm(ref - point, axis=1)) < 0.02
    p4 = zdt4(10)
    assert p4.lower[0] == 0 and p4.lower[1] == -5 and p4.upper[1] == 5
    x = np.zeros((3, 10))
    x[:, 0] = [0.0, 0.25, 1.0]
    np.testing.assert_allclose(p4.evaluate(x), [[0, 1], [0.25, 0.5], [1, 0]], atol=1e-12)
    assert p4.evaluate(np.array([[0.5] + [1.0] * 9]))[0, 1] > 5  # off the optimum g is large: local fronts
    p6 = zdt6(10)
    f1 = p6.evaluate(np.zeros((1, 10)))[0, 0]
    assert f1 == pytest.approx(1.0)
    ref = p6.reference_front(200)
    assert ref[:, 0].min() == pytest.approx(0.2807753191, abs=1e-6) and np.allclose(ref[:, 1], 1 - ref[:, 0] ** 2)


def test_zdt3_front_is_disconnected_and_nondominated():
    ref = zdt3().reference_front(500)
    assert nondominated_mask(ref).all()
    gaps = np.diff(np.sort(ref[:, 0]))
    assert np.sum(gaps > 0.05) == 4  # five segments
    assert ref[:, 1].min() == pytest.approx(-0.7733, abs=2e-3)


def test_dtlz_fronts():
    rng = np.random.default_rng(0)
    for n_obj in (2, 3, 5):
        for maker in (dtlz2, dtlz3, dtlz4):
            p = maker(n_obj)
            x = np.full((30, p.n_var), 0.5)
            x[:, : n_obj - 1] = rng.random((30, n_obj - 1))
            assert np.allclose(np.linalg.norm(p.evaluate(x), axis=1), 1.0)
            ref = p.reference_front(300)
            assert np.allclose(np.linalg.norm(ref, axis=1), 1.0) and len(ref) <= 300
        p1 = dtlz1(n_obj)
        x = np.full((30, p1.n_var), 0.5)
        x[:, : n_obj - 1] = rng.random((30, n_obj - 1))
        np.testing.assert_allclose(p1.evaluate(x).sum(axis=1), 0.5)
        assert np.allclose(p1.reference_front(300).sum(axis=1), 0.5)
    # Off the Pareto set g > 0 inflates the objectives; DTLZ1/3 are multimodal (huge g away from 0.5).
    assert dtlz3(3).evaluate(np.zeros((1, 12)))[0].max() > 100
    assert dtlz4(3).evaluate(np.full((1, 12), 0.3)).shape == (1, 3)
    for bad in (dtlz1, dtlz2, dtlz3, dtlz4):
        with pytest.raises(ValueError):
            bad(1)
    f = schaffer().evaluate(np.array([[0.0], [2.0]]))
    np.testing.assert_array_equal(f, [[0.0, 4.0], [4.0, 0.0]])


# --- WFG ---------------------------------------------------------------------------------------------

def test_transformation_functions_known_values():
    y = np.array([0.0, 0.25, 0.35, 0.8, 1.0])
    np.testing.assert_allclose(wfgmod.b_poly(y, 2.0), y**2)
    np.testing.assert_allclose(wfgmod.s_linear(y, 0.35), [1.0, 0.1 / 0.35, 0.0, 0.45 / 0.65, 1.0])
    flat = wfgmod.b_flat(np.array([0.0, 0.75, 0.8, 0.85, 1.0]), 0.8, 0.75, 0.85)
    np.testing.assert_allclose(flat, [0.0, 0.8, 0.8, 0.8, 1.0])
    assert wfgmod.s_decept(np.array([0.35]), 0.35, 0.001, 0.05)[0] == pytest.approx(0.0, abs=1e-9)
    assert wfgmod.s_decept(np.array([0.0, 1.0]), 0.35, 0.001, 0.05)[0] == pytest.approx(0.05)  # deceptive optima
    assert wfgmod.s_multi(np.array([0.35]), 30, 10, 0.35)[0] == pytest.approx(0.0, abs=1e-9)
    assert wfgmod.s_multi(np.array([0.0]), 30, 10, 0.35)[0] > 0.0
    np.testing.assert_allclose(wfgmod.r_sum(np.array([[0.2, 0.4, 0.9]]), [1, 1, 2]), [(0.2 + 0.4 + 1.8) / 4])
    np.testing.assert_allclose(wfgmod.r_nonsep(np.array([[0.3, 0.9, 0.6]]), 1), [0.6])  # A = 1: the mean
    same = wfgmod.r_nonsep(np.full((1, 4), 0.7), 2)
    np.testing.assert_allclose(same, [0.7 * 4 / 6])  # equal values: no interaction term, denominator (4/2) * 1 * 3
    spread = wfgmod.r_nonsep(np.array([[0.0, 1.0]]), 2)
    assert spread[0] == pytest.approx(1.0)  # alternating extremes give the maximum
    # b_param: the exponent moves with u; u = 0.5 gives exponent 0.02 + 0.98 = 1 -> y itself for these constants
    assert wfgmod.b_param(np.array([0.5]), np.array([0.5]), 0.98 / 49.98, 0.02, 50)[0] == pytest.approx(0.5)  # exponent 1


def test_transformations_stay_in_the_unit_interval():
    rng = np.random.default_rng(1)
    y = rng.random((500, 6))
    for out in (wfgmod.s_linear(y, 0.35), wfgmod.s_decept(y, 0.35, 0.001, 0.05), wfgmod.s_multi(y, 30, 10, 0.35),
                wfgmod.s_multi(y, 30, 95, 0.35), wfgmod.b_flat(y, 0.8, 0.75, 0.85),
                wfgmod.b_param(y, rng.random(y.shape), 0.98 / 49.98, 0.02, 50), wfgmod.b_poly(y, 0.02)):
        assert np.all(out >= 0.0) and np.all(out <= 1.0)
    for reduction in (wfgmod.r_sum(y, np.arange(1, 7)), wfgmod.r_nonsep(y, 3), wfgmod.r_nonsep(y, 6)):
        assert np.all(reduction >= 0.0) and np.all(reduction <= 1.0)


def test_shape_functions_on_a_grid():
    x = np.random.default_rng(2).random((200, 2))
    assert np.allclose(np.linalg.norm(wfgmod.shape_concave(x), axis=1), 1.0)                 # unit sphere
    assert np.allclose(wfgmod.shape_linear(x).sum(axis=1), 1.0)                              # simplex
    assert np.all(wfgmod.shape_convex(x) >= 0) and wfgmod.shape_convex(np.zeros((1, 2)))[0, 0] == 0.0
    assert wfgmod.shape_mixed(np.array([0.0, 1.0])).tolist() == pytest.approx([1.0, 0.0], abs=1e-9)
    assert wfgmod.shape_disc(np.array([0.0, 1.0])).tolist() == pytest.approx([1.0, 0.0], abs=1e-9)


@pytest.mark.parametrize("number", range(1, 10))
@pytest.mark.parametrize("n_obj", [2, 3, 5])
def test_wfg_basic_properties(number, n_obj):
    p = wfg(number, n_obj)
    k = 2 * (n_obj - 1)
    assert p.n_obj == n_obj and p.n_var == k + 20 and p.name == f"WFG{number}-{n_obj}"
    np.testing.assert_array_equal(p.upper, 2.0 * np.arange(1, p.n_var + 1))
    rng = np.random.default_rng(number)
    X = p.lower + rng.random((40, p.n_var)) * (p.upper - p.lower)
    F = p.evaluate(X)
    assert F.shape == (40, n_obj) and np.all(np.isfinite(F)) and np.all(F >= 0)
    # f_m lies in [S_m h_min, D + S_m]: the scale of objective m is 2 m
    assert np.all(1.0 + 2.0 * np.arange(1, n_obj + 1) + 1e-9 >= F)
    # a Pareto-optimal solution has t_M = 0 and is not dominated by any random point
    opt = p.evaluate(pareto_optimal_variables(number, n_obj, rng.random((20, k))))
    opt = opt[nondominated_mask(opt)]  # WFG1's mixed and WFG2's disc shapes make parts of the set dominated
    assert not np.any(dominates(F[:, None, :], opt[None, :, :]))


@pytest.mark.parametrize("number", range(4, 10))
@pytest.mark.parametrize("n_obj", [2, 3, 5])
def test_wfg4_to_9_pareto_set_lies_on_the_ellipsoid(number, n_obj):
    p = wfg(number, n_obj)
    k = 2 * (n_obj - 1)
    X = pareto_optimal_variables(number, n_obj, np.random.default_rng(0).random((30, k)))
    F = p.evaluate(X)
    np.testing.assert_allclose(np.sum((F / (2.0 * np.arange(1, n_obj + 1))) ** 2, axis=1), 1.0, atol=1e-9)
    ref = p.reference_front(300)
    np.testing.assert_allclose(np.sum((ref / (2.0 * np.arange(1, n_obj + 1))) ** 2, axis=1), 1.0, atol=1e-9)


@pytest.mark.parametrize("number", [1, 2, 3])
def test_wfg1_to_3_optimal_points_have_x_m_zero(number):
    """At the optimal distance variables t_M = 0, so f_m = 2 m h_m(x) <= 2 m and f_m >= 0."""
    n_obj = 3
    p = wfg(number, n_obj)
    X = pareto_optimal_variables(number, n_obj, np.random.default_rng(number).random((50, 4)))
    F = p.evaluate(X)
    assert np.all(F >= 0) and np.all(2.0 * np.arange(1, n_obj + 1) + 1e-9 >= F)
    if number == 3:  # the degenerate front: f is linear in x_1 along a line
        assert np.linalg.matrix_rank(F - F.mean(axis=0), tol=1e-8) == 1


def test_wfg3_front_is_a_line_and_wfg1_front_is_nondominated():
    f3 = wfg(3, 3).reference_front(50)
    centred = f3 - f3.mean(axis=0)
    assert np.linalg.matrix_rank(centred, tol=1e-9) == 1  # degenerate: a line
    assert nondominated_mask(wfg(1, 3).reference_front(100)).all()
    assert nondominated_mask(wfg(2, 3).reference_front(100)).all()


def test_wfg_validation():
    for args in ((0, 3), (10, 3), (4, 1)):
        with pytest.raises(ValueError):
            wfg(*args)
    with pytest.raises(ValueError):
        wfg(4, 3, k=3)       # k must be a multiple of M - 1
    with pytest.raises(ValueError):
        wfg(2, 3, l=5)       # l must be even for WFG2 and WFG3
    with pytest.raises(ValueError):
        wfg(4, 3, l=10**6)
    assert wfg(4, 3, k=6, l=8).n_var == 14
    with pytest.raises(ValueError):
        pareto_optimal_variables(4, 3, np.zeros((2, 3)))


def test_wfg_is_deterministic_and_vectorised():
    p = wfg(7, 4)
    X = p.lower + np.random.default_rng(3).random((10, p.n_var)) * (p.upper - p.lower)
    np.testing.assert_array_equal(p.evaluate(X), p.evaluate(X.copy()))
    np.testing.assert_allclose(p.evaluate(X[:1]), p.evaluate(X)[:1])
    assert p.evaluate(X[0]).shape == (1, 4)


# --- user-defined objectives -------------------------------------------------------------------------------

def test_power2_problems_are_registered_under_their_names():
    names = problem_names()
    for name in ("Power2_X2", "Power2_X2_reverse", "Fitness"):
        assert name in names and get_problem(name).name == name and get_problem(name.lower()).name == name
    assert get_problem("Power2_X2").labels() == ("X2",)
    assert get_problem("Power2_X2_reverse").labels() == ("X2", "X2_reverse")
    assert get_problem("Fitness").labels() == ("X2", "X2_reverse", "Fitness")


def test_power2_objectives_and_fronts():
    p = power2_x2(4, 10.0)
    np.testing.assert_allclose(p.evaluate(np.array([[1.0, 2, 3, 4], [0, 0, 0, 0]])).ravel(), [30.0, 0.0])
    q = power2_x2_reverse(4, 10.0)
    f = q.evaluate(np.array([[0.0] * 4, [10.0] * 4, [5.0] * 4]))
    np.testing.assert_allclose(f, [[0, 400], [400, 0], [100, 100]])
    front = q.reference_front(2001)
    np.testing.assert_allclose(front[1000], [100, 100])
    # the diagonal points are mutually non-dominated and every other point is dominated by one of them
    x = np.random.default_rng(0).uniform(-10, 10, (200, 4))
    fx = q.evaluate(x)
    assert nondominated_mask(front).all()
    for point in fx:
        assert np.any(dominates(front, point))
    r = fitness(3, 10.0)
    values = r.evaluate(np.array([[0.0, 10.0, 0.0], [5.0, 5.0, 5.0]]))
    assert values[0, 2] == 0.0 and values[1, 2] == pytest.approx(3 * 25 * 25 / 100)
    assert r.reference_front is None and r.hv_reference() is not None


def test_get_problem_validates_options():
    assert get_problem("DTLZ2", n_obj=5).n_obj == 5 and get_problem("zdt1", n_var=7).n_var == 7
    assert get_problem("wfg4", n_obj=4, k=6, l=10).n_var == 16
    for name, options in (("nope", {}), ("zdt1", {"n_obj": 3}), ("sch", {"n_var": 2}), ("dtlz2", {"l": 3}),
                          ("power2_x2", {"n_obj": 2}), ("power2_x2", {"n_var": 0})):
        with pytest.raises(ValueError):
            get_problem(name, **options)
    assert len(PROBLEMS) == len(problem_names()) == 3 + 1 + 5 + 4 + 9
