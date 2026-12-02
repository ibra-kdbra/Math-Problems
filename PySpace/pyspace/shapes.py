"""Primitive shapes and their signed distance functions.

A shape is evaluated in the folded space reached by the folds before it.  Its signed distance
``sd(x)`` (negative inside) is computed on the first three components of the folded 4-vector
and divided by the fourth, the accumulated scale, to give a distance in the world.

Every shape also knows the nearest point of its surface (``nearest``), which
``Object.nearest_point`` unfolds back into the world, and writes its distance as a GLSL
expression of ``p.xyz`` using the helper functions defined in ``shaders/raymarch.frag``.

``colour`` is an RGB triple (each entry a number or a live-parameter name) or the string
``"orbit"``, which paints the shape with the current orbit-trap value.
"""

from __future__ import annotations

import math

import numpy as np

from .glsl import Emitter
from .values import Env, Scalar, Vector, accept_american_spelling, names_in, scalar, vector

ORBIT = "orbit"
SQRT3 = math.sqrt(3.0)


class Shape:
    """Base class: subclasses implement ``sd``, ``closest`` and ``glsl_sd``."""

    def __init_subclass__(cls, **kwargs):
        super().__init_subclass__(**kwargs)
        if "__init__" in cls.__dict__:  # color= and center= work in every shape
            cls.__init__ = accept_american_spelling(cls.__dict__["__init__"])

    def __init__(self, colour=(1.0, 1.0, 1.0)):
        self.colour: Vector | str = ORBIT if colour == ORBIT else vector(colour)

    @property
    def color(self) -> Vector | str:
        """American spelling of ``colour``."""
        return self.colour

    # --- to be provided by subclasses, all in the shape's local (folded) space
    def sd(self, x: np.ndarray, env: Env) -> float:
        raise NotImplementedError

    def closest(self, x: np.ndarray, env: Env) -> np.ndarray:
        raise NotImplementedError

    def glsl_sd(self, em: Emitter) -> str:
        raise NotImplementedError

    # --- shared
    def distance(self, p: np.ndarray, env: Env | None = None) -> float:
        """World-space distance estimate for the folded 4-vector ``p``."""
        return self.sd(np.asarray(p, dtype=np.float64)[:3], env or Env()) / float(p[3])

    def nearest(self, p: np.ndarray, env: Env | None = None) -> np.ndarray:
        """Nearest surface point to the folded point ``p``, in folded coordinates."""
        return self.closest(np.asarray(p, dtype=np.float64)[:3], env or Env())

    def paint(self, orbit: np.ndarray, env: Env) -> np.ndarray:
        return orbit.copy() if self.colour == ORBIT else env.vec(self.colour)  # type: ignore[arg-type]

    def glsl_colour(self, em: Emitter) -> str:
        return "orbit" if self.colour == ORBIT else em.vec(self.colour)  # type: ignore[arg-type]

    def live_names(self) -> set[str]:
        values = [v for v in vars(self).values() if isinstance(v, (str, tuple))]
        return names_in(*(v for v in values if v != ORBIT))

    def __repr__(self) -> str:
        args = ", ".join(f"{k}={v!r}" for k, v in vars(self).items())
        return f"{type(self).__name__}({args})"


Shape.__init__ = accept_american_spelling(Shape.__init__)  # type: ignore[method-assign]


def _rect_closest(d: np.ndarray, half: np.ndarray) -> np.ndarray:
    """Nearest point of the boundary of the axis-aligned box ``|d_i| <= half_i`` (any dimension)."""
    excess = np.abs(d) - half
    if np.any(excess > 0.0):
        return np.clip(d, -half, half)
    i = int(np.argmax(excess))  # inside: move to the nearest face
    out = d.copy()
    out[i] = math.copysign(half[i], d[i]) if d[i] != 0.0 else half[i]
    return out


def _rect_sd(d: np.ndarray, half: np.ndarray) -> float:
    excess = np.abs(d) - half
    return float(np.linalg.norm(np.maximum(excess, 0.0)) + min(float(np.max(excess)), 0.0))


