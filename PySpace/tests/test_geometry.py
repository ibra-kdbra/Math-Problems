"""Shapes, folds and nearest points on the Python side (no GPU needed)."""

import math

import numpy as np
import pytest

from pyspace import (Box, FoldAbs, FoldBox, FoldInversion, FoldMenger, FoldPlane, FoldRepeatX,
                     FoldRepeatXYZ, FoldRepeatY, FoldRepeatZ, FoldRotateX, FoldRotateY, FoldRotateZ,
                     FoldScaleOrigin, FoldScaleTranslate, FoldSierpinski, FoldSphere, FoldTranslate,
                     InfCross, InfCrossXY, InfLine, Object, Sphere, Tetrahedron, XHalfSpace, YPlane,
                     ZHalfSpace)
from pyspace.examples import EXAMPLES, live_values
from pyspace.values import Env


def point(x, y, z, w=1.0):
    return np.array([x, y, z, w], dtype=np.float64)


def random_points(n, seed, spread=2.0):
    rng = np.random.default_rng(seed)
    return [np.append(rng.normal(size=3) * spread, 1.0) for _ in range(n)]


# ------------------------------------------------------------------ shapes

def test_sphere_and_box_distances():
    assert Sphere(1.0).distance(point(2, 0, 0)) == pytest.approx(1.0)
    assert Sphere(1.0, centre=(1, 2, 3)).distance(point(1, 2, 0)) == pytest.approx(2.0)
    assert Box(1.0).distance(point(3, 0, 0)) == pytest.approx(2.0)
    assert Box(1.0).distance(point(0, 0, 0)) == pytest.approx(-1.0)
    assert Box(1.0).distance(point(2, 2, 1)) == pytest.approx(math.sqrt(2))
    assert Box((1, 2, 3), centre=(1, 1, 1)).distance(point(1, 1, 5)) == pytest.approx(1.0)


def test_distance_is_divided_by_the_accumulated_scale():
    assert Sphere(1.0).distance(point(2, 0, 0, 2.0)) == pytest.approx(0.5)
    assert Box(1.0).distance(point(3, 0, 0, 4.0)) == pytest.approx(0.5)


def test_tetrahedron_estimate_is_exact_on_faces_and_a_bound_elsewhere():
    t = Tetrahedron(1.0)
    assert t.distance(point(1, 1, 1)) == pytest.approx(0.0, abs=1e-12)  # a vertex
    assert t.distance(point(0, 0, 0)) == pytest.approx(-1 / math.sqrt(3))  # inradius r / sqrt(3)
    # beyond a vertex the estimate is the distance to a face plane, less than the true distance
    assert t.distance(point(2, 2, 2)) == pytest.approx(1 / math.sqrt(3))
    assert t.distance(point(2, 2, 2)) <= math.dist((2, 2, 2), (1, 1, 1))


