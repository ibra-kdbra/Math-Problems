"""Mandelbrot set explorer: a Tkinter window onto the set that you zoom into with the mouse.

Run `python3 framework.py --help` for the options. Importing this module does not open a window,
so the tests can use its pieces.
"""

from __future__ import annotations

import argparse
import contextlib
import datetime as dt
import os
import random
import signal
import sys
import time
import tkinter as tk
from dataclasses import replace

from PIL import Image, ImageTk

from palette import colorize, random_palette
from render import Renderer, View

SCREEN_SHARE = 0.9  # default image side, as a share of the screen height


def mouse_buttons(windowing_system: str, tk_version: float) -> tuple[int, int]:
    """Tk event numbers of the (right, middle) mouse buttons. Tk 8 on macOS (the "aqua"
    windowing system) calls the right button 2 and the middle one 3; X11, Windows and Tk 9
    everywhere use 3 and 2."""
    if windowing_system == "aqua" and tk_version < 9:
        return 2, 3
    return 3, 2


def default_size(width: int | None, height: int | None, screen_height: int) -> tuple[int, int]:
    """Image size from the options: a missing side copies the other one, and with neither the
    image is a square of 90% of the screen height."""
    side = max(1, int(screen_height * SCREEN_SHARE))
    width = width or height or side
    height = height or width
    return width, height


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    defaults = View()
    parser = argparse.ArgumentParser(
        description="Explore the Mandelbrot set. Left click zooms in, right click zooms out, "
                    "Ctrl + left click recentres, Ctrl + right click or P changes the palette, "
                    "middle click or S saves the image.")
    parser.add_argument("-i", "--iterations", type=int, default=defaults.iterations,
                        help="iteration limit per pixel (default %(default)s); higher shows more "
                             "detail near the set but takes longer")
    parser.add_argument("-x", type=float, default=defaults.x,
                        help="real part of the centre of the view (default %(default)s)")
    parser.add_argument("-y", type=float, default=defaults.y,
                        help="imaginary part of the centre of the view (default %(default)s)")
    parser.add_argument("-r", "--radius", "-m", "--magnification", dest="radius", type=float,
                        default=defaults.radius,
                        help="half the shorter side of the view in the complex plane "
                             "(default %(default)s); smaller zooms in, e.g. 3E-4")
    parser.add_argument("-wi", "--width", type=int, help="image width in pixels")
    parser.add_argument("-he", "--height", type=int,
                        help="image height in pixels (default: a square of 90%% of the screen height)")
    parser.add_argument("-s", "--save", action="store_true", help="save every image that is drawn")
    parser.add_argument("-o", "--out", default="output", help="folder for saved images (default %(default)s)")
    parser.add_argument("-nm", "--noMulti", action="store_true", help="render in this process only")
    parser.add_argument("--seed", type=int, help="seed of the random palettes, for repeatable colours")
    args = parser.parse_args(argv)
    if args.iterations < 1:
        parser.error("--iterations must be at least 1")
    if not args.radius > 0:
        parser.error("--radius must be positive")
    for name in ("width", "height"):
        if getattr(args, name) is not None and getattr(args, name) < 1:
            parser.error(f"--{name} must be at least 1")
    return args


def save_path(folder: str, when: dt.datetime | None = None) -> str:
    """A new file folder/<date>_<time>.png (with _2, _3, ... if that name is taken)."""
    stem = os.path.join(folder, (when or dt.datetime.now()).strftime("%Y-%m-%d_%H-%M-%S"))
    path, number = stem + ".png", 1
    while os.path.exists(path):
        number += 1
        path = f"{stem}_{number}.png"
    return path


