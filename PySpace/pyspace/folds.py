"""Folds: maps of space onto part of itself.

A fold acts on the 4-vector ``p = (x, y, z, w)``.  The first three components are the point;
``w`` starts at 1 and is multiplied by the local scale factor of every fold that stretches
space, so that a primitive's distance measured in folded space, divided by ``w``, is again a
distance in the world.

Every fold provides three things:

* ``fold(p, env)``: the map itself, on a NumPy 4-vector (returns a new array);
* ``unfold(q, before, env)``: carries a point ``q`` of the folded space back to the space the
  fold was applied to.  Folds are piecewise maps, so the branch is chosen by ``before``, the
  point the fold was applied to; ``unfold(fold(p)[:3], p) == p[:3]``.  ``Object.nearest_point``
  uses this to bring a nearest point found in folded space back into the world;
* ``glsl(em)``: the same map as GLSL statements that modify ``vec4 p``.
"""

from __future__ import annotations

import math

import numpy as np

from .glsl import Emitter, literal
from .values import Env, Scalar, Vector, accept_american_spelling, names_in, scalar, vector


class Fold:
    """Base class: subclasses implement ``fold``, ``unfold`` and ``glsl``."""

    def __init_subclass__(cls, **kwargs):
        super().__init_subclass__(**kwargs)
        if "__init__" in cls.__dict__:  # center= works like centre=
            cls.__init__ = accept_american_spelling(cls.__dict__["__init__"])

    def fold(self, p: np.ndarray, env: Env) -> np.ndarray:
        raise NotImplementedError

    def unfold(self, q: np.ndarray, before: np.ndarray, env: Env) -> np.ndarray:
        raise NotImplementedError

    def glsl(self, em: Emitter) -> str:
        raise NotImplementedError

    def live_names(self) -> set[str]:
        return names_in(*(v for v in vars(self).values() if isinstance(v, (str, tuple))))

    def __repr__(self) -> str:
        args = ", ".join(f"{k}={v!r}" for k, v in vars(self).items())
        return f"{type(self).__name__}({args})"


# --------------------------------------------------------------------------- reflections

class FoldPlane(Fold):
    """Reflect the points behind a plane to its front.

    The plane is ``dot(p, n) = offset`` with ``n`` normalised; a point with
    ``dot(p, n) < offset`` is mirrored across it, so afterwards ``dot(p, n) >= offset``.
    """

    def __init__(self, normal=(1.0, 0.0, 0.0), offset=0.0):
        self.normal: Vector = vector(normal)
        self.offset: Scalar = scalar(offset)

    def _plane(self, env: Env) -> tuple[np.ndarray, float]:
        n = env.vec(self.normal)
        return n / np.linalg.norm(n), env.num(self.offset)

    def fold(self, p, env):
        n, d = self._plane(env)
        out = p.copy()
        side = out[:3] @ n - d
        if side < 0.0:
            out[:3] -= 2.0 * side * n
        return out

    def unfold(self, q, before, env):
        n, d = self._plane(env)
        if before[:3] @ n - d < 0.0:
            return q - 2.0 * (q @ n - d) * n
        return q.copy()

    def glsl(self, em):
        if any(isinstance(c, str) for c in self.normal):
            normal = f"normalize({em.vec(self.normal)})"
        else:
            n = np.array(self.normal, dtype=np.float64)
            normal = em.vec(tuple(n / np.linalg.norm(n)))
        return (f"{{ vec3 n = {normal}; "
                f"p.xyz -= 2.0 * min(dot(p.xyz, n) - {em.num(self.offset)}, 0.0) * n; }}")


class _MirrorSet(Fold):
    """A fixed sequence of reflections in planes through the origin.

    Each plane is given by an integer normal ``m`` with ``|m|^2 = 2``, so the reflection of a
    point behind it is simply ``p - dot(p, m) m`` (exact in floating point).
    """

    MIRRORS: tuple[tuple[int, int, int], ...] = ()

    def _sides(self, p: np.ndarray) -> list[bool]:
        """Run the reflections on ``p``; report which ones moved the point."""
        x = p[:3].copy()
        flipped = []
        for m in self.MIRRORS:
            s = x @ m
            flipped.append(bool(s < 0.0))
            if s < 0.0:
                x -= s * np.asarray(m, dtype=np.float64)
        return flipped

    def fold(self, p, env):
        out = p.copy()
        for m in self.MIRRORS:
            s = out[:3] @ m
            if s < 0.0:
                out[:3] -= s * np.asarray(m, dtype=np.float64)
        return out

    def unfold(self, q, before, env):
        out = q.copy()
        for m, flipped in reversed(list(zip(self.MIRRORS, self._sides(before), strict=True))):
            if flipped:
                out -= (out @ m) * np.asarray(m, dtype=np.float64)
        return out

    def glsl(self, em):
        lines = []
        for m in self.MIRRORS:
            mv = "vec3(" + ", ".join(f"{c:.1f}" for c in m) + ")"
            lines.append(f"p.xyz -= min(dot(p.xyz, {mv}), 0.0) * {mv};")
        return " ".join(lines)