def tetrahedron_surface_samples(n=20000, seed=3):
    """Uniform random points on the four faces, as an independent reference surface."""
    rng = np.random.default_rng(seed)
    corners = Tetrahedron.VERTICES
    samples = []
    for face in range(4):
        a, b, c = np.delete(corners, face, axis=0)
        u, v = rng.random((2, n // 4))
        flip = u + v > 1
        u[flip], v[flip] = 1 - u[flip], 1 - v[flip]
        samples.append(a + np.outer(u, b - a) + np.outer(v, c - a))
    return np.vstack(samples)


def test_tetrahedron_nearest_point_matches_brute_force():
    t = Tetrahedron(1.0)
    surface = tetrahedron_surface_samples()
    for p in random_points(60, seed=4, spread=1.5):
        q = t.nearest(p)
        brute = np.min(np.linalg.norm(surface - p[:3], axis=1))
        exact = np.linalg.norm(q - p[:3])
        assert exact <= brute + 1e-12           # nothing on the surface is closer ...
        assert exact == pytest.approx(brute, abs=0.03)  # ... and the samples get close to it
        assert t.sd(q, Env()) == pytest.approx(0.0, abs=1e-9)  # q lies on the boundary
        assert t.distance(p) <= exact + 1e-12   # the estimate is a lower bound


@pytest.mark.parametrize("shape", [
    Sphere(0.7, centre=(0.2, -0.1, 0.3)), Box((0.5, 1.0, 1.5), centre=(0.1, 0.0, -0.2)),
    InfCross(0.4), InfCrossXY(0.6), InfLine(0.5, direction=(1, 2, 2), centre=(0.3, 0, 0)),
    YPlane(0.25), XHalfSpace(-0.5), ZHalfSpace(0.7),
], ids=lambda s: type(s).__name__)
def test_nearest_point_lies_on_the_surface_at_the_estimated_distance(shape):
    outside = [p for p in random_points(300, seed=5) if shape.distance(p) > 0]
    assert len(outside) > 50
    for p in outside:
        q = shape.nearest(p)
        assert shape.sd(q, Env()) == pytest.approx(0.0, abs=1e-9)
        # these estimates are exact outside, so they equal the distance to the nearest point
        assert np.linalg.norm(q - p[:3]) == pytest.approx(shape.distance(p), abs=1e-9)


@pytest.mark.parametrize("shape", [Sphere(0.8), Box((0.3, 0.6, 0.9)), InfCross(0.5), Tetrahedron(1.2),
                                   InfLine(0.3)], ids=lambda s: type(s).__name__)
def test_estimates_are_1_lipschitz(shape):
    rng = np.random.default_rng(6)
    for _ in range(300):
        a, b = np.append(rng.normal(size=3) * 2, 1), np.append(rng.normal(size=3) * 2, 1)
        assert abs(shape.distance(a) - shape.distance(b)) <= np.linalg.norm(a - b) + 1e-12


# ------------------------------------------------------------------ folds

def every_fold():
    return [
        FoldPlane((0.6, 0.8, 0.0), 0.3), FoldPlane((0, 0, -1), -1), FoldPlane((1, 1, 1), 0.0),
        FoldAbs(), FoldAbs((0.3, -0.7, 1.1)), FoldSierpinski(), FoldMenger(),
        FoldScaleTranslate(1.7, (0.2, -0.4, 0.9)), FoldScaleTranslate(-2.0, (1, 1, 1)),
        FoldTranslate((1, -2, 3)), FoldScaleOrigin(2.0), FoldScaleOrigin(-1.5),
        FoldBox((0.8, 1.0, 1.3)), FoldSphere(0.5, 1.0), FoldInversion(), FoldInversion(1.5),
        FoldRotateX(0.7), FoldRotateY(-1.1), FoldRotateZ(2.3),
        FoldRepeatX(2.0), FoldRepeatY(1.5), FoldRepeatZ(3.0), FoldRepeatXYZ(2.5),
    ]


@pytest.mark.parametrize("fold", every_fold(), ids=lambda f: type(f).__name__)
def test_unfold_undoes_fold(fold):
    for p in random_points(500, seed=1):
        env = Env(origin=p[:3] * 0.5)  # FoldScaleOrigin adds the world point back in
        folded = fold.fold(p, env)
        np.testing.assert_allclose(fold.unfold(folded[:3], p, env), p[:3], atol=1e-10)


@pytest.mark.parametrize("fold", [f for f in every_fold() if isinstance(
    f, (FoldPlane, FoldAbs, FoldSierpinski, FoldMenger, FoldBox, FoldRotateX, FoldRotateY, FoldRotateZ))],
    ids=lambda f: type(f).__name__)
def test_reflection_folds_never_stretch_space(fold):
    # continuous piecewise isometries: distances can only shrink, so the distance estimate
    # of anything built after them stays a lower bound, and w is left alone
    rng = np.random.default_rng(2)
    for _ in range(500):
        a = np.append(rng.normal(size=3) * 2, 1.0)
        b = a.copy()
        b[:3] += rng.normal(size=3) * 0.3
        fa, fb = fold.fold(a, Env()), fold.fold(b, Env())
        assert np.linalg.norm(fa[:3] - fb[:3]) <= np.linalg.norm(a[:3] - b[:3]) + 1e-9
        assert fa[3] == 1.0


def test_folds_and_the_scale_they_record():
    p = point(0.2, 0.0, 0.0)
    assert FoldSphere(0.5, 1.0).fold(p, Env())[3] == pytest.approx(4.0)  # inside the inner sphere
    assert FoldSphere(0.5, 1.0).fold(point(0.8, 0, 0), Env())[3] == pytest.approx(1 / 0.64)
    assert FoldSphere(0.5, 1.0).fold(point(2.0, 0, 0), Env())[3] == pytest.approx(1.0)
    assert FoldScaleTranslate(-3.0).fold(p, Env())[3] == pytest.approx(3.0)
    q = FoldScaleOrigin(2.0).fold(point(1, 2, 3, 2.0), Env(origin=np.array([0.5, 0.5, 0.5])))
    np.testing.assert_allclose(q, [2.5, 4.5, 6.5, 5.0])
    np.testing.assert_allclose(FoldInversion(2.0).fold(point(4, 0, 0), Env()), [1, 0, 0, 0.25])
    np.testing.assert_allclose(FoldMenger().fold(point(1, 3, 2), Env())[:3], [3, 2, 1])
    # x + y < 0 swaps and negates x, y; then x + z < 0 does the same to x, z
    np.testing.assert_allclose(FoldSierpinski().fold(point(-2, 1, 0.5), Env())[:3], [-0.5, 2, 1])
    np.testing.assert_allclose(FoldBox(1.0).fold(point(1.5, -3, 0.5), Env())[:3], [0.5, 1, 0.5])
    np.testing.assert_allclose(FoldRotateZ(math.pi / 2).fold(point(1, 0, 0), Env())[:3], [0, 1, 0],
                               atol=1e-12)
    np.testing.assert_allclose(FoldRepeatX(2.0).fold(point(2.9, 5, 5), Env())[:3], [0.9, 5, 5])


def test_fold_abs_unfold_reflects_each_axis_about_its_own_centre():
    q = FoldAbs((0.0, 1.0, 2.0)).unfold(np.array([5.0, 5.0, 5.0]), point(-1, -1, -1), Env())
    np.testing.assert_allclose(q, [-5, -3, -1])


def test_live_parameters_behave_like_the_numbers_they_hold():
    live = {"0": 0.7, "s": 1.9, "a": 0.3}
    constant = Object(FoldRotateY(0.7), FoldScaleTranslate(1.9, (0.3, 0.0, -1.0)), Box(1.0))
    variable = Object(FoldRotateY("0"), FoldScaleTranslate("s", ("a", 0.0, -1.0)), Box(1.0))
    assert variable.live_names() == {"0", "s", "a"}
    for p in random_points(50, seed=7):
        assert variable.distance(p, live) == pytest.approx(constant.distance(p))
    with pytest.raises(KeyError, match="live parameter"):
        variable.distance(point(0, 0, 0))


# ------------------------------------------------------------------ objects

@pytest.mark.parametrize("centre, p, image", [
    ((0, 0, 0), (-2.0, 1.2, -0.8), (-1, 1, -1)),
    ((0, 1, 2), (-2.0, -0.5, 0.2), (-1, 0, 1)),
])
def test_nearest_point_of_a_folded_sphere(centre, p, image):
    # a ball of radius 0.5 at centre + (1, 1, 1), mirrored by the abs fold about centre into
    # eight copies; the one nearest to p is centred at `image`
    obj = Object(FoldAbs(centre), Sphere(0.5, centre=tuple(np.add(centre, (1, 1, 1)))))
    nearest = obj.nearest_point(p)
    assert math.dist(nearest, image) == pytest.approx(0.5)
    assert math.dist(nearest, p) == pytest.approx(obj.distance(p))
    assert obj.distance(nearest) == pytest.approx(0.0, abs=1e-12)


def test_union_colour_and_nested_objects():
    red, blue = (1, 0, 0), (0, 0, 1)
    obj = Object(Sphere(1.0, colour=red), Object(FoldTranslate((-5, 0, 0)), Sphere(1.0, colour=blue)))
    assert obj.distance((3, 0, 0)) == pytest.approx(1.0)
    np.testing.assert_allclose(obj.colour((-1.5, 0, 0)), red)
    np.testing.assert_allclose(obj.colour((4.5, 0, 0)), blue)
    np.testing.assert_allclose(obj.nearest_point((7, 0, 0)), [6, 0, 0])
    # folds inside a nested object do not affect what comes after it
    after = Object(Object(FoldTranslate((-5, 0, 0)), Sphere(0.1)), Sphere(1.0))
    assert after.distance((0, 0, 3)) == pytest.approx(2.0)


def test_orbit_colour_records_the_path_through_the_folds():
    from pyspace import OrbitInitInf, OrbitMinAbs, OrbitSum
    obj = Object(OrbitInitInf(), FoldScaleTranslate(2.0), OrbitMinAbs((1, 10, 100)),
                 FoldTranslate((1, 1, 1)), OrbitMinAbs(), Sphere(1.0, colour="orbit"))
    # after the scale p = (2, -4, 1); after the translation (3, -3, 2)
    np.testing.assert_allclose(obj.colour((1, -2, 0.5)), [2, 3, 2])
    summed = Object(OrbitSum(), FoldScaleTranslate(-1.0), OrbitSum(), Sphere(1.0, colour="orbit"))
    np.testing.assert_allclose(summed.colour((1, 2, 3)), [0, 0, 0])


@pytest.mark.parametrize("name", sorted(EXAMPLES))
def test_examples_have_sound_estimates_and_nearest_points(name):
    example = EXAMPLES[name]
    obj, live = example.build(), live_values(name)
    start = np.array(example.position)
    assert obj.distance(start, live) > 0.0, "the camera must start outside the fractal"
    nearest = obj.nearest_point(start, live)
    assert nearest.shape == (3,) and np.all(np.isfinite(nearest))
    # the distance estimate never exceeds the distance to a point of the surface
    assert np.linalg.norm(start - nearest) >= obj.distance(start, live) - 1e-9
    colour = obj.colour(start, live)
    assert colour.shape == (3,) and np.all(np.isfinite(colour))
