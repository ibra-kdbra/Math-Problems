"""Compile the shader of every example and draw one small frame: python3 tests/gl_check.py

Needs an OpenGL 2.1 context (a display, or xvfb-run with Mesa).  Prints one line per example
and per render-option variant, and exits non-zero if a shader does not build or a frame is
blank.
"""

import os
import sys

os.environ.setdefault("PYGAME_HIDE_SUPPORT_PROMPT", "1")
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import numpy as np  # noqa: E402
import pygame  # noqa: E402

from pyspace.examples import EXAMPLES, live_values  # noqa: E402
from pyspace.flight import look_at  # noqa: E402
from pyspace.options import RenderOptions  # noqa: E402
from pyspace.renderer import Renderer, ShaderError, read_pixels  # noqa: E402

SIZE = (64, 48)

# every optional effect and projection, each turned on at least once
VARIANTS = {
    "orthographic": dict(projection="orthographic", ortho_height=12.0),
    "omni-directional stereo": dict(projection="ods"),
    "anti-aliasing, depth of field, motion blur": dict(samples=2, aperture=0.05, focus_distance=8.0,
                                                       motion_blur=0.5),
    "reflections, glow, fog, vignette, gamma": dict(reflections=2, glow=0.5, fog=0.05, vignette=0.5,
                                                    gamma=2.2),
    "shadows, no diffuse, no specular, no occlusion": dict(shadows=16.0, diffuse=False, specular=0.0,
                                                           occlusion=0.0),
    "tone mapping (aces), contact shadows": dict(tone_mapping="aces", contact_shadows=0.8, contact_radius=0.3,
                                                 exposure=1.5),
    "tone mapping (reinhard)": dict(tone_mapping="reinhard"),
}


def distinct_colours(pixels: np.ndarray) -> int:
    return len(np.unique(pixels.reshape(-1, 3), axis=0))


def draw(renderer: Renderer, name: str, label: str) -> bool:
    example = EXAMPLES[name]
    try:
        renderer.build()
    except ShaderError as error:
        print(f"{label}: FAILED {error}")
        return False
    pose = look_at(example.position, example.target)
    moved = pose.copy()
    moved[3, :3] += 0.2  # a different previous camera, for motion blur
    renderer.draw(SIZE, moved, live_values(name))
    renderer.draw(SIZE, pose, live_values(name))
    colours = distinct_colours(read_pixels(SIZE))
    print(f"{label}: compiled, linked, {colours} distinct colours in a {SIZE[0]}x{SIZE[1]} frame")
    return colours >= 2


if __name__ == "__main__":
    pygame.display.init()
    pygame.display.set_mode(SIZE, pygame.OPENGL | pygame.DOUBLEBUF)
    failures = 0
    for name, example in EXAMPLES.items():
        options = RenderOptions().with_(**example.options)
        failures += not draw(Renderer(example.build(), options), name, name)
    for label, changes in VARIANTS.items():
        renderer = Renderer(EXAMPLES["menger"].build(), RenderOptions(**changes))
        failures += not draw(renderer, "menger", f"variant {label}")
    pygame.quit()
    sys.exit(1 if failures else 0)
