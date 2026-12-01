#!/usr/bin/env python3
"""Fly through the example fractals of PySpace.

    python3 ray_marcher_demo.py [SCENE] [--size WxH] [--samples N] [--shadows K] [--render FILE]

Mouse: look around.  W/A/S/D: fly (Space: 10x faster).  Insert/Delete, Home/End, Page Up/Down
and the keypad pairs 7/4, 8/5, 9/6 change the live parameters '0' to '5' (hold Left Shift for
10x slower, Right Shift for 10x faster).  R: start/stop recording.  P: play the recording back,
saving every frame to playback/.  C: screenshot.  Esc: quit.
"""

from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

os.environ.setdefault("PYGAME_HIDE_SUPPORT_PROMPT", "1")

import numpy as np  # noqa: E402
import pygame  # noqa: E402

from pyspace.examples import EXAMPLES, live_values  # noqa: E402
from pyspace.flight import (FlyCamera, load_recording, look_at, resample,  # noqa: E402
                            save_recording)
from pyspace.options import RenderOptions  # noqa: E402
from pyspace.renderer import Renderer, ShaderError, read_pixels, save_image  # noqa: E402

DEFAULT_SCENE = "tree_planet"
MOUSE_SENSITIVITY = 0.003      # radians per pixel of mouse movement
SPEED_PER_DISTANCE = 1.0       # flying speed per unit of distance to the surface (per second)
MIN_SPEED = 0.002              # so that you can always back out of a surface
CLOSEST_APPROACH = 1e-3        # a move that would bring the camera nearer than this is refused
BOOST = 10.0                   # Space multiplies the speed by this
PARAM_RATE = 0.5               # change of a live parameter per second of holding its key
PLAYBACK_FACTOR = 2            # frames rendered per recorded frame on playback

# (increase, decrease) key for each live parameter '0' .. '5'
PARAM_KEYS = [
    (pygame.K_INSERT, pygame.K_DELETE),
    (pygame.K_HOME, pygame.K_END),
    (pygame.K_PAGEUP, pygame.K_PAGEDOWN),
    (pygame.K_KP7, pygame.K_KP4),
    (pygame.K_KP8, pygame.K_KP5),
    (pygame.K_KP9, pygame.K_KP6),
]