class Explorer:
    """The window: shows the current view and turns clicks and keys into new views."""

    def __init__(self, root: tk.Misc, view: View, *, parallel: bool = True, save_all: bool = False,
                 out_dir: str = "output", seed: int | None = None) -> None:
        self.root = root
        self.view = view
        self.save_all = save_all
        self.out_dir = out_dir
        self.rng = random.Random(seed)
        self.palette = random_palette(self.rng)
        self.renderer = Renderer(parallel=parallel)
        self.counts = None
        self.image: Image.Image | None = None
        self.photo: ImageTk.PhotoImage | None = None  # Tk shows the image only while it is referenced
        self.saved: list[str] = []

        self.label = tk.Label(root, borderwidth=0, highlightthickness=0, cursor="crosshair")
        self.label.pack()
        right, middle = mouse_buttons(root.tk.call("tk", "windowingsystem"), tk.TkVersion)
        self.label.bind("<Button-1>", lambda e: self.zoom_in(e.x, e.y))
        self.label.bind("<Control-Button-1>", lambda e: self.recentre(e.x, e.y))
        self.label.bind(f"<Button-{right}>", lambda e: self.zoom_out(e.x, e.y))
        self.label.bind(f"<Control-Button-{right}>", lambda e: self.new_palette())
        self.label.bind(f"<Button-{middle}>", lambda e: self.save())
        for key in ("p", "P"):
            root.bind(f"<Key-{key}>", lambda e: self.new_palette())
        for key in ("s", "S"):
            root.bind(f"<Key-{key}>", lambda e: self.save())
        self.redraw()

    # --- view changes -------------------------------------------------------------------------

    def zoom_in(self, px: float, py: float) -> None:
        self.show(self.view.zoomed_in(px, py))

    def zoom_out(self, px: float, py: float) -> None:
        self.show(self.view.zoomed_out(px, py))

    def recentre(self, px: float, py: float) -> None:
        self.show(self.view.centred_on(px, py))

    def show(self, view: View) -> None:
        self.view = view
        self.redraw()

    # --- drawing ------------------------------------------------------------------------------

    def redraw(self) -> None:
        """Compute the escape counts of the view and draw them."""
        started = time.perf_counter()
        self.counts = self.renderer.render(self.view)
        v = self.view
        print(f"{v.width}x{v.height} in {time.perf_counter() - started:.2f} s; view: "
              f"-x {v.x!r} -y {v.y!r} -r {v.radius!r} -i {v.iterations}", flush=True)
        self.paint()

    def new_palette(self) -> None:
        """Draw the same escape counts with a new random palette."""
        self.palette = random_palette(self.rng)
        self.paint()

    def paint(self) -> None:
        self.image = Image.fromarray(colorize(self.counts, self.palette), "RGB")
        self.photo = ImageTk.PhotoImage(self.image, master=self.root)
        self.label.configure(image=self.photo)
        v = self.view
        self.root.title(f"Mandelbrot set explorer: {v.x:.15g} {v.y:+.15g}i, radius {v.radius:.3g}")
        if self.save_all:
            self.save()

    def save(self) -> str | None:
        if self.image is None:
            return None
        os.makedirs(self.out_dir, exist_ok=True)
        path = save_path(self.out_dir)
        self.image.save(path)
        self.saved.append(path)
        print(f"saved {path}", flush=True)
        return path

    def close(self) -> None:
        self.renderer.close()
        with contextlib.suppress(tk.TclError):  # the window may already be gone
            self.root.destroy()


def main(argv: list[str] | None = None) -> None:
    args = parse_args(argv)
    root = tk.Tk()
    root.resizable(False, False)
    width, height = default_size(args.width, args.height, root.winfo_screenheight())
    view = replace(View(), x=args.x, y=args.y, radius=args.radius, width=width, height=height,
                   iterations=args.iterations)
    app = Explorer(root, view, parallel=not args.noMulti, save_all=args.save, out_dir=args.out,
                   seed=args.seed)
    root.protocol("WM_DELETE_WINDOW", app.close)
    # Python runs signal handlers only between bytecodes, so wake up regularly to let a
    # Ctrl+C or a SIGTERM (e.g. from `timeout`) close the window and the worker pool.
    signal.signal(signal.SIGTERM, lambda *_: app.close())
    signal.signal(signal.SIGINT, lambda *_: app.close())

    def heartbeat() -> None:
        root.after(200, heartbeat)

    heartbeat()
    root.mainloop()
    app.renderer.close()


if __name__ == "__main__":
    sys.exit(main())
