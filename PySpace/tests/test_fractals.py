"""The example fractals against independent reference constructions."""

import itertools

import numpy as np
import pytest

from pyspace.examples import (EXAMPLES, _ice_crystal, infinite_spheres, live_values, mandelbox, menger,
                              sierpinski_tetrahedron)


def mandelbox_reference(c, scale, iterations=16):
    """The Mandelbox iteration written out plainly, with its running derivative."""
    c = np.asarray(c, dtype=np.float64)
    z, dr = c.copy(), 1.0
    for _ in range(iterations):
        z = np.where(z > 1, 2 - z, np.where(z < -1, -2 - z, z))  # box fold
        r2 = z @ z
        if r2 < 0.25:  # sphere fold: inner ball scaled by 1 / 0.25
            z, dr = z * 4.0, dr * 4.0
        elif r2 < 1.0:  # shell inverted in the unit sphere
            z, dr = z / r2, dr / r2
        z, dr = scale * z + c, dr * abs(scale) + 1.0
    return np.linalg.norm(z) / dr


@pytest.mark.parametrize("scale", [2.0, -1.5, 2.7])
def test_mandelbox_matches_the_plain_iteration(scale):
    box = mandelbox()
    rng = np.random.default_rng(10)
    for c in rng.uniform(-6, 6, size=(300, 3)):
        assert box.distance(c, {"0": scale}) == pytest.approx(mandelbox_reference(c, scale), rel=1e-9)
    assert box.distance((0, 0, 0), {"0": scale}) == 0.0  # the origin never escapes


def menger_level_inside(x, levels=8, half=3.0):
    """Base-3 test: a point of the cube [-half, half]^3 is in the level-n sponge unless, at
    some level, two of its coordinates have the middle digit 1."""
    u = (np.asarray(x) + half) / (2 * half)
    if np.any(u < 0) or np.any(u > 1):
        return False
    for k in range(1, levels + 1):
        digits = np.floor(u * 3**k) % 3
        if np.count_nonzero(digits == 1) >= 2:
            return False
    return True


def test_menger_sponge_agrees_with_the_base_3_digit_test():
    sponge = menger()
    rng = np.random.default_rng(11)
    checked = inside = 0
    for x in rng.uniform(-3.3, 3.3, size=(3000, 3)):
        d = sponge.distance(x)
        if abs(d) < 1e-9:
            continue  # on a face: either answer is right
        checked += 1
        inside += d < 0
        assert (d < 0) == menger_level_inside(x), x
    assert checked > 2900 and inside > 100


def chaos_game(maps, steps, seed):
    """Points of an attractor: iterate randomly chosen contractions from a fixed point."""
    rng = np.random.default_rng(seed)
    scale, offsets = maps
    x = offsets[0] / (1 - scale)
    points = []
    for i in range(steps):
        x = scale * x + offsets[rng.integers(len(offsets))]
        if i > 20:
            points.append(x.copy())
    return points


def test_menger_sponge_contains_its_attractor():
    # the 20 maps x -> x / 3 + t with t in {-2, 0, 2}^3 having at most one zero
    offsets = [np.array(t, float) for t in itertools.product((-2, 0, 2), repeat=3)
               if sum(c == 0 for c in t) <= 1]
    assert len(offsets) == 20
    sponge = menger()
    for x in chaos_game((1 / 3, offsets), 400, seed=12):
        assert sponge.distance(x) <= 1e-9


def test_sierpinski_tetrahedron_contains_its_attractor_and_not_the_middle():
    vertices = [3.0 * np.array(v, float) for v in ((1, 1, 1), (1, -1, -1), (-1, 1, -1), (-1, -1, 1))]
    tetra = sierpinski_tetrahedron()
    # x -> (x + v) / 2 contracts towards vertex v
    for x in chaos_game((0.5, [v / 2 for v in vertices]), 400, seed=13):
        assert tetra.distance(x) <= 1e-9
    # the first level removes the octahedron |x| + |y| + |z| < 3 between the four halves
    rng = np.random.default_rng(14)
    for x in rng.uniform(-1.4, 1.4, size=(200, 3)):
        if np.abs(x).sum() < 2.9:
            assert tetra.distance(x) > 0


def test_vicsek_crystal_contains_its_attractor_and_not_the_corners():
    offsets = [np.zeros(3)] + [s * 2 / 3 * np.eye(3)[i] for i in range(3) for s in (-1, 1)]
    crystal = _ice_crystal()
    for x in chaos_game((1 / 3, offsets), 400, seed=15):
        assert crystal.distance(x) <= 1e-9
    assert crystal.distance((0.7, 0.7, 0.0)) > 0  # a removed corner sub-cube
    assert crystal.distance((0.0, 0.0, 0.0)) < 0


def test_infinite_spheres_is_the_distance_to_the_odd_lattice():
    spheres = infinite_spheres()
    rng = np.random.default_rng(16)
    for x in rng.uniform(-20, 20, size=(300, 3)):
        nearest_centre = 2 * np.floor(x / 2) + 1  # odd coordinates
        assert spheres.distance(x) == pytest.approx(np.linalg.norm(x - nearest_centre) - 0.5)
    start = EXAMPLES["infinite_spheres"].position
    assert spheres.distance(start) == pytest.approx(np.sqrt(3) - 0.5)


@pytest.mark.parametrize("name", ["menger", "sierpinski_tetrahedron", "infinite_spheres",
                                  "snow_stadium", "mausoleum", "tree_planet"])
def test_estimates_of_similarity_folded_scenes_are_1_lipschitz(name):
    # reflections, rotations and uniform scalings (recorded in w) keep every shape's estimate
    # 1-Lipschitz, and so is their minimum: the ray marcher can never step through a surface
    obj, live = EXAMPLES[name].build(), live_values(name)
    rng = np.random.default_rng(17)
    centre = np.array(EXAMPLES[name].position) * 0.5
    for _ in range(150):
        a = centre + rng.normal(size=3) * 3.0
        b = a + rng.normal(size=3) * rng.choice([0.01, 0.3, 2.0])
        assert abs(obj.distance(a, live) - obj.distance(b, live)) <= np.linalg.norm(a - b) * (1 + 1e-9)
