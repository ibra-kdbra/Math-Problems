"""The maths and colouring of the explorer under one name: `import mandelbrot`.

This module only gathers what `render.py` and `palette.py` define (the view, the escape-time
functions, the renderer and the palettes), so programs can use the explorer's computations
without knowing how it is split into files.
"""

from palette import (
                     CYCLE,
                     PALETTE_NAMES,
                     PRESET_NAMES,
                     colorize,
                     colorize_smooth,
                     load_palette,
                     named_palette,
                     paint,
                     palette_indices,
                     preset_palette,
                     random_palette,
                     save_palette,
)
from render import (
                     BAILOUT,
                     ESCAPE_RADIUS_SQUARED,
                     INSIDE,
                     ZOOM_FACTOR,
                     Job,
                     Renderer,
                     View,
                     escape_time,
                     escape_times,
                     known_inside,
                     row_bands,
                     smooth_escape_times,
)

# the view class: centre, radius, image size and iteration limit, with zooming and panning
Mandelbrot = View

__all__ = [
    "BAILOUT", "CYCLE", "ESCAPE_RADIUS_SQUARED", "INSIDE", "PALETTE_NAMES", "PRESET_NAMES", "ZOOM_FACTOR",
    "Job", "Mandelbrot", "Renderer", "View", "colorize", "colorize_smooth", "escape_time", "escape_times",
    "known_inside", "load_palette", "named_palette", "paint", "palette_indices", "preset_palette",
    "random_palette", "row_bands", "save_palette", "smooth_escape_times",
]
