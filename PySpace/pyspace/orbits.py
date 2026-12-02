"""Orbit traps: colour from the path a point takes through the folds.

Each ``Object`` carries a 3-vector ``orbit`` (it starts at zero).  An ``OrbitInit*`` item
resets it; the other traps combine it, component by component, with the current folded point

    v = (p.xyz - origin) * scale        (or |v| for the ``Abs`` variants)

by ``min``, ``max`` or ``+``.  A trap placed inside a loop of folds therefore records the
smallest, largest or summed coordinates over the iterations.  A shape created with
``colour="orbit"`` is painted with the value of ``orbit`` when it is reached.
"""

from __future__ import annotations

import numpy as np

from .glsl import Emitter, literal
from .values import Env, Vector, names_in, vector

BIG = 1e20  # stands in for infinity on both the Python and the GLSL side


class OrbitTrap:
    """Base class: ``update`` returns the new orbit value, ``glsl`` writes the same update."""

    def update(self, orbit: np.ndarray, p: np.ndarray, env: Env) -> np.ndarray:
        raise NotImplementedError

    def glsl(self, em: Emitter) -> str:
        raise NotImplementedError

    def live_names(self) -> set[str]:
        return names_in(*(v for v in vars(self).values() if isinstance(v, tuple)))

    def __repr__(self) -> str:
        args = ", ".join(f"{k}={v!r}" for k, v in vars(self).items())
        return f"{type(self).__name__}({args})"


class _Init(OrbitTrap):
    VALUE = 0.0

    def update(self, orbit, p, env):
        return np.full(3, self.VALUE)

    def glsl(self, em):
        return f"orbit = vec3({literal(self.VALUE)});"


class OrbitInitZero(_Init):
    """``orbit = (0, 0, 0)``, the start for ``OrbitMax`` or ``OrbitSum``."""

    VALUE = 0.0


class OrbitInitInf(_Init):
    """``orbit = (+inf, +inf, +inf)``, the start for ``OrbitMin``."""

    VALUE = BIG


class OrbitInitNegInf(_Init):
    """``orbit = (-inf, -inf, -inf)``, the start for ``OrbitMax`` of signed values."""

    VALUE = -BIG


class _Combine(OrbitTrap):
    ABS = False
    PY = staticmethod(np.minimum)
    GLSL = "min({o}, {v})"

    def __init__(self, scale=(1.0, 1.0, 1.0), origin=(0.0, 0.0, 0.0)):
        self.scale: Vector = vector(scale)
        self.origin: Vector = vector(origin)

    def update(self, orbit, p, env):
        v = (p[:3] - env.vec(self.origin)) * env.vec(self.scale)
        return self.PY(orbit, np.abs(v) if self.ABS else v)

    def glsl(self, em):
        v = "p.xyz"
        if self.origin != (0.0, 0.0, 0.0):
            v = f"({v} - {em.vec(self.origin)})"
        if self.scale != (1.0, 1.0, 1.0):
            v = f"{v} * {em.vec(self.scale)}"
        if self.ABS:
            v = f"abs({v})"
        return "orbit = " + self.GLSL.format(o="orbit", v=v) + ";"


class OrbitMin(_Combine):
    """``orbit = min(orbit, v)``."""


class OrbitMinAbs(_Combine):
    """``orbit = min(orbit, |v|)``."""

    ABS = True


class OrbitMax(_Combine):
    """``orbit = max(orbit, v)``."""

    PY = staticmethod(np.maximum)
    GLSL = "max({o}, {v})"


class OrbitMaxAbs(OrbitMax):
    """``orbit = max(orbit, |v|)``."""

    ABS = True


class OrbitSum(_Combine):
    """``orbit = orbit + v``."""

    PY = staticmethod(np.add)
    GLSL = "{o} + {v}"


class OrbitSumAbs(OrbitSum):
    """``orbit = orbit + |v|``."""

    ABS = True
