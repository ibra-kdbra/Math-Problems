"""Example scenes for the demo.

Each example is a function returning an ``Object`` plus a recommended starting view, default
values for the live parameters '0' to '5' (changed with the keys listed in the README) and
render-option overrides.
"""

from __future__ import annotations

import math
from collections.abc import Callable
from dataclasses import dataclass, field

from .folds import (FoldAbs, FoldBox, FoldMenger, FoldPlane, FoldRepeatX, FoldRepeatXYZ, FoldRepeatZ,
                    FoldRotateX, FoldRotateY, FoldRotateZ, FoldScaleOrigin, FoldScaleTranslate,
                    FoldSierpinski, FoldSphere, FoldTranslate)
from .orbits import OrbitInitZero, OrbitMaxAbs, OrbitSumAbs
from .scene import Object
from .shapes import Box, Sphere, Tetrahedron, YHalfSpace


def infinite_spheres() -> Object:
    """Balls of radius 0.5 at every point with odd integer coordinates."""
    return Object(
        FoldTranslate((1.0, 1.0, 1.0)),
        FoldRepeatXYZ(2.0),
        Sphere(0.5, colour=(0.95, 0.55, 0.3)),
    )


def menger() -> Object:
    """Menger sponge of side 6: each pass keeps the 20 of the 27 sub-cubes that are not in
    the middle of a face or of the cube.

    After ``|p|`` and sorting ``x >= y >= z`` a point lies in the wedge whose sub-cubes are
    centred at (2/3, 2/3, 2/3) and (2/3, 2/3, 0) of the unit cube; scaling by 3 about
    (2/3, 2/3, 2/3) and mirroring ``z < -1`` onto ``z > -1`` maps both onto the whole cube."""
    sponge = Object(FoldScaleTranslate(1.0 / 3.0), OrbitInitZero())
    for _ in range(8):
        sponge.add(FoldAbs())
        sponge.add(FoldMenger())
        sponge.add(FoldScaleTranslate(3.0, (-2.0, -2.0, -2.0)))
        sponge.add(FoldPlane((0.0, 0.0, 1.0), -1.0))
        sponge.add(OrbitSumAbs((0.12, 0.09, 0.06)))
    sponge.add(Box(1.0, colour="orbit"))
    return sponge


def sierpinski_tetrahedron() -> Object:
    """Sierpinski tetrahedron of circumradius 3*sqrt(3): fold towards the vertex (1, 1, 1),
    then undo the contraction ``x -> (x + v) / 2`` towards it."""
    tetra = Object(FoldScaleTranslate(1.0 / 3.0), OrbitInitZero())
    for _ in range(12):
        tetra.add(FoldSierpinski())
        tetra.add(FoldScaleTranslate(2.0, (-1.0, -1.0, -1.0)))
        tetra.add(OrbitSumAbs((0.07, 0.05, 0.02)))
    tetra.add(Tetrahedron(1.0, colour="orbit"))
    return tetra


def mandelbox() -> Object:
    """The Mandelbox ``z -> s * sphere_fold(box_fold(z)) + c``.  Live parameter '0' is the
    scale ``s``; the estimate is ``|z| / dr`` after the last iteration."""
    box = Object(OrbitInitZero())
    for _ in range(16):
        box.add(FoldBox(1.0))
        box.add(FoldSphere(0.5, 1.0))
        box.add(FoldScaleOrigin("0"))
        box.add(OrbitSumAbs((0.03, 0.022, 0.015)))
    box.add(Sphere(0.0, colour="orbit"))
    return box


def _tree(levels: int, size: float, leaf=(0.25, 0.6, 0.2)) -> Object:
    """A branching tree of height about ``3 size`` standing on the origin along +y.  Each
    level is a trunk segment followed by four children turned out by 0.5 rad and scaled by
    0.68: mirroring x and z leaves one quadrant, the turn about y points its diagonal along x,
    and the turn about z tilts the child branch away from the trunk."""
    tree = Object(FoldScaleTranslate(1.0 / size))
    for level in range(levels):
        tree.add(Box((0.07, 0.5, 0.07), centre=(0.0, 0.5, 0.0), colour=(0.4, 0.27, 0.15)))
        tree.add(FoldTranslate((0.0, -0.95, 0.0)))
        tree.add(FoldPlane((1.0, 0.0, 0.0)))
        tree.add(FoldPlane((0.0, 0.0, 1.0)))
        tree.add(FoldRotateY(math.pi / 4 + 0.3 * (level % 2)))
        tree.add(FoldRotateZ(0.5))
        tree.add(FoldScaleTranslate(1.0 / 0.68))
    tree.add(Sphere(0.6, centre=(0.0, 0.4, 0.0), colour=leaf))
    return tree


def _upright(direction) -> list:
    """Rotations that turn ``direction`` onto +y (first about y, then about z)."""
    x, y, z = direction
    return [FoldRotateY(math.atan2(z, x)), FoldRotateZ(math.atan2(math.hypot(x, z), y))]