class FoldMenger(_MirrorSet):
    """Sort the coordinates so that ``x >= y >= z``: the 48-fold symmetry of the cube once
    combined with ``FoldAbs``.  Mirrors: ``x = y``, ``x = z``, ``y = z``."""

    MIRRORS = ((1, -1, 0), (1, 0, -1), (0, 1, -1))


class FoldSierpinski(_MirrorSet):
    """Reflect across ``x + y = 0``, ``x + z = 0`` and ``y + z = 0``: the symmetry planes of
    the regular tetrahedron with a vertex at ``(1, 1, 1)``, folding space towards that vertex."""

    MIRRORS = ((1, 1, 0), (1, 0, 1), (0, 1, 1))


class FoldAbs(Fold):
    """``p -> |p - c| + c``: mirror across the three axis-aligned planes through ``c``."""

    def __init__(self, centre=(0.0, 0.0, 0.0)):
        self.centre: Vector = vector(centre)

    def fold(self, p, env):
        c = env.vec(self.centre)
        out = p.copy()
        out[:3] = np.abs(p[:3] - c) + c
        return out

    def unfold(self, q, before, env):
        c = env.vec(self.centre)
        return np.where(before[:3] < c, 2.0 * c - q, q)

    def glsl(self, em):
        if self.centre == (0.0, 0.0, 0.0):
            return "p.xyz = abs(p.xyz);"
        return f"{{ vec3 c = {em.vec(self.centre)}; p.xyz = abs(p.xyz - c) + c; }}"


class FoldBox(Fold):
    """The Mandelbox box fold ``p -> clamp(p, -r, r) * 2 - p``: each coordinate beyond the
    box ``[-r, r]`` is reflected about the face it crossed; inside the box nothing changes."""

    def __init__(self, half_size=1.0):
        self.half_size: Vector = vector(half_size)

    def fold(self, p, env):
        r = env.vec(self.half_size)
        out = p.copy()
        out[:3] = np.clip(p[:3], -r, r) * 2.0 - p[:3]
        return out

    def unfold(self, q, before, env):
        r = env.vec(self.half_size)
        x = before[:3]
        return np.where(x > r, 2.0 * r - q, np.where(x < -r, -2.0 * r - q, q))

    def glsl(self, em):
        return f"{{ vec3 r = {em.vec(self.half_size)}; p.xyz = clamp(p.xyz, -r, r) * 2.0 - p.xyz; }}"


# --------------------------------------------------------------------------- scalings

class FoldSphere(Fold):
    """The Mandelbox sphere fold.  With ``r = |p|``, ``m = min_radius`` and ``f = fixed_radius``
    it scales ``p`` (and ``w``) by ``k = clamp(f^2 / r^2, 1, f^2 / m^2)``: points inside the
    inner sphere are scaled by the constant ``f^2/m^2``, points in the shell are inverted in
    the sphere of radius ``f``, points outside it stay put."""

    def __init__(self, min_radius=0.5, fixed_radius=1.0):
        self.min_radius: Scalar = scalar(min_radius)
        self.fixed_radius: Scalar = scalar(fixed_radius)

    def _factor(self, p, env) -> float:
        m, f = env.num(self.min_radius), env.num(self.fixed_radius)
        r2 = max(float(p[:3] @ p[:3]), 1e-20)
        return min(max(f * f / r2, 1.0), f * f / (m * m))

    def fold(self, p, env):
        return p * self._factor(p, env)

    def unfold(self, q, before, env):
        return q / self._factor(before, env)

    def glsl(self, em):
        m, f = em.num(self.min_radius), em.num(self.fixed_radius)
        return (f"{{ float f2 = {f} * {f}; "
                f"p *= clamp(f2 / max(dot(p.xyz, p.xyz), 1e-20), 1.0, f2 / ({m} * {m})); }}")


class FoldInversion(Fold):
    """Inversion in the sphere of the given radius about the origin: ``p -> R^2 p / |p|^2``.
    Its local scale factor is ``R^2 / |p|^2``, which also multiplies ``w``.  It is its own
    inverse.  Inversion is not a similarity, so scenes using it may need a ``step_scale``
    below 1."""

    def __init__(self, radius=1.0):
        self.radius: Scalar = scalar(radius)

    def fold(self, p, env):
        r = env.num(self.radius)
        return p * (r * r / max(float(p[:3] @ p[:3]), 1e-20))

    def unfold(self, q, before, env):
        r = env.num(self.radius)
        return q * (r * r / max(float(q @ q), 1e-20))

    def glsl(self, em):
        r = em.num(self.radius)
        return f"p *= {r} * {r} / max(dot(p.xyz, p.xyz), 1e-20);"


