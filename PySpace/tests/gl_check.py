"""Compile the shader of every demo fractal and draw one frame: python3 tests/gl_check.py

Needs an OpenGL 2.1 context (a display, or xvfb-run with Mesa). Prints one line per
fractal and exits non-zero if a shader does not compile or link.
"""

import os
import sys

os.environ.setdefault("PYGAME_HIDE_SUPPORT_PROMPT", "1")
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import numpy as np  # noqa: E402
import pygame  # noqa: E402
from OpenGL.GL import (GL_FLOAT, GL_FALSE, GL_LINK_STATUS, GL_RGB, GL_TRIANGLE_STRIP,  # noqa: E402
                       GL_UNSIGNED_BYTE, glDrawArrays, glEnableVertexAttribArray, glFinish,
                       glGetProgramiv, glGetUniformLocation, glReadPixels, glUniform1f,
                       glUniform2fv, glUniformMatrix4fv, glUseProgram, glVertexAttribPointer)

import ray_marcher_demo as demo  # noqa: E402
from pyspace.camera import Camera  # noqa: E402
from pyspace.shader import Shader  # noqa: E402

FRACTALS = ["infinite_spheres", "butterweed_hills", "mandelbox", "mausoleum", "menger",
            "tree_planet", "sierpinski_tetrahedron", "snow_stadium", "test_fractal"]
SIZE = (64, 48)

if __name__ == "__main__":
    pygame.init()
    pygame.display.set_mode(SIZE, pygame.OPENGL | pygame.DOUBLEBUF)
    quad = np.array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], dtype=np.float32)
    failures = 0
    for name in FRACTALS:
        shader = Shader(getattr(demo, name)())
        try:
            program = shader.compile(Camera())
        except ValueError as error:
            print(f"{name}: FAILED {error}")
            failures += 1
            continue
        linked = glGetProgramiv(program, GL_LINK_STATUS)
        if not linked:
            print(f"{name}: FAILED to link")
            failures += 1
            continue
        glUseProgram(program)
        glUniform2fv(glGetUniformLocation(program, "iResolution"), 1, SIZE)
        glUniform1f(glGetUniformLocation(program, "iIPD"), 0.04)
        for i, value in enumerate(demo.keyvars[:3]):
            shader.set(str(i), value)
        shader.set("v", np.array(demo.keyvars[3:6]))
        mat = np.identity(4, np.float32)
        mat[3, :3] = demo.start_pos
        shader.set("pos", mat[3, :3])
        glUniformMatrix4fv(glGetUniformLocation(program, "iMat"), 1, False, mat)
        glUniformMatrix4fv(glGetUniformLocation(program, "iPrevMat"), 1, False, mat)
        glVertexAttribPointer(0, 3, GL_FLOAT, GL_FALSE, 0, quad)
        glEnableVertexAttribArray(0)
        glDrawArrays(GL_TRIANGLE_STRIP, 0, 4)
        glFinish()
        pixels = np.frombuffer(glReadPixels(0, 0, SIZE[0], SIZE[1], GL_RGB, GL_UNSIGNED_BYTE), dtype=np.uint8)
        colours = len(np.unique(pixels.reshape(-1, 3), axis=0))
        print(f"{name}: compiled, linked, {colours} distinct colours in a {SIZE[0]}x{SIZE[1]} frame")
        if colours < 2:
            failures += 1
    pygame.quit()
    sys.exit(1 if failures else 0)
