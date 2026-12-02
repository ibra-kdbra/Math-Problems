#!/usr/bin/env python3
"""Fly through the example fractals of PySpace.

    python3 ray_marcher_demo.py [SCENE] [--size WxH] [--samples N] [--shadows K] [--render FILE]

Mouse: look around.  W/A/S/D: fly (Space: 10x faster).  Insert/Delete, Home/End, Page Up/Down
and the keypad pairs 7/4, 8/5, 9/6 change the live parameters '0' to '5' (hold Left Shift for
10x slower, Right Shift for 10x faster).  R: start/stop recording.  P: play the recording back,
saving every frame to playback/.  C: screenshot.  F1 or H: help.  F3: frame statistics.
N / B: next / previous scene.  T: tone mapping.  Esc: quit.
"""

from __future__ import annotations

import argparse
import os
import sys
import time
from pathlib import Path

os.environ.setdefault("PYGAME_HIDE_SUPPORT_PROMPT", "1")

import numpy as np  # noqa: E402
import pygame  # noqa: E402
from OpenGL import GL  # noqa: E402

from pyspace.examples import EXAMPLES, live_values  # noqa: E402
from pyspace.flight import (FlyCamera, load_recording, look_at, resample,  # noqa: E402
                            save_recording)
from pyspace.adaptive import ScaleController  # noqa: E402
from pyspace.options import TONE_MAPPINGS, RenderOptions  # noqa: E402
from pyspace.overlay import Compositor, RenderTarget, TextPanel  # noqa: E402
from pyspace.renderer import Renderer, ShaderError, read_pixels, save_image  # noqa: E402

DEFAULT_SCENE = "tree_planet"
MOUSE_SENSITIVITY = 0.003      # radians per pixel of mouse movement
SPEED_PER_DISTANCE = 1.0       # flying speed per unit of distance to the surface (per second)
MIN_SPEED = 0.002              # so that you can always back out of a surface
CLOSEST_APPROACH = 1e-3        # a move that would bring the camera nearer than this is refused
BOOST = 10.0                   # Space multiplies the speed by this
PARAM_RATE = 0.5               # change of a live parameter per second of holding its key
PLAYBACK_FACTOR = 2            # frames rendered per recorded frame on playback
HINT_SECONDS = 6.0             # how long "F1: help" stays on screen after the start

HELP_LINES = [
    "PySpace - controls",
    "",
    "Mouse            look around",
    "W S / A D        fly forward, back / left, right",
    "Space (hold)     fly 10x faster",
    "Ins Del, Home End, PgUp PgDn, keypad 7/4 8/5 9/6",
    "                 change live parameters 0 to 5",
    "Shift (hold)     parameters 10x slower (left) / faster (right)",
    "N / B            next / previous scene",
    "T                tone mapping: none, reinhard, aces",
    "R                start / stop recording the flight",
    "P                play the recording back into playback/",
    "C                save screenshot.png",
    "F3               frame statistics",
    "F1 or H          this help",
    "Esc              quit",
]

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
    parser.add_argument("--tone-mapping", choices=TONE_MAPPINGS, default=None,
                        help="curve that rolls highlights off (default: per scene, usually none)")
    parser.add_argument("--contact-shadows", type=float, default=None, metavar="K",
                        help="ambient occlusion strength from distance samples (0 = off, 0.5 to 1 typical)")
    parser.add_argument("--no-adaptive", action="store_true",
                        help="always render at full resolution (by default the resolution drops "
                             "while you fly if the frame rate falls below --target-fps)")
    parser.add_argument("--target-fps", type=float, default=30.0,
                        help="frame rate the adaptive resolution aims for (default 30)")
    parser.add_argument("--render", metavar="FILE",
                        help="render one frame from the start view to FILE (.png/.jpg) and exit")
    args = parser.parse_args(argv)
    try:
        width, height = (int(v) for v in args.size.lower().split("x"))
    except ValueError:
        parser.error("--size must look like 640x480")
    args.size = (width, height)
    if not 1.0 <= args.target_fps <= 240.0:
        parser.error("--target-fps must be between 1 and 240")
    return args


