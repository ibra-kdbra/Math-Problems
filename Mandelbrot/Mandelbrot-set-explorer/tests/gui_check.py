"""Drive the Tk explorer without a user: python3 tests/gui_check.py START_METHOD OUT_DIR.

Run under a display (e.g. xvfb-run). Renders with worker processes started by
START_METHOD, zooms, changes the palette, saves, and prints the saved files.
"""

import multiprocessing
import os
import sys
import tkinter as tk
from types import SimpleNamespace

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from framework import Framework  # noqa: E402

if __name__ == "__main__":
    multiprocessing.set_start_method(sys.argv[1], force=True)
    root = tk.Tk()
    app = Framework(root, 120, imgWidth=80, imgHeight=60, save=True, outDir=sys.argv[2])
    root.update()
    app.zoomIn(SimpleNamespace(x=60, y=45))
    app.zoomOut(SimpleNamespace(x=60, y=45))
    app.changePalette()
    root.focus_force()
    root.update()
    root.event_generate("<Key-s>", when="tail")
    root.update()
    app.close()
    print("saved:", " ".join(sorted(os.listdir(sys.argv[2]))))
