"""``Object``: an ordered list of folds, orbit traps, shapes and nested objects.

The list is read like a program acting on one point ``p``:

* a fold replaces ``p`` by its image;
* an orbit trap updates the colour accumulator ``orbit``;
* a shape adds itself to the union: the distance estimate is the minimum over all shapes of
  ``sd(p.xyz) / p.w`` evaluated at the folded point the shape sees;
* a nested ``Object`` is evaluated on a copy of the current ``p`` (folds inside it do not
  affect the items after it) and joins the union.

The same object is evaluated here in NumPy (``distance``, ``nearest_point``, ``colour``) and
compiled to GLSL by ``pyspace.compiler``, so the two always agree.
"""

from __future__ import annotations

from collections.abc import Iterator, Mapping
from dataclasses import dataclass

import numpy as np

from .folds import Fold
from .orbits import OrbitTrap
from .shapes import Shape
from .values import Env


@dataclass
class _Visit:
    """A shape together with what it saw: its folded point, the folds leading to it (each
    with the point it was applied to) and the orbit value."""

    shape: Shape
    p: np.ndarray
    path: list[tuple[Fold, np.ndarray]]
    orbit: np.ndarray


class Object:
    """A scene or part of a scene.  ``Object(item, ...)`` or ``Object().add(item)...``"""

    def __init__(self, *items: Fold | OrbitTrap | Shape | Object):
        self.items: list[Fold | OrbitTrap | Shape | Object] = []
        for item in items:
            self.add(item)

    def add(self, item: Fold | OrbitTrap | Shape | Object) -> Object:
        """Append a fold, orbit trap, shape or nested object; returns ``self`` for chaining."""
        if not isinstance(item, (Fold, OrbitTrap, Shape, Object)):
            raise TypeError(f"cannot add {item!r} to an Object")
        if item is self:
            raise ValueError("an Object cannot contain itself")
        self.items.append(item)
        return self

    def shapes(self) -> Iterator[Shape]:
        for item in self.items:
            if isinstance(item, Shape):
                yield item
            elif isinstance(item, Object):
                yield from item.shapes()

    def live_names(self) -> set[str]:
        """Names of all live parameters used anywhere in the object."""
        found: set[str] = set()
        for item in self.items:
            found |= item.live_names()
        return found

    def __repr__(self) -> str:
        return f"Object({', '.join(map(repr, self.items))})"

    # ------------------------------------------------------------------ evaluation

    def _visit(self, p: np.ndarray, env: Env, path: list) -> Iterator[_Visit]:
        orbit = np.zeros(3)
        for item in self.items:
            if isinstance(item, Fold):
                path = [*path, (item, p)]
                p = item.fold(p, env)
            elif isinstance(item, OrbitTrap):
                orbit = item.update(orbit, p, env)
            elif isinstance(item, Shape):
                yield _Visit(item, p, path, orbit)
            else:
                yield from item._visit(p, env, path)

    def _closest_visit(self, point, live) -> tuple[_Visit, float, Env]:
        x = np.asarray(point, dtype=np.float64).reshape(-1)
        if x.size not in (3, 4):
            raise ValueError("a point has 3 coordinates (or 4 with the scale w)")
        p = np.append(x, 1.0) if x.size == 3 else x.copy()
        env = Env(live=live or {}, origin=p[:3].copy())
        best, best_d = None, np.inf
        for visit in self._visit(p, env, []):
            d = visit.shape.distance(visit.p, env)
            if best is None or d < best_d:
                best, best_d = visit, d
        if best is None:
            raise ValueError("the Object contains no shape")
        return best, float(best_d), env

    def distance(self, point, live: Mapping[str, float] | None = None) -> float:
        """Distance estimate at a world point (3-vector, or 4-vector with ``w``).

        ``live`` gives the values of the live parameters the object uses."""
        return self._closest_visit(point, live)[1]

    def nearest_point(self, point, live: Mapping[str, float] | None = None) -> np.ndarray:
        """A point of the surface near ``point``: the nearest point of the closest shape,
        found in that shape's folded space and carried back through the folds."""
        visit, _, env = self._closest_visit(point, live)
        q = visit.shape.nearest(visit.p, env)
        for fold, before in reversed(visit.path):
            q = fold.unfold(q, before, env)
        return q

    def colour(self, point, live: Mapping[str, float] | None = None) -> np.ndarray:
        """RGB colour of the shape closest to ``point`` (what the shader paints there)."""
        visit, _, env = self._closest_visit(point, live)
        return visit.shape.paint(visit.orbit, env)

    # ------------------------------------------------------------------ short names

    def DE(self, point, live: Mapping[str, float] | None = None) -> float:  # noqa: N802
        """Short name of ``distance``."""
        return self.distance(point, live)

    def NP(self, point, live: Mapping[str, float] | None = None) -> np.ndarray:  # noqa: N802
        """Short name of ``nearest_point``."""
        return self.nearest_point(point, live)