class Demo:
    def __init__(self, args: argparse.Namespace):
        self.size = args.size
        self.args = args
        self.scene_name = args.scene
        self.load_scene(args.scene)
        self.recording: list[tuple[np.ndarray, list[float]]] | None = None
        self.playback: list[tuple[np.ndarray, np.ndarray]] | None = None
        self.playback_index = 0
        self.screenshot_wanted = False
        # on-screen display, created once there is an OpenGL context (see ``setup_overlay``)
        self.compositor: Compositor | None = None
        self.target = RenderTarget()
        self.panels: dict[str, TextPanel] = {}
        self.scale = ScaleController(target_ms=1000.0 / args.target_fps)
        self.adaptive = not args.no_adaptive
        self.show_help = False
        self.show_stats = False
        self.frame_ms = 0.0
        self.started = time.perf_counter()

    def options_for(self, name: str) -> RenderOptions:
        example = EXAMPLES[name]
        options = RenderOptions(samples=self.args.samples).with_(**example.options)
        if self.args.shadows is not None:
            options = options.with_(shadows=self.args.shadows)
        if self.args.tone_mapping is not None:
            options = options.with_(tone_mapping=self.args.tone_mapping)
        if self.args.contact_shadows is not None:
            options = options.with_(contact_shadows=self.args.contact_shadows)
        return options

    def load_scene(self, name: str) -> None:
        """Select an example (the camera, the live parameters and the options follow it)."""
        example = EXAMPLES[name]
        self.scene_name = name
        self.scene = example.build()
        self.renderer = Renderer(self.scene, self.options_for(name))
        self.camera = FlyCamera(look_at(example.position, example.target))
        self.live = live_values(name)

    def switch_scene(self, step: int) -> None:
        names = list(EXAMPLES)
        previous = self.scene_name
        self.load_scene(names[(names.index(previous) + step) % len(names)])
        try:
            self.renderer.build()
        except ShaderError as error:
            print(error, file=sys.stderr)
            self.load_scene(previous)
            self.renderer.build()
            return
        self.scale.reset()
        pygame.display.set_caption(f"PySpace - {self.scene_name}")
        print(f"Scene: {self.scene_name}", flush=True)

    def cycle_tone_mapping(self) -> None:
        options = self.renderer.options
        mode = TONE_MAPPINGS[(TONE_MAPPINGS.index(options.tone_mapping) + 1) % len(TONE_MAPPINGS)]
        self.renderer.options = options.with_(tone_mapping=mode)
        try:
            self.renderer.build()
        except ShaderError as error:
            print(error, file=sys.stderr)
            self.renderer.options = options
            self.renderer.build()
            return
        print(f"Tone mapping: {mode}", flush=True)

    def setup_overlay(self) -> None:
        self.compositor = Compositor()
        self.panels = {
            "help": TextPanel(self.compositor, "centre", 16),
            "stats": TextPanel(self.compositor, "top-left", 14),
            "hint": TextPanel(self.compositor, "bottom-left", 14),
        }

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
        elif key in (pygame.K_F1, pygame.K_h):
            self.show_help = not self.show_help
        elif key == pygame.K_F3:
            self.show_stats = not self.show_stats
        elif key in (pygame.K_n, pygame.K_b) and self.playback is None and self.recording is None:
            self.switch_scene(1 if key == pygame.K_n else -1)
        elif key == pygame.K_t:
            self.cycle_tone_mapping()
        return True

    def steer(self, dt: float, mouse: tuple[int, int]) -> bool:
        """Mouse look, flying and live-parameter keys; returns whether the camera or a live
        parameter is being changed."""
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
        changing = False
        for i, (up, down) in enumerate(PARAM_KEYS):
            delta = keys[up] - keys[down]
            self.live[str(i)] += rate * delta
            changing = changing or delta != 0
        return bool(changing or mouse != (0, 0) or direction.any() or np.linalg.norm(self.camera.velocity) > 1e-4)

    # ------------------------------------------------------------------ main loop

    def render(self, scale: float = 1.0) -> None:
        """Draw the scene into the window, at ``scale`` times its size (stretched to fit)."""
        if scale >= 1.0:
            GL.glBindFramebuffer(GL.GL_FRAMEBUFFER, 0)
            self.renderer.draw(self.size, self.camera.pose, self.live)
            return
        small = (max(16, round(self.size[0] * scale)), max(16, round(self.size[1] * scale)))
        self.target.bind(small)
        self.renderer.draw(small, self.camera.pose, self.live)
        self.target.unbind()
        GL.glViewport(0, 0, *self.size)
        self.compositor.draw(self.target.texture)

    def draw_overlay(self, scale: float) -> None:
        if self.compositor is None:
            return
        GL.glViewport(0, 0, *self.size)
        if self.show_help:
            self.panels["help"].set_lines(HELP_LINES)
            self.panels["help"].draw(self.size)
        if self.show_stats:
            fps = 1000.0 / self.frame_ms if self.frame_ms > 0 else 0.0
            options = self.renderer.options
            self.panels["stats"].set_lines([
                f"{self.scene_name}   {self.size[0]}x{self.size[1]}   resolution {scale:.0%}",
                f"{self.frame_ms:.1f} ms   {fps:.0f} fps   samples {options.samples}   tone {options.tone_mapping}",
            ])
            self.panels["stats"].draw(self.size)
        if not self.show_help and time.perf_counter() - self.started < HINT_SECONDS:
            self.panels["hint"].set_lines(["F1: help"])
            self.panels["hint"].draw(self.size)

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
            moving = False
            if self.playback is not None:
                pose, values = self.playback[self.playback_index]
                self.camera.pose = pose.copy()
                self.live.update({str(i): float(v) for i, v in enumerate(values)})
            else:
                moving = self.steer(dt, mouse)

            # Frames that are saved are always drawn at full resolution.
            saving = self.screenshot_wanted or self.playback is not None
            scale = self.scale.scale if self.adaptive and not saving else 1.0
            started = time.perf_counter()
            self.render(scale)
            if self.adaptive:
                GL.glFinish()  # wait for the GPU, to time the frame
                elapsed = (time.perf_counter() - started) * 1000.0
                self.frame_ms = elapsed if self.frame_ms == 0.0 else self.frame_ms + 0.1 * (elapsed - self.frame_ms)
                if not saving:
                    self.scale.update(elapsed, moving)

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
            self.draw_overlay(scale)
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
        if not args.render:
            demo.setup_overlay()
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