class Sphere(Shape):
    """Ball of the given radius: ``sd(x) = |x - c| - r``."""

    def __init__(self, radius=1.0, centre=(0.0, 0.0, 0.0), colour=(1.0, 1.0, 1.0)):
        super().__init__(colour)
        self.radius: Scalar = scalar(radius)
        self.centre: Vector = vector(centre)

    def sd(self, x, env):
        return float(np.linalg.norm(x - env.vec(self.centre))) - env.num(self.radius)

    def closest(self, x, env):
        c = env.vec(self.centre)
        d = x - c
        n = float(np.linalg.norm(d))
        direction = d / n if n > 0.0 else np.array([1.0, 0.0, 0.0])
        return c + env.num(self.radius) * direction

    def glsl_sd(self, em):
        if self.centre == (0.0, 0.0, 0.0):
            return f"length(p.xyz) - {em.num(self.radius)}"
        return f"length(p.xyz - {em.vec(self.centre)}) - {em.num(self.radius)}"


class Box(Shape):
    """Axis-aligned box with the given half-size (a number or a 3-vector); exact distance."""

    def __init__(self, half_size=1.0, centre=(0.0, 0.0, 0.0), colour=(1.0, 1.0, 1.0)):
        super().__init__(colour)
        self.half_size: Vector = vector(half_size)
        self.centre: Vector = vector(centre)

    def sd(self, x, env):
        return _rect_sd(x - env.vec(self.centre), env.vec(self.half_size))

    def closest(self, x, env):
        c = env.vec(self.centre)
        return c + _rect_closest(x - c, env.vec(self.half_size))

    def glsl_sd(self, em):
        return f"sd_box(p.xyz - {em.vec(self.centre)}, {em.vec(self.half_size)})"


class Tetrahedron(Shape):
    """Regular tetrahedron with vertices ``r (1, 1, 1)``, ``r (1, -1, -1)``, ``r (-1, 1, -1)``
    and ``r (-1, -1, 1)``.

    The distance estimate is the largest signed distance to the four face planes,
    ``(max(-x-y-z, -x+y+z, x-y+z, x+y-z) - r) / sqrt(3)``: exact inside and near the faces,
    a lower bound near the edges and vertices.  ``closest`` is exact."""

    VERTICES = np.array([[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]], dtype=np.float64)

    def __init__(self, radius=1.0, colour=(1.0, 1.0, 1.0)):
        super().__init__(colour)
        self.radius: Scalar = scalar(radius)

    def sd(self, x, env):
        # the face opposite vertex v has outward normal -v / sqrt(3)
        return float(np.max(-self.VERTICES @ x) - env.num(self.radius)) / SQRT3

    def closest(self, x, env):
        r = env.num(self.radius)
        corners = self.VERTICES * r
        normals = -self.VERTICES / SQRT3
        heights = normals @ x - r / SQRT3
        if np.all(heights <= 0.0):  # inside: drop onto the closest face plane
            i = int(np.argmax(heights))
            return x - heights[i] * normals[i]
        candidates = [_closest_on_triangle(x, *np.delete(corners, i, axis=0)) for i in range(4)]
        return min(candidates, key=lambda c: float(np.linalg.norm(c - x)))

    def glsl_sd(self, em):
        return f"sd_tetrahedron(p.xyz, {em.num(self.radius)})"


def _closest_on_triangle(x: np.ndarray, a: np.ndarray, b: np.ndarray, c: np.ndarray) -> np.ndarray:
    """Closest point to ``x`` on the triangle ``abc``, by locating ``x`` among the seven
    Voronoi regions of the triangle (three vertices, three edges, the face)."""
    ab, ac, ax = b - a, c - a, x - a
    d1, d2 = ab @ ax, ac @ ax
    if d1 <= 0.0 and d2 <= 0.0:
        return a
    bx = x - b
    d3, d4 = ab @ bx, ac @ bx
    if d3 >= 0.0 and d4 <= d3:
        return b
    vc = d1 * d4 - d3 * d2
    if vc <= 0.0 and d1 >= 0.0 and d3 <= 0.0:
        return a + ab * (d1 / (d1 - d3))
    cx = x - c
    d5, d6 = ab @ cx, ac @ cx
    if d6 >= 0.0 and d5 <= d6:
        return c
    vb = d5 * d2 - d1 * d6
    if vb <= 0.0 and d2 >= 0.0 and d6 <= 0.0:
        return a + ac * (d2 / (d2 - d6))
    va = d3 * d6 - d5 * d4
    if va <= 0.0 and d4 - d3 >= 0.0 and d5 - d6 >= 0.0:
        return b + (c - b) * ((d4 - d3) / ((d4 - d3) + (d5 - d6)))
    total = va + vb + vc
    return a + ab * (vb / total) + ac * (vc / total)


