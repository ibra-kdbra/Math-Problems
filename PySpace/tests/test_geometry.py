"""Distance estimators, folds and nearest points on the Python side (no GPU needed)."""

import math
import os

import numpy as np
import pytest

os.environ.setdefault("PYGAME_HIDE_SUPPORT_PROMPT", "1")

import ray_marcher_demo as demo  # noqa: E402
from pyspace import fold as F  # noqa: E402
from pyspace.geo import Box, Sphere, Tetrahedron  # noqa: E402
from pyspace.object import Object  # noqa: E402

DEMO_FRACTALS = ["infinite_spheres", "butterweed_hills", "mandelbox", "mausoleum", "menger",
                 "tree_planet", "sierpinski_tetrahedron", "snow_stadium", "test_fractal"]


def point(x, y, z, w=1.0):
    return np.array([x, y, z, w], dtype=np.float64)


def test_sphere_and_box_distances():
    assert Sphere(1.0).DE(point(2, 0, 0)) == pytest.approx(1.0)
    assert Sphere(1.0, c=(1, 2, 3)).DE(point(1, 2, 0)) == pytest.approx(2.0)
    assert Box((1, 1, 1)).DE(point(3, 0, 0)) == pytest.approx(2.0)
    assert Box((1, 1, 1)).DE(point(0, 0, 0)) == pytest.approx(-1.0)
    assert Box((1, 1, 1)).DE(point(2, 2, 1)) == pytest.approx(math.sqrt(2))


def test_tetrahedron_distance_bound():
    t = Tetrahedron(1.0)
    assert t.DE(point(1, 1, 1)) == pytest.approx(0.0, abs=1e-12)  # a vertex
    # towards that vertex the estimate is the distance to the face planes, a lower bound
    assert t.DE(point(2, 2, 2)) == pytest.approx(1 / math.sqrt(3))
    assert t.DE(point(2, 2, 2)) <= math.dist((2, 2, 2), (1, 1, 1))


def test_distance_scales_with_w():
    # p.w accumulates the scale of the folds applied so far
    assert Sphere(1.0).DE(point(2, 0, 0, 2.0)) == pytest.approx(0.5)
    assert Box((1, 1, 1)).DE(point(3, 0, 0, 4.0)) == pytest.approx(0.5)


def test_infinite_spheres_distance_at_the_start_position():
    assert demo.infinite_spheres().DE(point(0, 0, 12)) == pytest.approx(math.sqrt(3) - 0.5, abs=1e-6)


def every_fold():
    return [
        F.FoldPlane((0.6, 0.8, 0.0), 0.3), F.FoldPlane((0, 0, -1), -1),
        F.FoldAbs(), F.FoldAbs((0.3, -0.7, 1.1)), F.FoldSierpinski(), F.FoldMenger(),
        F.FoldScaleTranslate(1.7, (0.2, -0.4, 0.9)), F.FoldScaleTranslate(-2.0, (1, 1, 1)),
        F.FoldScaleOrigin(2.0), F.FoldBox((0.8, 1.0, 1.3)), F.FoldSphere(0.5, 1.0),
        F.FoldInversion(), F.FoldRotateX(0.7), F.FoldRotateY(-1.1), F.FoldRotateZ(2.3),
        F.FoldRepeatX(2.0), F.FoldRepeatY(1.5), F.FoldRepeatZ(3.0), F.FoldRepeatXYZ(2.5),
    ]


@pytest.mark.parametrize("fold", every_fold(), ids=lambda f: type(f).__name__)
def test_unfold_undoes_fold(fold):
    rng = np.random.default_rng(1)
    for _ in range(500):
        p = np.append(rng.normal(size=3) * 2.0, 1.0)
        if hasattr(fold, "o"):
            fold.o = p.copy()  # FoldScaleOrigin adds the ray origin; Object.DE/NP set it
        folded = p.copy()
        fold.fold(folded)
        q = folded[:3].copy()
        fold.unfold(p, q)
        # fold parameters are stored as float32, hence the tolerance
        np.testing.assert_allclose(q, p[:3], atol=1e-5)


def test_fold_abs_unfold_reflects_each_axis_about_its_own_centre():
    q = np.array([5.0, 5.0, 5.0, 1.0])
    F.FoldAbs((0.0, 1.0, 2.0)).unfold(point(-1, -1, -1), q)
    np.testing.assert_allclose(q[:3], [-5, -3, -1])


@pytest.mark.parametrize("centre, p, image", [
    ((0, 0, 0), (-2.0, 1.2, -0.8), (-1, 1, -1)),
    ((0, 1, 2), (-2.0, -0.5, 0.2), (-1, 0, 1)),
])
def test_nearest_point_of_a_folded_sphere(centre, p, image):
    # a sphere of radius 0.5 at (1, 2, 3) - centre is mirrored by the abs fold into
    # copies; the nearest point from p lies on the copy at `image`
    obj = Object()
    obj.add(F.FoldAbs(centre))
    obj.add(Sphere(0.5, c=tuple(np.add(centre, (1, 1, 1)))))
    start = point(*p)
    nearest = obj.NP(start)
    assert math.dist(nearest, image) == pytest.approx(0.5, abs=1e-6)
    assert math.dist(nearest, start[:3]) == pytest.approx(obj.DE(start), abs=1e-6)


@pytest.mark.parametrize("name", [n for n in DEMO_FRACTALS if n != "sierpinski_tetrahedron"])
def test_nearest_point_works_for_demo_fractals(name):
    # Tetrahedron has no NP, so sierpinski_tetrahedron is left out
    obj = getattr(demo, name)()
    start = np.array([0, 0, 12.0, 1.0], dtype=np.float32)
    nearest = obj.NP(start)
    assert nearest.shape == (3,) and np.all(np.isfinite(nearest))
    # the distance estimate never exceeds the distance to a surface point
    assert np.linalg.norm(start[:3] - nearest) >= obj.DE(start) - 1e-4