def tree_planet() -> Object:
    """A small planet covered in trees.  ``|p|`` followed by sorting the coordinates maps the
    whole sphere onto one 48th of it (``x >= y >= z >= 0``); the five trees planted in that
    wedge are copied all around by the folds, 6 + 12 + 8 + 24 + 48 = 98 trees in all (a tree
    on a mirror plane has fewer distinct copies)."""
    radius = 6.0
    planet = Object(Sphere(radius, colour=(0.45, 0.6, 0.3)))
    grove = Object(FoldAbs(), FoldMenger())
    plantings = [((1, 0, 0), 0.75), ((1, 1, 0), 0.6), ((1, 1, 1), 0.7), ((3, 1, 0), 0.5),
                 ((3, 2, 1), 0.55)]
    for direction, size in plantings:
        n = math.sqrt(sum(c * c for c in direction))
        unit = tuple(c / n for c in direction)
        root = tuple(-c * (radius - 0.05) for c in unit)
        leaf = (0.2 + 0.15 * size, 0.45 + 0.2 * size, 0.15)
        grove.add(Object(FoldTranslate(root), *_upright(unit), _tree(6, size, leaf)))
    planet.add(grove)
    return planet


def _ice_crystal() -> Object:
    """Vicsek fractal: each cube keeps its centre and the six cubes on its faces.

    After ``|p|`` and sorting, the two kept sub-cubes in the wedge are centred at the origin
    and at (2/3, 0, 0); mirroring ``x < 1/3`` across ``x = 1/3`` lays the first onto the
    second, which ``p -> 3 p - (2, 0, 0)`` scales back onto the whole cube."""
    crystal = Object()
    for _ in range(6):
        crystal.add(FoldAbs())
        crystal.add(FoldMenger())
        crystal.add(FoldPlane((1.0, 0.0, 0.0), 1.0 / 3.0))
        crystal.add(FoldScaleTranslate(3.0, (-2.0, 0.0, 0.0)))
    crystal.add(Box(1.0, colour=(0.7, 0.85, 1.0)))
    return crystal


def snow_stadium() -> Object:
    """A snowed-in square arena with stands of twelve steps on all four sides, a floodlight
    tower in each corner and an ice crystal (a Vicsek fractal) floating over the field.

    Mirroring x and z and then across ``x = z`` turns x into ``max(|x|, |z|)`` and z into
    ``min(|x|, |z|)``, so one straight flight of steps becomes the four stands and a single
    tower on the diagonal becomes four."""
    tread, rise, field = 0.8, 0.45, 6.0
    white = (0.93, 0.95, 1.0)
    stands = Object(FoldPlane((1.0, 0.0, 0.0)), FoldPlane((0.0, 0.0, 1.0)), FoldPlane((1.0, 0.0, -1.0)))
    for k in range(12):
        height = rise * (k + 1)
        stands.add(Box((tread / 2, height / 2, field + tread * (k + 1)),
                       centre=(field + tread * (k + 0.5), height / 2, 0.0), colour=white))
    corner = field + 12 * tread + 1.0
    stands.add(Box((0.25, 6.0, 0.25), centre=(corner, 6.0, corner), colour=(0.4, 0.42, 0.45)))
    stands.add(Box((1.0, 0.5, 0.15), centre=(corner - 0.6, 12.0, corner - 0.6), colour=(1.0, 0.95, 0.7)))
    crystal = Object(FoldTranslate((0.0, -3.5, 0.0)), FoldRotateY(0.6), FoldRotateX(0.55),
                     FoldScaleTranslate(1.0 / 2.5), _ice_crystal())
    return Object(YHalfSpace(0.0, colour=(0.97, 0.98, 1.0)), stands, crystal)


def butterweed_hills() -> Object:
    """Rolling hills (huge balls repeated every 14 units) covered in yellow-flowered weeds
    (a small branching plant repeated every 3 units, on stems long enough to reach the
    lowest ground)."""
    hills = Object(FoldRepeatX(14.0), FoldRepeatZ(14.0),
                   Sphere(20.0, centre=(0.0, -20.0, 0.0), colour=(0.4, 0.55, 0.2)))
    weed = Object(FoldRepeatX(3.0), FoldRepeatZ(3.0),
                  Box((0.04, 1.6, 0.04), centre=(0.0, -0.8, 0.0), colour=(0.3, 0.55, 0.15)),
                  FoldTranslate((0.0, -0.75, 0.0)))
    for _ in range(5):
        weed.add(Box((0.04, 0.4, 0.04), centre=(0.0, 0.4, 0.0), colour=(0.3, 0.55, 0.15)))
        weed.add(FoldTranslate((0.0, -0.75, 0.0)))
        weed.add(FoldPlane((1.0, 0.0, 0.0)))
        weed.add(FoldPlane((0.0, 0.0, 1.0)))
        weed.add(FoldRotateY(math.pi / 4))
        weed.add(FoldRotateZ(0.6))
        weed.add(FoldScaleTranslate(1.0 / 0.7))
    weed.add(Sphere(0.25, centre=(0.0, 0.2, 0.0), colour=(0.95, 0.8, 0.1)))
    return Object(YHalfSpace(-2.0, colour=(0.35, 0.45, 0.2)), hills, weed)


