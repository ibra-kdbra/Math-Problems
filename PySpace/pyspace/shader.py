"""``Shader``: a scene and a camera compiled to an OpenGL program, with settable live parameters.

::

    shader = Shader(scene, camera)       # camera: a Camera, RenderOptions or None
    program = shader.compile()           # needs a current OpenGL context
    shader.set("0", 1.5)                 # a live parameter (any number given as a string)
    shader.draw((640, 480), pose)        # one frame; pose: see pyspace.flight

``Shader.source`` gives the GLSL text without needing a context.
"""

from __future__ import annotations

import numpy as np

from .camera import Camera
from .options import RenderOptions
from .renderer import Renderer
from .scene import Object


class Shader:
    def __init__(self, scene: Object, camera: Camera | RenderOptions | None = None):
        if isinstance(camera, Camera):
            options = camera.to_options()
        else:
            options = camera or RenderOptions()
        self.renderer = Renderer(scene, options)
        self.values: dict[str, float] = {name: 0.0 for name in sorted(scene.live_names())}

    @property
    def options(self) -> RenderOptions:
        return self.renderer.options

    @property
    def live_names(self) -> list[str]:
        """The live parameters of the scene, sorted."""
        return list(self.values)

    def source(self) -> str:
        """The complete fragment shader (no OpenGL context needed)."""
        from .compiler import fragment_shader

        return fragment_shader(self.renderer.scene, self.renderer.options)[0]

    def compile(self) -> int:
        """Compile and link the program (again after changing ``options``); returns its id."""
        return self.renderer.build()

    def set(self, name: str, value: float) -> None:
        """Set the value of a live parameter; it is uploaded with the next ``draw``."""
        if name not in self.values:
            known = ", ".join(map(repr, self.values)) or "none"
            raise KeyError(f"the scene has no live parameter {name!r} (it has: {known})")
        self.values[name] = float(value)

    def draw(self, size: tuple[int, int], pose: np.ndarray, previous: np.ndarray | None = None) -> None:
        self.renderer.draw(size, pose, self.values, previous)
