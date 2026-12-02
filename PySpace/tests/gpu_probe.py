"""Compare the GPU's distance estimate and colour with the Python evaluator.

    python3 tests/gpu_probe.py

For every example, a probe shader (pyspace.compiler.probe_shader) writes
``(scene_distance(x), scene_colour(x))`` for a grid of points into a 32-bit float framebuffer;
the same points are evaluated with ``Object.distance`` and ``Object.colour`` in double
precision.  Single-precision rounding makes a few points near fold boundaries take another
branch, and the orbit-trap colour of a chaotic iteration (the Mandelbox near its surface)
amplifies rounding, so the check is on the share of points that agree: 97% for distances
(within 0.1%), 90% for colours (within 0.05).  Exits 2 when float framebuffers are not
available, 1 when an example disagrees.
"""

import os
import sys

os.environ.setdefault("PYGAME_HIDE_SUPPORT_PROMPT", "1")
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import numpy as np  # noqa: E402
import pygame  # noqa: E402
from OpenGL import GL  # noqa: E402

from pyspace.compiler import probe_shader, vertex_shader  # noqa: E402
from pyspace.examples import EXAMPLES, live_values  # noqa: E402
from pyspace.glsl import uniform_name  # noqa: E402
from pyspace.renderer import draw_quad, link_program, quad_buffer  # noqa: E402

WIDTH, HEIGHT = 48, 32  # 7 fx + 3 fy stays 1/192 away from an integer, so fract() is stable
DISTANCE_SHARE, COLOUR_SHARE = 0.97, 0.90


def probe_points(low: np.ndarray, high: np.ndarray) -> np.ndarray:
    """The points the probe shader evaluates, as an array (HEIGHT, WIDTH, 3)."""
    fx = (np.arange(WIDTH) + 0.5) / WIDTH
    fy = (np.arange(HEIGHT) + 0.5) / HEIGHT
    gx, gy = np.meshgrid(fx, fy)
    fz = np.mod(7.0 * gx + 3.0 * gy, 1.0)
    return low + (high - low) * np.stack([gx, gy, fz], axis=-1)


def float_framebuffer() -> int | None:
    try:
        texture = GL.glGenTextures(1)
        GL.glBindTexture(GL.GL_TEXTURE_2D, texture)
        GL.glTexParameteri(GL.GL_TEXTURE_2D, GL.GL_TEXTURE_MIN_FILTER, GL.GL_NEAREST)
        GL.glTexParameteri(GL.GL_TEXTURE_2D, GL.GL_TEXTURE_MAG_FILTER, GL.GL_NEAREST)
        GL.glTexImage2D(GL.GL_TEXTURE_2D, 0, GL.GL_RGBA32F, WIDTH, HEIGHT, 0, GL.GL_RGBA, GL.GL_FLOAT, None)
        framebuffer = GL.glGenFramebuffers(1)
        GL.glBindFramebuffer(GL.GL_FRAMEBUFFER, framebuffer)
        GL.glFramebufferTexture2D(GL.GL_FRAMEBUFFER, GL.GL_COLOR_ATTACHMENT0, GL.GL_TEXTURE_2D, texture, 0)
        if GL.glCheckFramebufferStatus(GL.GL_FRAMEBUFFER) != GL.GL_FRAMEBUFFER_COMPLETE:
            return None
        return framebuffer
    except Exception as error:  # no FBO or float texture support in this context
        print(f"float framebuffer unavailable: {error}")
        return None


def gpu_values(name: str, low: np.ndarray, high: np.ndarray, quad: int) -> np.ndarray:
    obj = EXAMPLES[name].build()
    source, live_names = probe_shader(obj)
    program = link_program(vertex_shader(), source)
    GL.glUseProgram(program)
    GL.glUniform3f(GL.glGetUniformLocation(program, "u_low"), *low)
    GL.glUniform3f(GL.glGetUniformLocation(program, "u_high"), *high)
    GL.glUniform2f(GL.glGetUniformLocation(program, "u_size"), WIDTH, HEIGHT)
    live = live_values(name)
    for n in live_names:
        GL.glUniform1f(GL.glGetUniformLocation(program, uniform_name(n)), live[n])
    GL.glViewport(0, 0, WIDTH, HEIGHT)
    draw_quad(quad)
    data = GL.glReadPixels(0, 0, WIDTH, HEIGHT, GL.GL_RGBA, GL.GL_FLOAT)
    GL.glUseProgram(0)
    GL.glDeleteProgram(program)
    return np.asarray(data, dtype=np.float32).ravel().reshape(HEIGHT, WIDTH, 4)


def main() -> int:
    pygame.display.init()
    pygame.display.set_mode((64, 48), pygame.OPENGL | pygame.DOUBLEBUF)
    if float_framebuffer() is None:
        return 2
    quad = quad_buffer()
    failures = 0
    for name, example in EXAMPLES.items():
        target, position = np.array(example.target), np.array(example.position)
        half = 0.5 * np.linalg.norm(position - target)
        low, high = target - half, target + half
        gpu = gpu_values(name, low, high, quad)
        obj, live = example.build(), live_values(name)
        points = probe_points(low, high).reshape(-1, 3)
        cpu_d = np.array([obj.distance(x, live) for x in points])
        cpu_c = np.clip([obj.colour(x, live) for x in points], 0.0, 1.0)
        gpu_d, gpu_c = gpu[..., 0].ravel(), np.clip(gpu[..., 1:].reshape(-1, 3), 0.0, 1.0)
        d_ok = np.abs(gpu_d - cpu_d) <= 1e-3 * (1.0 + np.abs(cpu_d))
        c_ok = np.max(np.abs(gpu_c - cpu_c), axis=1) <= 0.05
        good = np.mean(d_ok) >= DISTANCE_SHARE and np.mean(c_ok) >= COLOUR_SHARE
        print(f"{name}: GPU and Python {'agree' if good else 'DISAGREE'} on {len(points)} points: "
              f"distance {np.mean(d_ok):.1%} (median error {np.median(np.abs(gpu_d - cpu_d)):.1e}), "
              f"colour {np.mean(c_ok):.1%}")
        failures += not good
    pygame.quit()
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
