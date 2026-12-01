"""Drive the explorer window without a user: python3 tests/gui_check.py START_METHOD OUT_DIR.

Needs a display (e.g. run it under xvfb-run). Renders with worker processes started by
START_METHOD, zooms in and out, changes the palette, presses S, and prints the saved files.
"""

import multiprocessing
import os
import sys
import time
import tkinter as tk

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from framework import Explorer  # noqa: E402
from render import View  # noqa: E402


def settle(root, app, timeout=60.0):
    """Let the window run until the picture in progress is complete."""
    end = time.monotonic() + timeout
    while app.job is not None and time.monotonic() < end:
        root.update()
        time.sleep(0.005)
    root.update()


if __name__ == "__main__":
    multiprocessing.set_start_method(sys.argv[1], force=True)
    root = tk.Tk()
    app = Explorer(root, View(width=320, height=240, iterations=120), parallel=True, save_all=True,
                   out_dir=sys.argv[2], seed=1)
    settle(root, app)
    app.zoom_in(240, 180)
    settle(root, app)
    app.zoom_out(240, 180)
    settle(root, app)
    app.new_palette()
    settle(root, app)
    root.focus_force()
    root.update()
    root.event_generate("<Key-s>", when="tail")
    root.update()
    app.close()
    print("saved:", " ".join(sorted(os.listdir(sys.argv[2]))))
