"""Small helpers for writing GLSL 1.20 source from Python values."""

from __future__ import annotations

import math

from .values import Scalar, Vector

UNIFORM_PREFIX = "live_"


def uniform_name(live_name: str) -> str:
    """The GLSL uniform that holds a live parameter."""
    return UNIFORM_PREFIX + live_name


def literal(x: float) -> str:
    """A GLSL float literal.  Infinities become +-1e20, which is enough for any scene."""
    if math.isinf(x):
        x = math.copysign(1e20, x)
    if math.isnan(x):
        raise ValueError("NaN cannot be written to GLSL")
    text = f"{x:.9g}"
    if not any(ch in text for ch in ".e"):
        text += ".0"
    return f"({text})" if text.startswith("-") else text


class Emitter:
    """Turns scene arguments into GLSL expressions and remembers which uniforms they read."""

    def __init__(self) -> None:
        self.uniforms: set[str] = set()
        self._counter = 0

    def num(self, value: Scalar) -> str:
        if isinstance(value, str):
            self.uniforms.add(value)
            return uniform_name(value)
        return literal(value)

    def vec(self, value: Vector) -> str:
        return "vec3(" + ", ".join(self.num(v) for v in value) + ")"

    def fresh(self, stem: str) -> str:
        """A unique identifier, for generated functions."""
        self._counter += 1
        return f"{stem}{self._counter}"