def parse_args(argv: list[str] | None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Real-time ray marcher for 3D fractals.")
    parser.add_argument("scene", nargs="?", default=DEFAULT_SCENE, choices=sorted(EXAMPLES),
                        help=f"example to show (default {DEFAULT_SCENE})")
    parser.add_argument("--size", default="640x480", help="window size WxH (default 640x480)")
    parser.add_argument("--samples", type=int, default=1, help="anti-aliasing samples per axis")
    parser.add_argument("--shadows", type=float, default=None,
                        help="soft-shadow sharpness, 0 turns shadows off (default: per scene)")
    parser.add_argument("--render", metavar="FILE",
                        help="render one frame from the start view to FILE (.png/.jpg) and exit")
    args = parser.parse_args(argv)
    try:
        width, height = (int(v) for v in args.size.lower().split("x"))
    except ValueError:
        parser.error("--size must look like 640x480")
    args.size = (width, height)
    return args


class Demo:
    def __init__(self, args: argparse.Namespace):
        self.size = args.size
        example = EXAMPLES[args.scene]
        self.scene = example.build()
        options = RenderOptions(samples=args.samples).with_(**example.options)
        if args.shadows is not None:
            options = options.with_(shadows=args.shadows)
        self.renderer = Renderer(self.scene, options)
        self.camera = FlyCamera(look_at(example.position, example.target))
        self.live = live_values(args.scene)
        self.recording: list[tuple[np.ndarray, list[float]]] | None = None
        self.playback: list[tuple[np.ndarray, np.ndarray]] | None = None
        self.playback_index = 0
        self.screenshot_wanted = False

    # ------------------------------------------------------------------ input

    def handle_key(self, key: int) -> bool:
        """React to a key press; returns False to quit."""
        if key == pygame.K_ESCAPE:
            return False
        if key == pygame.K_r and self.playback is None:
            if self.recording is None:
                self.recording = []
                print("Recording... press R again to stop.", flush=True)
            else:
                poses = [pose for pose, _ in self.recording]
                save_recording(".", poses, [values for _, values in self.recording])
                print(f"Finished Recording. {len(poses)} frames saved to recording.npy and "
                      "rec_vars.npy.", flush=True)
                self.recording = None
        elif key == pygame.K_p and self.playback is None:
            loaded = load_recording(".")
            if loaded is None:
                print("No recording found: press R to record a flight first.", flush=True)
            else:
                self.recording = None
                self.playback = resample(*loaded, factor=PLAYBACK_FACTOR)
                self.playback_index = 0
                Path("playback").mkdir(exist_ok=True)
                print(f"Playing back {len(self.playback)} frames into playback/ ...", flush=True)
        elif key == pygame.K_c:
            self.screenshot_wanted = True
        return True

    def steer(self, dt: float, mouse: tuple[int, int]) -> None:
        """Mouse look, flying and live-parameter keys."""
        self.camera.turn(mouse[0] * MOUSE_SENSITIVITY, -mouse[1] * MOUSE_SENSITIVITY)
        keys = pygame.key.get_pressed()
        direction = np.array([keys[pygame.K_d] - keys[pygame.K_a], 0.0, keys[pygame.K_s] - keys[pygame.K_w]],
                             dtype=np.float64)
        # the distance to the fractal caps the speed, so you slow down near the surface ...
        distance = self.scene.distance(self.camera.position, self.live)
        speed = max(distance * SPEED_PER_DISTANCE, MIN_SPEED) * (BOOST if keys[pygame.K_SPACE] else 1.0)
        before = self.camera.position.copy()
        self.camera.fly(direction, speed, dt)
        # ... and a move that would touch it is undone (moving away is always allowed)
        after = self.scene.distance(self.camera.position, self.live)
        if after < min(distance, CLOSEST_APPROACH):
            self.camera.pose[3, :3] = before
            self.camera.velocity[:] = 0.0

        rate = PARAM_RATE * dt
        if keys[pygame.K_LSHIFT]:
            rate *= 0.1
        if keys[pygame.K_RSHIFT]:
            rate *= 10.0
        for i, (up, down) in enumerate(PARAM_KEYS):
            self.live[str(i)] += rate * (keys[up] - keys[down])

    # ------------------------------------------------------------------ main loop

    def render(self) -> None:
        self.renderer.draw(self.size, self.camera.pose, self.live)

    def run(self) -> int:
        clock = pygame.time.Clock()
        pygame.event.set_grab(True)
        pygame.mouse.set_visible(False)
        pygame.mouse.get_rel()
        running = True
        while running:
            dt = min(clock.tick(60) / 1000.0, 0.1)
            for event in pygame.event.get():
                if event.type == pygame.QUIT:
                    running = False
                elif event.type == pygame.KEYDOWN:
                    running = self.handle_key(event.key) and running
            if not running:
                break
            mouse = pygame.mouse.get_rel()
            if self.playback is not None:
                pose, values = self.playback[self.playback_index]
                self.camera.pose = pose.copy()
                self.live.update({str(i): float(v) for i, v in enumerate(values)})
            else:
                self.steer(dt, mouse)

            self.render()

            if self.screenshot_wanted:
                save_image(read_pixels(self.size), "screenshot.png")
                print("Saved screenshot.png", flush=True)
                self.screenshot_wanted = False
            if self.recording is not None:
                self.recording.append((self.camera.pose.copy(), [self.live[str(i)] for i in range(6)]))
            if self.playback is not None:
                save_image(read_pixels(self.size), f"playback/frame{self.playback_index:04d}.png")
                self.playback_index += 1
                if self.playback_index == len(self.playback):
                    print("Playback finished.", flush=True)
                    running = False
            pygame.display.flip()
        return 0


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    pygame.display.init()
    pygame.display.set_mode(args.size, pygame.OPENGL | pygame.DOUBLEBUF)
    pygame.display.set_caption(f"PySpace - {args.scene}")
    demo = Demo(args)
    try:
        demo.renderer.build()
    except ShaderError as error:
        print(error, file=sys.stderr)
        pygame.quit()
        return 1
    if args.render:
        demo.render()
        save_image(read_pixels(args.size), args.render)
        print(f"Saved {args.render}")
        pygame.quit()
        return 0
    status = demo.run()
    pygame.quit()
    return status


if __name__ == "__main__":
    sys.exit(main())
