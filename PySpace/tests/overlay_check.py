"""The overlay pieces on a real OpenGL context: python3 tests/overlay_check.py

Draws textures through the compositor and checks the pixels: an opaque rectangle, an alpha-blended
one, the scaled render target stretched over the window, a text panel in a corner and the text
image itself.
"""

import os
import sys

os.environ.setdefault("PYGAME_HIDE_SUPPORT_PROMPT", "1")
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import pygame  # noqa: E402
from OpenGL import GL  # noqa: E402

from pyspace.overlay import Compositor, RenderTarget, TextPanel, make_texture, text_image  # noqa: E402
from pyspace.renderer import read_pixels  # noqa: E402

SIZE = (64, 48)


def clear(r, g, b):
    GL.glBindFramebuffer(GL.GL_FRAMEBUFFER, 0)
    GL.glViewport(0, 0, *SIZE)
    GL.glClearColor(r, g, b, 1.0)
    GL.glClear(GL.GL_COLOR_BUFFER_BIT)


def pixel(x, y):
    """Colour of the window pixel (x, y), y counted from the top."""
    return read_pixels(SIZE)[y, x].astype(int)


def report(label, good):
    print(f"{label}{' ok' if good else ' FAILED'}")
    return 0 if good else 1


def main() -> int:
    pygame.display.init()
    pygame.display.set_mode(SIZE, pygame.OPENGL | pygame.DOUBLEBUF)
    compositor = Compositor()
    failures = 0

    # 1. an opaque red rectangle in the upper right quarter
    clear(0.0, 0.0, 1.0)
    red = make_texture(2, 2, bytes([255, 0, 0, 255] * 4))
    compositor.draw(red, (0.0, 0.0, 1.0, 1.0))
    failures += report("opaque rectangle", (pixel(48, 12) == [255, 0, 0]).all() and (pixel(16, 36) == [0, 0, 255]).all())

    # 2. half-transparent white over blue
    clear(0.0, 0.0, 1.0)
    glass = make_texture(2, 2, bytes([255, 255, 255, 128] * 4))
    compositor.draw(glass, (-1.0, -1.0, 1.0, 1.0), blend=True)
    got = pixel(32, 24)
    failures += report("alpha blending", abs(got[0] - 128) <= 3 and abs(got[2] - 255) <= 1)

    # 3. the render target is stretched over the whole window
    target = RenderTarget()
    target.bind((8, 6))
    GL.glViewport(0, 0, 8, 6)
    GL.glClearColor(0.0, 1.0, 0.0, 1.0)
    GL.glClear(GL.GL_COLOR_BUFFER_BIT)
    target.unbind()
    clear(0.0, 0.0, 0.0)
    compositor.draw(target.texture)
    pixels = read_pixels(SIZE)
    failures += report("scaled render target", (pixels == [0, 255, 0]).all())
    target.bind((16, 12))  # resizing keeps it usable
    GL.glViewport(0, 0, 16, 12)
    GL.glClearColor(1.0, 0.0, 0.0, 1.0)
    GL.glClear(GL.GL_COLOR_BUFFER_BIT)
    target.unbind()
    clear(0.0, 0.0, 0.0)
    compositor.draw(target.texture)
    failures += report("resized render target", (read_pixels(SIZE) == [255, 0, 0]).all())

    # 4. a text panel in the top-left corner darkens the background there and not elsewhere
    clear(1.0, 1.0, 1.0)
    panel = TextPanel(compositor, "top-left", 10)
    panel.set_lines(["I"])
    panel.draw(SIZE, margin=2)
    inside, outside = pixel(4, 4), pixel(60, 44)
    image = text_image(["PySpace"], 12)
    text_ok = image.ndim == 3 and image.shape[2] == 4 and image[..., :3].max() == 255 and image[0, 0, 3] == 170
    failures += report("text panel and text image", inside.sum() < 700 and (outside == 255).all() and text_ok)

    pygame.quit()
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
