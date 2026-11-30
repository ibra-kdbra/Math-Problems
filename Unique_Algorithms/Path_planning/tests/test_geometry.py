import math

import numpy as np
import pytest

from pathplan import Circle, World, parse_circles, path_length, segment_circle_distance, segment_hits_circle

UNIT = Circle(0.0, 0.0, 1.0)


@pytest.mark.parametrize(
    "p, q, expected",
    [
        ((-2, 1), (2, 1), 1.0),  # perpendicular foot inside the segment
        ((-2, 3), (2, 3), 3.0),
        ((2, 0), (3, 0), 2.0),  # foot beyond p: clamp to the end point
        ((-3, 0), (-2, 0), 2.0),  # foot beyond q
        ((3, 4), (3, 4), 5.0),  # degenerate segment = point
        ((0, -5), (0, 5), 0.0),  # vertical segment through the centre (dx = 0)
        ((1, 1), (4, 5), math.sqrt(2)),
    ],
)
def test_segment_circle_distance(p, q, expected):
    assert segment_circle_distance(p, q, (0, 0)) == pytest.approx(expected)
    assert segment_circle_distance(q, p, (0, 0)) == pytest.approx(expected)


def test_extension_through_disc_is_not_a_hit():
    # The infinite line y = 0 crosses the disc, the segment from x=2 to x=3 does not.
    assert not segment_hits_circle((2, 0), (3, 0), UNIT)
    assert not segment_hits_circle((-1.5, 2.0), (-1.2, 1.4), UNIT)  # line through the disc, segment short


@pytest.mark.parametrize(
    "p, q",
    [
        ((-2, 0), (2, 0)),  # straight through
        ((-2, 1), (2, 1)),  # tangent: the disc is closed, touching counts
        ((-0.2, 0.1), (0.3, -0.2)),  # entirely inside
        ((0.5, 0), (5, 0)),  # starts inside
        ((5, 0), (1, 0)),  # ends exactly on the rim
        ((0.3, 0.3), (0.3, 0.3)),  # a point inside
    ],
)
def test_segment_hits(p, q):
    assert segment_hits_circle(p, q, UNIT)


def test_world_segment_test_matches_dense_sampling():
    rng = np.random.default_rng(42)
    world = World.from_size(10, 10, [Circle(3, 3, 1.5), Circle(7, 6, 2.0), Circle(2, 8, 0.7)])
    t = np.linspace(0.0, 1.0, 4001)
    for _ in range(400):
        p, q = rng.uniform(0, 10, size=(2, 2))
        samples = p + t[:, None] * (q - p)
        min_gap = min(
            np.min(np.hypot(*(samples - (c.x, c.y)).T) - c.r) for c in world.obstacles
        )
        exact = world.segment_free(p, q)
        # Sampling can only over-estimate the gap, by at most half the sample spacing.
        tol = np.hypot(*(q - p)) / 4000
        if min_gap <= 0:
            assert not exact
        elif min_gap > tol:
            assert exact
        assert exact == all(not segment_hits_circle(p, q, c) for c in world.obstacles)


def test_bounds_and_points():
    world = World(0, -1, 4, 3, [Circle(2, 1, 0.5)])
    assert world.point_free((0, -1)) and world.point_free((4, 3))  # the rectangle is closed
    assert not world.point_free((4.01, 0))
    assert not world.point_free((2, 1.5))  # on the rim
    assert world.point_free((2, 1.51))
    assert not world.segment_free((1, 0), (5, 0))  # leaves the world
    assert world.clearance((2, 3)) == pytest.approx(1.5)
    assert World.from_size(1, 1).clearance((0.5, 0.5)) == math.inf


def test_invalid_worlds():
    with pytest.raises(ValueError):
        World(0, 0, 0, 1)
    with pytest.raises(ValueError):
        Circle(0, 0, 0)
    with pytest.raises(ValueError):
        Circle(0, math.nan, 1)


def test_parse_circles():
    assert parse_circles("1,2,3; 4.5, 6, 0.5") == (Circle(1, 2, 3), Circle(4.5, 6, 0.5))
    assert parse_circles("1, 2, 3\n\n4, 5, 6\n") == (Circle(1, 2, 3), Circle(4, 5, 6))
    assert parse_circles("none") == () == parse_circles("  ")
    for bad in ("1,2", "1,2,3,4", "a,b,c", "1,2,-1"):
        with pytest.raises(ValueError):
            parse_circles(bad)


def test_path_length():
    assert path_length(np.array([[0, 0], [3, 4], [3, 0]])) == pytest.approx(9.0)
    assert path_length(np.array([[1, 1]])) == 0.0
