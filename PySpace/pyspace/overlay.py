"""Drawing on top of the ray marched picture: text panels, and the scaled render target.

Everything here needs a current OpenGL context except ``text_image``, which only needs
``pygame.font``.  Text is drawn with a font found on the system at run time (monospaced when
there is one); pygame's own default font is the fallback.
"""

from __future__ import annotations

from pathlib import Path

import numpy as np
from OpenGL import GL

from .renderer import draw_quad, link_program, quad_buffer

SHADER_DIR = Path(__file__).resolve().parent / "shaders"
FONT_NAMES = "dejavusansmono,liberationmono,notosansmono,menlo,consolas,couriernew,monospace"


def text_image(lines: list[str], size: int = 16, colour=(255, 255, 255), background=(0, 0, 0, 170),
               padding: int = 8) -> np.ndarray:
    """Render ``lines`` of text on a translucent panel: an RGBA ``uint8`` array (height, width, 4),
    top row first."""
    import pygame

    if not pygame.font.get_init():
        pygame.font.init()
    font = pygame.font.SysFont(FONT_NAMES, size)
    rendered = [font.render(line if line else " ", True, colour) for line in lines]
    width = max((surface.get_width() for surface in rendered), default=1) + 2 * padding
    line_height = font.get_linesize()
    height = line_height * len(rendered) + 2 * padding
    panel = pygame.Surface((width, height), pygame.SRCALPHA, 32)
    panel.fill(background)
    for i, surface in enumerate(rendered):
        panel.blit(surface, (padding, padding + i * line_height))
    rgba = pygame.image.tostring(panel, "RGBA")
    return np.frombuffer(rgba, dtype=np.uint8).reshape(height, width, 4).copy()


class Compositor:
    """Draws textures as rectangles of the window (the program, the quad)."""

    def __init__(self) -> None:
        vertex = (SHADER_DIR / "overlay.vert").read_text(encoding="utf-8")
        fragment = (SHADER_DIR / "overlay.frag").read_text(encoding="utf-8")
        self.program = link_program(vertex, fragment)
        self._rect = GL.glGetUniformLocation(self.program, "u_rect")
        self._texture = GL.glGetUniformLocation(self.program, "u_texture")
        self._quad = quad_buffer()

    def draw(self, texture: int, rect=(-1.0, -1.0, 1.0, 1.0), blend: bool = False) -> None:
        """Draw ``texture`` into ``rect`` = (left, bottom, right, top) in normalised device
        coordinates, with alpha blending when ``blend`` is set."""
        GL.glUseProgram(self.program)
        GL.glUniform4f(self._rect, *rect)
        GL.glUniform1i(self._texture, 0)
        GL.glActiveTexture(GL.GL_TEXTURE0)
        GL.glBindTexture(GL.GL_TEXTURE_2D, texture)
        if blend:
            GL.glEnable(GL.GL_BLEND)
            GL.glBlendFunc(GL.GL_SRC_ALPHA, GL.GL_ONE_MINUS_SRC_ALPHA)
        draw_quad(self._quad)
        if blend:
            GL.glDisable(GL.GL_BLEND)
        GL.glBindTexture(GL.GL_TEXTURE_2D, 0)
        GL.glUseProgram(0)


def make_texture(width: int, height: int, data: bytes | None = None, linear: bool = True) -> int:
    texture = GL.glGenTextures(1)
    GL.glBindTexture(GL.GL_TEXTURE_2D, texture)
    mode = GL.GL_LINEAR if linear else GL.GL_NEAREST
    for parameter in (GL.GL_TEXTURE_MIN_FILTER, GL.GL_TEXTURE_MAG_FILTER):
        GL.glTexParameteri(GL.GL_TEXTURE_2D, parameter, mode)
    for parameter in (GL.GL_TEXTURE_WRAP_S, GL.GL_TEXTURE_WRAP_T):
        GL.glTexParameteri(GL.GL_TEXTURE_2D, parameter, GL.GL_CLAMP_TO_EDGE)
    GL.glPixelStorei(GL.GL_UNPACK_ALIGNMENT, 1)
    GL.glTexImage2D(GL.GL_TEXTURE_2D, 0, GL.GL_RGBA8, width, height, 0, GL.GL_RGBA, GL.GL_UNSIGNED_BYTE, data)
    GL.glBindTexture(GL.GL_TEXTURE_2D, 0)
    return texture


class TextPanel:
    """A block of text in a corner of the window. The texture is rebuilt only when the text changes."""

    def __init__(self, compositor: Compositor, corner: str = "top-left", size: int = 16):
        if corner not in ("top-left", "bottom-left", "top-right", "centre"):
            raise ValueError(f"unknown corner {corner!r}")
        self.compositor = compositor
        self.corner = corner
        self.size = size
        self._texture: int | None = None
        self._lines: list[str] | None = None
        self._pixels = (0, 0)

    def set_lines(self, lines: list[str]) -> None:
        if lines == self._lines:
            return
        self._lines = list(lines)
        image = text_image(lines, self.size)
        height, width, _ = image.shape
        if self._texture is not None:
            GL.glDeleteTextures([self._texture])
        # OpenGL's first row is the bottom one
        self._texture = make_texture(width, height, np.ascontiguousarray(image[::-1]).tobytes())
        self._pixels = (width, height)

    def draw(self, window: tuple[int, int], margin: int = 10) -> None:
        if self._texture is None:
            return
        width, height = self._pixels
        w, h = 2.0 * width / window[0], 2.0 * height / window[1]
        mx, my = 2.0 * margin / window[0], 2.0 * margin / window[1]
        if self.corner == "top-left":
            rect = (-1.0 + mx, 1.0 - my - h, -1.0 + mx + w, 1.0 - my)
        elif self.corner == "bottom-left":
            rect = (-1.0 + mx, -1.0 + my, -1.0 + mx + w, -1.0 + my + h)
        elif self.corner == "top-right":
            rect = (1.0 - mx - w, 1.0 - my - h, 1.0 - mx, 1.0 - my)
        else:
            rect = (-w / 2, -h / 2, w / 2, h / 2)
        self.compositor.draw(self._texture, rect, blend=True)


class RenderTarget:
    """A texture the scene is rendered into, at a fraction of the window size."""

    def __init__(self) -> None:
        self.size = (0, 0)
        self.texture: int | None = None
        self.framebuffer: int | None = None

    def bind(self, size: tuple[int, int]) -> None:
        """Make the target the destination of drawing, resized to ``size`` if needed."""
        if size != self.size or self.texture is None:
            if self.texture is None:
                self.texture = make_texture(size[0], size[1])
                self.framebuffer = GL.glGenFramebuffers(1)
            else:
                GL.glBindTexture(GL.GL_TEXTURE_2D, self.texture)
                GL.glTexImage2D(GL.GL_TEXTURE_2D, 0, GL.GL_RGBA8, size[0], size[1], 0, GL.GL_RGBA,
                                GL.GL_UNSIGNED_BYTE, None)
                GL.glBindTexture(GL.GL_TEXTURE_2D, 0)
            GL.glBindFramebuffer(GL.GL_FRAMEBUFFER, self.framebuffer)
            GL.glFramebufferTexture2D(GL.GL_FRAMEBUFFER, GL.GL_COLOR_ATTACHMENT0, GL.GL_TEXTURE_2D, self.texture, 0)
            self.size = size
        GL.glBindFramebuffer(GL.GL_FRAMEBUFFER, self.framebuffer)

    @staticmethod
    def unbind() -> None:
        GL.glBindFramebuffer(GL.GL_FRAMEBUFFER, 0)
