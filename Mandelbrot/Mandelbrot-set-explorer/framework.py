"""Mandelbrot set explorer: a Tkinter window onto the set that you zoom into with the mouse.

Run `python3 framework.py --help` for the options. Importing this module does not open a window
and does not need Tkinter (only `main()` and the `Explorer` window class do), so the tests can
use its pieces.
"""

from __future__ import annotations

import argparse
import datetime as dt
import os
import random
import signal
import sys
from dataclasses import replace

from palette import PALETTE_NAMES, named_palette, paint
from render import MAX_PIXELS, Renderer, View
from session import MAX_ITERATIONS, MAX_RADIUS, MIN_RADIUS

SCREEN_SHARE = 0.9  # default image side, as a share of the screen height
MAX_SIDE = 16_384


def __getattr__(name: str):
    # the window classes live in gui.py, which needs Tkinter; load it only when asked for
    if name in ("Explorer", "mouse_buttons"):
        import gui

        return getattr(gui, name)
    raise AttributeError(f"module {__name__!r} has no attribute {name!r}")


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
        prog="framework.py",
        description="Explore the Mandelbrot set. Left click zooms in, right click zooms out, drag "
                    "moves the view, the wheel zooms about the pointer, Shift + drag zooms to a "
                    "box, Ctrl + left click recentres, Ctrl + right click or P changes the "
                    "palette, middle click or S saves the image, F1 lists all keys.",
        epilog="examples:\n"
               "  framework.py -x -0.7436 -y 0.1318 -r 3E-4 -i 1000\n"
               "  framework.py --palette fire --seed 3\n"
               "  framework.py --render spiral.png -wi 1600 -he 1200 -x -0.7436 -y 0.1318 -r 3E-4 -i 1500\n"
               "A negative number in scientific notation needs '=': -x=-7.4e-1",
        formatter_class=argparse.RawDescriptionHelpFormatter)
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
    parser.add_argument("--workers", type=int, help="number of worker processes (default: one per CPU)")
    parser.add_argument("--seed", type=int, help="seed of the random palettes, for repeatable colours")
    parser.add_argument("--palette", default="random", metavar="NAME|FILE",
                        help=f"start palette: one of {', '.join(PALETTE_NAMES)}, or a palette file "
                             "saved with K (default %(default)s)")
    parser.add_argument("--smooth", action=argparse.BooleanOptionalAction, default=True,
                        help="continuous colouring without bands (default; --no-smooth shows the "
                             "bands of whole escape counts)")
    parser.add_argument("--render", metavar="FILE.png",
                        help="draw one image of this view without opening a window, save it and exit")
    args = parser.parse_args(argv)
    if not 1 <= args.iterations <= MAX_ITERATIONS:
        parser.error(f"--iterations must be from 1 to {MAX_ITERATIONS}")
    if not MIN_RADIUS <= args.radius <= MAX_RADIUS:
        parser.error(f"--radius must be from {MIN_RADIUS:g} to {MAX_RADIUS:g}")
    for name, value in (("-x", args.x), ("-y", args.y)):
        if not -MAX_RADIUS <= value <= MAX_RADIUS:
            parser.error(f"{name} must be a number from -{MAX_RADIUS:g} to {MAX_RADIUS:g}")
    for name in ("width", "height"):
        value = getattr(args, name)
        if value is not None and not 1 <= value <= MAX_SIDE:
            parser.error(f"--{name} must be from 1 to {MAX_SIDE}")
    if args.workers is not None and not 1 <= args.workers <= 256:
        parser.error("--workers must be from 1 to 256")
    if args.width and args.height and args.width * args.height > MAX_PIXELS:
        parser.error(f"the image may have at most {MAX_PIXELS} pixels")
    try:
        named_palette(args.palette, None)
    except (ValueError, OSError) as error:
        parser.error(f"--palette: {error}")
    return args


def save_path(folder: str, when: dt.datetime | None = None) -> str:
    """A new file folder/<date>_<time>.png (with _2, _3, ... if that name is taken)."""
    stem = os.path.join(folder, (when or dt.datetime.now()).strftime("%Y-%m-%d_%H-%M-%S"))
    path, number = stem + ".png", 1
    while os.path.exists(path):
        number += 1
        path = f"{stem}_{number}.png"
    return path


def render_to_file(args: argparse.Namespace, path: str) -> str:
    """Draw the view of the command line without a window and save it as an image."""
    from PIL import Image

    width, height = default_size(args.width, args.height, 800 / SCREEN_SHARE)
    view = replace(View(), x=args.x, y=args.y, radius=args.radius, width=width, height=height,
                   iterations=args.iterations)
    palette = named_palette(args.palette, random.Random(args.seed))
    with Renderer(parallel=not args.noMulti, workers=args.workers) as renderer:
        values = renderer.render(view, smooth=args.smooth)
    image = Image.fromarray(paint(values, palette), "RGB")
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    image.save(path)
    return path


def main(argv: list[str] | None = None) -> None:
    args = parse_args(argv)
    if args.render:
        print(f"saved {render_to_file(args, args.render)}", flush=True)
        return
    import tkinter as tk

    from gui import Explorer

    root = tk.Tk()
    width, height = default_size(args.width, args.height, root.winfo_screenheight())
    view = replace(View(), x=args.x, y=args.y, radius=args.radius, width=width, height=height,
                   iterations=args.iterations)
    app = Explorer(root, view, parallel=not args.noMulti, save_all=args.save, out_dir=args.out,
                   seed=args.seed, smooth=args.smooth, palette=args.palette, workers=args.workers)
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
