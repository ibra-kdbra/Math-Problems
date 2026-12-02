"""OpenGL side: build the shader program for a scene and draw it.

Needs a current OpenGL 2.1 (or newer, compatibility profile) context, for example a pygame
window opened with ``pygame.OPENGL``.
"""

from __future__ import annotations

from collections.abc import Mapping

import numpy as np
from OpenGL import GL

from .compiler import fragment_shader, vertex_shader
from .glsl import uniform_name
from .options import RenderOptions
from .scene import Object

QUAD = np.array([-1.0, -1.0, 1.0, -1.0, -1.0, 1.0, 1.0, 1.0], dtype=np.float32)


class ShaderError(RuntimeError):
    """A shader failed to compile or link; the message holds the driver's log."""


def _compile(kind: int, source: str, label: str) -> int:
    shader = GL.glCreateShader(kind)
    GL.glShaderSource(shader, source)
    GL.glCompileShader(shader)
    if not GL.glGetShaderiv(shader, GL.GL_COMPILE_STATUS):
        log = GL.glGetShaderInfoLog(shader)
        GL.glDeleteShader(shader)
        raise ShaderError(f"{label} shader did not compile:\n{_text(log)}")
    return shader


def _text(log) -> str:
    return log.decode(errors="replace") if isinstance(log, bytes) else str(log)


def link_program(vertex_source: str, fragment_source: str) -> int:
    """Compile and link a program whose vertex attribute 0 is ``a_corner``."""
    vertex = _compile(GL.GL_VERTEX_SHADER, vertex_source, "vertex")
    try:
        fragment = _compile(GL.GL_FRAGMENT_SHADER, fragment_source, "fragment")
    except ShaderError:
        GL.glDeleteShader(vertex)
        raise
    program = GL.glCreateProgram()
    GL.glAttachShader(program, vertex)
    GL.glAttachShader(program, fragment)
    GL.glBindAttribLocation(program, 0, "a_corner")
    GL.glLinkProgram(program)
    GL.glDeleteShader(vertex)
    GL.glDeleteShader(fragment)
    if not GL.glGetProgramiv(program, GL.GL_LINK_STATUS):
        log = GL.glGetProgramInfoLog(program)
        GL.glDeleteProgram(program)
        raise ShaderError(f"program did not link:\n{_text(log)}")
    return program


def draw_quad(buffer: int) -> None:
    """Draw the full-viewport quad stored in ``buffer`` (see ``quad_buffer``)."""
    GL.glBindBuffer(GL.GL_ARRAY_BUFFER, buffer)
    GL.glEnableVertexAttribArray(0)
    GL.glVertexAttribPointer(0, 2, GL.GL_FLOAT, GL.GL_FALSE, 0, None)
    GL.glDrawArrays(GL.GL_TRIANGLE_STRIP, 0, 4)
    GL.glDisableVertexAttribArray(0)
    GL.glBindBuffer(GL.GL_ARRAY_BUFFER, 0)


def quad_buffer() -> int:
    """A vertex buffer holding the corners of the viewport."""
    buffer = GL.glGenBuffers(1)
    GL.glBindBuffer(GL.GL_ARRAY_BUFFER, buffer)
    GL.glBufferData(GL.GL_ARRAY_BUFFER, QUAD.nbytes, QUAD, GL.GL_STATIC_DRAW)
    GL.glBindBuffer(GL.GL_ARRAY_BUFFER, 0)
    return buffer


class Renderer:
    """Compiles ``scene`` with ``options`` and draws it with a camera matrix.

    Camera matrices are 4x4 arrays whose rows are the camera's right, up and back axes and
    its position (with 0, 0, 0, 1 in the last column), see ``pyspace.flight``.
    """

    def __init__(self, scene: Object, options: RenderOptions | None = None):
        self.scene = scene
        self.options = options or RenderOptions()
        self.program: int | None = None
        self.live_names: list[str] = []
        self.source = ""
        self._locations: dict[str, int] = {}
        self._quad: int | None = None
        self._previous: np.ndarray | None = None

    def build(self) -> int:
        """Compile and link the program (again, after changing ``options``); returns its id."""
        self.source, self.live_names = fragment_shader(self.scene, self.options)
        program = link_program(vertex_shader(), self.source)
        if self.program is not None:
            GL.glDeleteProgram(self.program)
        self.program = program
        names = ["u_resolution", "u_camera", "u_prev_camera"]
        names += [uniform_name(n) for n in self.live_names]
        self._locations = {n: GL.glGetUniformLocation(program, n) for n in names}
        if self._quad is None:
            self._quad = quad_buffer()
        return program

    def draw(self, size: tuple[int, int], camera: np.ndarray,
             live: Mapping[str, float] | None = None, previous: np.ndarray | None = None) -> None:
        """Render one frame into the current framebuffer.

        ``previous`` is the camera of the previous frame (motion blur); by default the camera
        passed to the last call."""
        if self.program is None:
            self.build()
        camera = np.asarray(camera, dtype=np.float32)
        if previous is None:
            previous = self._previous if self._previous is not None else camera
        live = live or {}
        GL.glViewport(0, 0, size[0], size[1])
        GL.glUseProgram(self.program)
        GL.glUniform2f(self._locations["u_resolution"], float(size[0]), float(size[1]))
        # numpy is row-major and GL reads column-major: row i of the array is column i in GLSL
        GL.glUniformMatrix4fv(self._locations["u_camera"], 1, GL.GL_FALSE, camera)
        GL.glUniformMatrix4fv(self._locations["u_prev_camera"], 1, GL.GL_FALSE,
                              np.asarray(previous, dtype=np.float32))
        for name in self.live_names:
            if name not in live:
                raise KeyError(f"no value given for live parameter {name!r}")
            GL.glUniform1f(self._locations[uniform_name(name)], float(live[name]))
        draw_quad(self._quad)
        GL.glUseProgram(0)
        self._previous = camera.copy()


def read_pixels(size: tuple[int, int]) -> np.ndarray:
    """The current framebuffer as an RGB ``uint8`` array of shape (height, width, 3), top row
    first.  Call it after drawing and before swapping buffers."""
    GL.glPixelStorei(GL.GL_PACK_ALIGNMENT, 1)
    data = GL.glReadPixels(0, 0, size[0], size[1], GL.GL_RGB, GL.GL_UNSIGNED_BYTE)
    pixels = np.frombuffer(data, dtype=np.uint8).reshape(size[1], size[0], 3)
    return pixels[::-1].copy()  # OpenGL's first row is the bottom one


def save_image(pixels: np.ndarray, path: str) -> None:
    """Save an RGB array from ``read_pixels`` as PNG (or JPEG, by the file extension)."""
    import pygame

    height, width, _ = pixels.shape
    surface = pygame.image.frombuffer(np.ascontiguousarray(pixels).tobytes(), (width, height), "RGB")
    pygame.image.save(surface, path)