class InfCross(Shape):
    """Union of three infinite square bars of half-width ``h`` along the x, y and z axes (the
    hole pattern of the Menger sponge)."""

    AXES = (0, 1, 2)

    def __init__(self, half_width=1.0, colour=(1.0, 1.0, 1.0)):
        super().__init__(colour)
        self.half_width: Scalar = scalar(half_width)

    def _bars(self, x, env):
        h = env.num(self.half_width)
        for axis in self.AXES:
            others = [i for i in range(3) if i != axis]
            yield others, _rect_sd(x[others], np.array([h, h])), h

    def sd(self, x, env):
        return min(d for _, d, _ in self._bars(x, env))

    def closest(self, x, env):
        others, _, h = min(self._bars(x, env), key=lambda bar: bar[1])
        out = x.copy()
        out[others] = _rect_closest(x[others], np.array([h, h]))
        return out

    def glsl_sd(self, em):
        h = em.num(self.half_width)
        bars = {0: "p.yz", 1: "p.zx", 2: "p.xy"}
        terms = [f"sd_rect({bars[a]}, vec2({h}))" for a in self.AXES]
        expr = terms[0]
        for term in terms[1:]:
            expr = f"min({expr}, {term})"
        return expr


class InfCrossXY(InfCross):
    """Two infinite square bars, along the x and y axes."""

    AXES = (0, 1)


class InfLine(Shape):
    """Infinite cylinder of the given radius around the line through ``centre`` along
    ``direction``."""

    def __init__(self, radius=1.0, direction=(0.0, 0.0, 1.0), centre=(0.0, 0.0, 0.0),
                 colour=(1.0, 1.0, 1.0)):
        super().__init__(colour)
        self.radius: Scalar = scalar(radius)
        self.direction: Vector = vector(direction)
        self.centre: Vector = vector(centre)

    def _split(self, x, env):
        u = env.vec(self.direction)
        u = u / np.linalg.norm(u)
        d = x - env.vec(self.centre)
        foot = x - (d - (d @ u) * u)
        return foot, x - foot

    def sd(self, x, env):
        _, off = self._split(x, env)
        return float(np.linalg.norm(off)) - env.num(self.radius)

    def closest(self, x, env):
        foot, off = self._split(x, env)
        n = float(np.linalg.norm(off))
        if n == 0.0:  # on the axis: any perpendicular direction will do
            u = env.vec(self.direction)
            off = np.cross(u, [1.0, 0.0, 0.0] if abs(u[0]) < 0.9 else [0.0, 1.0, 0.0])
            n = float(np.linalg.norm(off))
        return foot + off * (env.num(self.radius) / n)

    def glsl_sd(self, em):
        return (f"sd_line(p.xyz - {em.vec(self.centre)}, normalize({em.vec(self.direction)}), "
                f"{em.num(self.radius)})")


class _AxisPlane(Shape):
    """The plane ``x_axis = offset`` as a thin sheet (``|x_axis - offset|``) or, for the
    half-space variants, the solid side ``x_axis <= offset`` (``x_axis - offset``)."""

    AXIS = 0
    SOLID = False

    def __init__(self, offset=0.0, colour=(1.0, 1.0, 1.0)):
        super().__init__(colour)
        self.offset: Scalar = scalar(offset)

    def sd(self, x, env):
        h = float(x[self.AXIS]) - env.num(self.offset)
        return h if self.SOLID else abs(h)

    def closest(self, x, env):
        out = x.copy()
        out[self.AXIS] = env.num(self.offset)
        return out

    def glsl_sd(self, em):
        h = f"p.{'xyz'[self.AXIS]} - {em.num(self.offset)}"
        return f"({h})" if self.SOLID else f"abs({h})"


class XPlane(_AxisPlane):
    AXIS, SOLID = 0, False


class YPlane(_AxisPlane):
    AXIS, SOLID = 1, False


class ZPlane(_AxisPlane):
    AXIS, SOLID = 2, False


class XHalfSpace(_AxisPlane):
    AXIS, SOLID = 0, True


class YHalfSpace(_AxisPlane):
    AXIS, SOLID = 1, True


class ZHalfSpace(_AxisPlane):
    AXIS, SOLID = 2, True