def mausoleum() -> Object:
    """A temple of temples: a platform, twelve columns, a roof and a dome, with a smaller
    copy of the whole building on each corner of the roof, five times over.  Mirroring x
    and z and across ``x = z`` means only three columns and one corner are written down."""
    stone, dome = (0.85, 0.82, 0.74), (0.45, 0.65, 0.55)
    hall = Object()
    for _ in range(5):
        hall.add(FoldPlane((1.0, 0.0, 0.0)))
        hall.add(FoldPlane((0.0, 0.0, 1.0)))
        hall.add(FoldPlane((1.0, 0.0, -1.0)))
        hall.add(Box((2.0, 0.15, 2.0), centre=(0.0, 0.15, 0.0), colour=stone))
        hall.add(Box((1.75, 0.1, 1.75), centre=(0.0, 0.4, 0.0), colour=stone))
        for z in (0.0, 0.75, 1.5):
            hall.add(Box((0.14, 0.9, 0.14), centre=(1.5, 1.4, z), colour=stone))
        hall.add(Box((1.85, 0.15, 1.85), centre=(0.0, 2.45, 0.0), colour=stone))
        hall.add(Sphere(1.15, centre=(0.0, 2.6, 0.0), colour=dome))
        hall.add(FoldTranslate((-1.35, -2.6, -1.35)))
        hall.add(FoldScaleTranslate(1.0 / 0.3))
    return Object(YHalfSpace(0.0, colour=(0.5, 0.48, 0.45)), hall)


def test_fractal() -> Object:
    """A playground: every live parameter changes a fold.  '0' and '1' are rotation angles,
    '2' the scale and '3', '4', '5' the offset of each pass."""
    shape = Object(OrbitInitZero())
    for _ in range(10):
        shape.add(FoldRotateX("0"))
        shape.add(FoldAbs())
        shape.add(FoldMenger())
        shape.add(FoldRotateZ("1"))
        shape.add(FoldScaleTranslate("2", ("3", "4", "5")))
        shape.add(OrbitMaxAbs((0.2, 0.1, 0.16)))
    shape.add(Box(1.0, colour="orbit"))
    return shape


@dataclass
class Example:
    build: Callable[[], Object]
    position: tuple[float, float, float]   # where the camera starts
    target: tuple[float, float, float]     # what it looks at
    live: dict[str, float] = field(default_factory=dict)   # values of the live parameters
    options: dict = field(default_factory=dict)            # RenderOptions overrides


DEFAULT_LIVE = {str(i): 0.0 for i in range(6)}

EXAMPLES: dict[str, Example] = {
    "infinite_spheres": Example(infinite_spheres, (0.0, 0.0, 12.0), (3.0, 2.0, 0.0),
                                options={"fog": 0.05}),
    "butterweed_hills": Example(butterweed_hills, (1.5, 1.2, 10.5), (-2.0, 0.5, 0.0),
                                options={"fog": 0.04, "shadows": 12.0}),
    "mandelbox": Example(mandelbox, (5.0, 4.0, 8.5), (0.0, 0.0, 0.0), live={"0": 2.0},
                         options={"occlusion": 0.008}),
    "mausoleum": Example(mausoleum, (3.0, 3.5, 7.0), (0.0, 2.2, 0.0), options={"shadows": 16.0}),
    "menger": Example(menger, (5.0, 3.5, 8.0), (0.0, 0.0, 0.0)),
    "tree_planet": Example(tree_planet, (3.0, 6.0, 11.0), (0.0, 0.0, 0.0),
                           options={"shadows": 16.0}),
    "sierpinski_tetrahedron": Example(sierpinski_tetrahedron, (3.0, 2.0, 8.0), (0.0, 0.0, 0.0)),
    "snow_stadium": Example(snow_stadium, (-9.0, 6.5, 13.0), (2.0, 0.0, -2.0),
                            options={"fog": 0.015, "shadows": 16.0, "ambient": 0.45,
                                     "background": (0.8, 0.85, 0.95), "zenith": (0.55, 0.65, 0.85)}),
    "test_fractal": Example(test_fractal, (0.0, 0.0, 7.0), (0.0, 0.0, 0.0),
                            live={"0": 0.1, "1": 0.2, "2": 2.0, "3": -2.0, "4": -1.5, "5": -1.0}),
}


def live_values(name: str) -> dict[str, float]:
    """The six live parameters of an example, with its defaults filled in."""
    return {**DEFAULT_LIVE, **EXAMPLES[name].live}