class FoldScaleTranslate(Fold):
    """``p -> s p + t``, with ``w -> |s| w``.  A negative scale also mirrors through the origin."""

    def __init__(self, scale=1.0, offset=(0.0, 0.0, 0.0)):
        self.scale: Scalar = scalar(scale)
        self.offset: Vector = vector(offset)

    def fold(self, p, env):
        s, t = env.num(self.scale), env.vec(self.offset)
        out = p.copy()
        out[:3] = p[:3] * s + t
        out[3] = p[3] * abs(s)
        return out

    def unfold(self, q, before, env):
        return (q - env.vec(self.offset)) / env.num(self.scale)

    def glsl(self, em):
        s = em.num(self.scale)
        text = f"p.xyz *= {s}; p.w *= abs({s});"
        if self.offset != (0.0, 0.0, 0.0):
            text += f" p.xyz += {em.vec(self.offset)};"
        return text


class FoldTranslate(FoldScaleTranslate):
    """``p -> p + t``."""

    def __init__(self, offset=(0.0, 0.0, 0.0)):
        super().__init__(1.0, offset)


class FoldScaleOrigin(Fold):
    """``p -> s p + c`` where ``c`` is the world point being evaluated (the ``+ c`` of the
    Mandelbox and Mandelbulb iterations).  The running derivative becomes ``|s| w + 1``."""

    def __init__(self, scale=2.0):
        self.scale: Scalar = scalar(scale)

    def fold(self, p, env):
        s = env.num(self.scale)
        out = p.copy()
        out[:3] = p[:3] * s + env.origin
        out[3] = p[3] * abs(s) + 1.0
        return out

    def unfold(self, q, before, env):
        return (q - env.origin) / env.num(self.scale)

    def glsl(self, em):
        s = em.num(self.scale)
        return f"p = vec4(p.xyz * {s} + origin, p.w * abs({s}) + 1.0);"


# --------------------------------------------------------------------------- rotations

class _AxisRotation(Fold):
    """Rotation by ``angle`` radians about one coordinate axis (right-handed)."""

    PLANE = (1, 2)  # the two coordinates that turn, in the order (a, b): a -> b at +90 deg
    SWIZZLE = "yz"

    def __init__(self, angle=0.0):
        self.angle: Scalar = scalar(angle)

    def _turn(self, v: np.ndarray, angle: float) -> np.ndarray:
        i, j = self.PLANE
        c, s = math.cos(angle), math.sin(angle)
        out = v.copy()
        out[i] = c * v[i] - s * v[j]
        out[j] = s * v[i] + c * v[j]
        return out

    def fold(self, p, env):
        return self._turn(p, env.num(self.angle))

    def unfold(self, q, before, env):
        return self._turn(q, -env.num(self.angle))

    def glsl(self, em):
        sw = self.SWIZZLE
        if isinstance(self.angle, str):
            a = em.num(self.angle)
            return f"{{ float c = cos({a}), s = sin({a}); p.{sw} = mat2(c, s, -s, c) * p.{sw}; }}"
        c, s = literal(math.cos(self.angle)), literal(math.sin(self.angle))
        return f"p.{sw} = mat2({c}, {s}, -{s}, {c}) * p.{sw};"


class FoldRotateX(_AxisRotation):
    """Rotate about the x axis (y towards z)."""

    PLANE, SWIZZLE = (1, 2), "yz"


class FoldRotateY(_AxisRotation):
    """Rotate about the y axis (z towards x)."""

    PLANE, SWIZZLE = (2, 0), "zx"


class FoldRotateZ(_AxisRotation):
    """Rotate about the z axis (x towards y)."""

    PLANE, SWIZZLE = (0, 1), "xy"


# --------------------------------------------------------------------------- repetition

class _Repeat(Fold):
    """Infinite repetition with the given period: each chosen coordinate is wrapped into
    ``[-period/2, period/2)``, so a primitive at the origin is copied to every cell."""

    AXES: tuple[int, ...] = ()
    SWIZZLE = ""

    def __init__(self, period=2.0):
        self.period: Scalar = scalar(period)

    def fold(self, p, env):
        m = env.num(self.period)
        out = p.copy()
        axes = list(self.AXES)
        out[axes] = np.mod(p[axes] + 0.5 * m, m) - 0.5 * m
        return out

    def unfold(self, q, before, env):
        shift = before[:3] - self.fold(before, env)[:3]
        return q + shift

    def glsl(self, em):
        m = em.num(self.period)
        sw = self.SWIZZLE
        return f"p.{sw} = mod(p.{sw} + 0.5 * {m}, {m}) - 0.5 * {m};"


class FoldRepeatX(_Repeat):
    AXES, SWIZZLE = (0,), "x"


class FoldRepeatY(_Repeat):
    AXES, SWIZZLE = (1,), "y"


class FoldRepeatZ(_Repeat):
    AXES, SWIZZLE = (2,), "z"


class FoldRepeatXYZ(_Repeat):
    AXES, SWIZZLE = (0, 1, 2), "xyz"
