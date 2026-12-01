#!/usr/bin/env python3
"""Time the rendering of one scene: python3 tools/bench_frame.py [SCENE] [options]

Draws the start view of an example a number of times (after a warm-up frame) in a hidden
window and prints the time per frame, as wall-clock time and as CPU time of this process. With a
software renderer such as Mesa's llvmpipe the CPU time is the steadier number on a busy machine
(run with LP_NUM_THREADS=1 to keep all the work in this process).

    --scale S    render at S times the window size and stretch the result to the window, like the
                 adaptive resolution does while you fly
    --tone-mapping, --contact-shadows, --shadows, --samples   switch rendering options on

Needs a display (or xvfb-run), like the demo.
"""

from __future__ import annotations

import argparse
import os
import sys
import time

os.environ.setdefault("PYGAME_HIDE_SUPPORT_PROMPT", "1")
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import pygame  # noqa: E402
from OpenGL import GL  # noqa: E402

from pyspace.examples import EXAMPLES, live_values  # noqa: E402
from pyspace.flight import look_at  # noqa: E402
from pyspace.options import TONE_MAPPINGS, RenderOptions  # noqa: E402
from pyspace.overlay import Compositor, RenderTarget  # noqa: E402
from pyspace.renderer import Renderer  # noqa: E402


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("scene", nargs="?", default="tree_planet", choices=sorted(EXAMPLES))
    parser.add_argument("--size", default="320x240")
    parser.add_argument("--frames", type=int, default=5)
    parser.add_argument("--scale", type=float, default=1.0)
    parser.add_argument("--samples", type=int, default=1)
    parser.add_argument("--shadows", type=float, default=None)
    parser.add_argument("--tone-mapping", choices=TONE_MAPPINGS, default=None)
    parser.add_argument("--contact-shadows", type=float, default=None)
    args = parser.parse_args(argv)
    width, height = (int(v) for v in args.size.lower().split("x"))
    if not 0.05 <= args.scale <= 1.0:
        parser.error("--scale must be between 0.05 and 1")

    pygame.display.init()
    pygame.display.set_mode((width, height), pygame.OPENGL | pygame.DOUBLEBUF)
    example = EXAMPLES[args.scene]
    options = RenderOptions(samples=args.samples).with_(**example.options)
    if args.shadows is not None:
        options = options.with_(shadows=args.shadows)
    if args.tone_mapping is not None:
        options = options.with_(tone_mapping=args.tone_mapping)
    if args.contact_shadows is not None:
        options = options.with_(contact_shadows=args.contact_shadows)
    renderer = Renderer(example.build(), options)
    renderer.build()
    pose = look_at(example.position, example.target)
    live = live_values(args.scene)
    target, compositor = RenderTarget(), Compositor()
    small = (max(16, round(width * args.scale)), max(16, round(height * args.scale)))

    def frame() -> None:
        if args.scale >= 1.0:
            renderer.draw((width, height), pose, live)
        else:
            target.bind(small)
            renderer.draw(small, pose, live)
            target.unbind()
            GL.glViewport(0, 0, width, height)
            compositor.draw(target.texture)
        GL.glFinish()

    frame()  # warm-up: lets the driver finish compiling
    wall, cpu = time.perf_counter(), time.process_time()
    for _ in range(args.frames):
        frame()
    wall = (time.perf_counter() - wall) / args.frames * 1000.0
    cpu = (time.process_time() - cpu) / args.frames * 1000.0
    print(f"{args.scene} {width}x{height} scale {args.scale:g}: {wall:.1f} ms wall, {cpu:.1f} ms CPU per frame "
          f"({args.frames} frames)")
    pygame.quit()
    return 0


if __name__ == "__main__":
    sys.exit(main())
