"""Drive the explorer window without a user: python3 tests/gui_check.py START_METHOD OUT_DIR.

Needs a display (e.g. run it under xvfb-run). Renders with worker processes started by
START_METHOD, zooms in and out, changes the palette, presses S, and prints the saved files.
"""

import multiprocessing
import os
import sys
import tkinter as tk

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from framework import Explorer  # noqa: E402
from render import View  # noqa: E402

if __name__ == "__main__":
    multiprocessing.set_start_method(sys.argv[1], force=True)
    root = tk.Tk()
    app = Explorer(root, View(width=80, height=60, iterations=120), parallel=True, save_all=True,
                   out_dir=sys.argv[2], seed=1)
    root.update()
    app.zoom_in(60, 45)
    app.zoom_out(60, 45)
    app.new_palette()
    root.focus_force()
    root.update()
    root.event_generate("<Key-s>", when="tail")
    root.update()
    app.close()
    print("saved:", " ".join(sorted(os.listdir(sys.argv[2]))))
