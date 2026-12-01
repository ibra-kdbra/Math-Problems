"""The state of an exploring session, without any GUI: the current view, the history of views that
can be stepped back and forward, and the colouring settings."""

from __future__ import annotations

import math
import os
import random
from dataclasses import dataclass, field, replace

import numpy as np
from palette import PRESET_NAMES, named_palette
from render import View

DEFAULT_RADIUS = View().radius
MAX_ITERATIONS = 1_000_000
MIN_RADIUS = 1e-13  # about where double precision stops telling neighbouring pixels apart
MAX_RADIUS = 4.0
HISTORY_LIMIT = 200
PAN_FRACTION = 0.1  # an arrow key moves the view by this share of its shorter side


@dataclass
class Session:
    """The view being shown plus what is needed to colour and navigate it."""

    view: View = field(default_factory=View)
    smooth: bool = True
    palette_name: str = "random"
    seed: int | None = None
    back_stack: list[View] = field(default_factory=list)
    forward_stack: list[View] = field(default_factory=list)

    def __post_init__(self) -> None:
        self.rng = random.Random(self.seed)
        self.palette: np.ndarray = named_palette(self.palette_name, self.rng)
        self.start_view = self.view

    # --- views -----------------------------------------------------------------------------------

    def go(self, view: View) -> bool:
        """Make `view` the current one (remembering the old one) if it is acceptable. Radius and
        iterations are clamped to the supported range; returns False if nothing changed."""
        radius = min(MAX_RADIUS, max(MIN_RADIUS, view.radius)) if math.isfinite(view.radius) else self.view.radius
        view = replace(view, radius=radius, iterations=min(MAX_ITERATIONS, max(1, view.iterations)))
        if not view.valid() or view == self.view:
            return False
        self.back_stack.append(self.view)
        del self.back_stack[:-HISTORY_LIMIT]
        self.forward_stack.clear()
        self.view = view
        return True

    def back(self) -> bool:
        if not self.back_stack:
            return False
        self.forward_stack.append(self.view)
        self.view = self.back_stack.pop()
        return True

    def forward(self) -> bool:
        if not self.forward_stack:
            return False
        self.back_stack.append(self.view)
        self.view = self.forward_stack.pop()
        return True

    def resize(self, width: int, height: int) -> bool:
        """The window changed size: same centre and radius, no history entry."""
        if (width, height) == (self.view.width, self.view.height) or width < 1 or height < 1:
            return False
        self.view = self.view.sized(width, height)
        self.back_stack = [v.sized(width, height) for v in self.back_stack]
        self.forward_stack = [v.sized(width, height) for v in self.forward_stack]
        return True

    def zoom_in(self, px: float, py: float) -> bool:
        return self.go(self.view.zoomed_in(px, py))

    def zoom_out(self, px: float, py: float) -> bool:
        return self.go(self.view.zoomed_out(px, py))

    def recentre(self, px: float, py: float) -> bool:
        return self.go(self.view.centred_on(px, py))

    def zoom_at(self, px: float, py: float, factor: float) -> bool:
        return self.go(self.view.zoomed_at(px, py, factor))

    def drag(self, dx: float, dy: float) -> bool:
        return self.go(self.view.panned(dx, dy))

    def box(self, left: float, top: float, right: float, bottom: float) -> bool:
        return self.go(self.view.boxed(left, top, right, bottom))

    def pan_by_key(self, columns: int, rows: int) -> bool:
        """Move by a tenth of the shorter side per step; positive columns go right, positive rows up."""
        span = 2.0 * self.view.radius
        return self.go(replace(self.view, x=self.view.x + columns * PAN_FRACTION * span,
                               y=self.view.y + rows * PAN_FRACTION * span))

    def scale_iterations(self, factor: float) -> bool:
        iterations = max(1, round(self.view.iterations * factor))
        if iterations == self.view.iterations and factor > 1:
            iterations += 1
        return self.go(replace(self.view, iterations=iterations))

    def reset(self) -> bool:
        return self.go(self.start_view)

    # --- colours ---------------------------------------------------------------------------------

    def new_random_palette(self) -> None:
        self.palette_name = "random"
        self.palette = named_palette("random", self.rng)

    def use_palette(self, name: str) -> None:
        """Switch to 'random', a preset or a palette file; ValueError if there is no such palette."""
        self.palette = named_palette(name, self.rng)
        self.palette_name = name

    def next_palette(self) -> str:
        names = ("random", *PRESET_NAMES)
        current = names.index(self.palette_name) if self.palette_name in names else -1
        self.use_palette(names[(current + 1) % len(names)])
        return self.palette_name

    # --- text ------------------------------------------------------------------------------------

    def magnification(self) -> float:
        return DEFAULT_RADIUS / self.view.radius

    def options_text(self) -> str:
        """The view as command-line options, to come back to it later."""
        v = self.view
        return f"-x {v.x!r} -y {v.y!r} -r {v.radius!r} -i {v.iterations}"

    def title(self) -> str:
        v = self.view
        return f"Mandelbrot set explorer: {v.x:.15g} {v.y:+.15g}i, radius {v.radius:.3g}"

    def status(self) -> str:
        v = self.view
        digits = max(4, min(17, math.ceil(-math.log10(v.radius)) + 5))
        return (f"c = {v.x:.{digits}f} {'-' if v.y < 0 else '+'} {abs(v.y):.{digits}f}i   radius {v.radius:.3g}   "
                f"x{self.magnification():.4g}   {v.iterations} it   "
                f"{'smooth' if self.smooth else 'bands'}, {os.path.basename(self.palette_name)}")

    def pointer_text(self, px: float, py: float) -> str:
        x, y = self.view.point(px, py)
        return f"{x:.12g} {'-' if y < 0 else '+'} {abs(y):.12g}i"
