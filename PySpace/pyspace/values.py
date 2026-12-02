"""Numbers in a scene description, which are either constants or live parameters.

Anywhere a fold, shape or orbit trap takes a number you may pass a string instead, such as
``'0'``.  The string names a *live parameter*: the compiled shader reads it from a uniform
that can be changed every frame, and the Python evaluator looks it up in a mapping of
current values.  A vector argument is a 3-tuple whose entries are each a number or a name,
or a single number or name that is used for all three components.
"""

from __future__ import annotations

import functools
import re
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field

import numpy as np

Scalar = float | str
Vector = tuple[Scalar, Scalar, Scalar]

_NAME = re.compile(r"^[A-Za-z0-9_]+$")


def scalar(value: float | int | str) -> Scalar:
    """Validate a scalar argument: a float, or the name of a live parameter."""
    if isinstance(value, str):
        if not _NAME.match(value):
            raise ValueError(f"live parameter names use letters, digits and '_': {value!r}")
        return value
    return float(value)


def vector(value: float | int | str | Sequence[float | int | str]) -> Vector:
    """Validate a vector argument, broadcasting a single scalar to all three components."""
    if isinstance(value, str) or np.ndim(value) == 0:
        component = scalar(value)  # type: ignore[arg-type]
        return (component, component, component)
    items = tuple(value)  # type: ignore[arg-type]
    if len(items) != 3:
        raise ValueError(f"expected 3 components, got {len(items)}: {value!r}")
    return (scalar(items[0]), scalar(items[1]), scalar(items[2]))


def names_in(*values: Scalar | Vector) -> set[str]:
    """The live-parameter names used by some scalar or vector arguments."""
    found: set[str] = set()
    for value in values:
        parts = value if isinstance(value, tuple) else (value,)
        found.update(part for part in parts if isinstance(part, str))
    return found


@dataclass
class Env:
    """What the Python evaluator needs besides the point: live values and the world origin.

    ``origin`` is the world-space point being evaluated; ``FoldScaleOrigin`` adds it back in
    after every scaling, as the Mandelbox iteration ``z -> s z + c`` does with ``c``.
    """

    live: Mapping[str, float] = field(default_factory=dict)
    origin: np.ndarray = field(default_factory=lambda: np.zeros(3))

    def num(self, value: Scalar) -> float:
        if isinstance(value, str):
            try:
                return float(self.live[value])
            except KeyError:
                raise KeyError(f"no value given for live parameter {value!r}") from None
        return value

    def vec(self, value: Vector) -> np.ndarray:
        return np.array([self.num(v) for v in value], dtype=np.float64)


# --------------------------------------------------------------------------- spelling

#: Keyword arguments accepted in American spelling; the names used inside the package are British.
AMERICAN_SPELLING = {"color": "colour", "center": "centre"}


def accept_american_spelling(init: Callable) -> Callable:
    """Wrap a constructor so that ``color=`` and ``center=`` mean ``colour=`` and ``centre=``."""

    @functools.wraps(init)
    def wrapper(self, *args, **kwargs):
        for american, british in AMERICAN_SPELLING.items():
            if american in kwargs:
                if british in kwargs:
                    raise TypeError(f"give either {british}= or {american}=, not both")
                kwargs[british] = kwargs.pop(american)
        init(self, *args, **kwargs)

    return wrapper
