"""Drive the explorer window with synthetic mouse and key events: python3 tests/gui_drive.py.

Needs a display (e.g. xvfb-run). Prints one line per step and exits with status 1 if a step did
not do what it should."""

import os
import sys
import time
import tkinter as tk

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from gui import Explorer  # noqa: E402
from gui_check import settle  # noqa: E402
from render import View  # noqa: E402

failures = []


def expect(ok, what):
    print(("ok   " if ok else "FAIL ") + what, flush=True)
    if not ok:
        failures.append(what)


def main():
    root = tk.Tk()
    app = Explorer(root, View(width=320, height=240, iterations=100), parallel=False, seed=1)
    c = app.canvas
    root.update()
    settle(root, app)
    start = app.session.view
    expect(app.rgb is not None and app.rgb.shape == (240, 320, 3) and app.rgb.any(), "the first picture is drawn")

    # a click zooms in 10x on the point
    c.event_generate("<ButtonPress-1>", x=200, y=60)
    c.event_generate("<ButtonRelease-1>", x=200, y=60)
    settle(root, app)
    expect(abs(app.session.view.radius - start.radius / 10) < 1e-12, "a click zooms in 10x")
    expect(abs(app.session.view.x - start.point(200, 60)[0]) < 1e-12, "and centres on the point")

    # a drag moves the view and keeps the zoom
    before = app.session.view
    c.event_generate("<ButtonPress-1>", x=100, y=100)
    for x, y in [(110, 105), (130, 110), (150, 120)]:
        c.event_generate("<B1-Motion>", x=x, y=y)
    c.event_generate("<ButtonRelease-1>", x=150, y=120)
    settle(root, app)
    after = app.session.view
    expect(after.radius == before.radius, "a drag keeps the zoom")
    expect(abs(after.x - (before.x - 50 * before.step)) < 1e-12 and abs(after.y - (before.y + 20 * before.step)) < 1e-12,
           "a drag moves the view by the distance dragged")
    expect(app.canvas.coords(app.image_id) == [0.0, 0.0], "and the picture is back at the origin")

    # Shift + drag zooms to the box
    before = app.session.view
    shift, button1 = 0x1, 0x100  # modifier bits of the event state
    c.event_generate("<ButtonPress-1>", x=80, y=60, state=shift)
    c.event_generate("<B1-Motion>", x=120, y=80, state=shift | button1)
    c.event_generate("<B1-Motion>", x=180, y=100, state=shift | button1)
    expect(app.box_id is not None, "the rubber band is shown")
    c.event_generate("<ButtonRelease-1>", x=180, y=100, state=shift | button1)
    settle(root, app)
    expect(app.box_id is None and app.session.view == before.boxed(80, 60, 180, 100), "Shift + drag zooms to the box")

    # keys: back, forward, iterations, smooth, palette, home
    root.focus_force()
    root.update()
    n = len(app.session.back_stack)
    root.event_generate("<Key-BackSpace>")
    settle(root, app)
    expect(len(app.session.back_stack) == n - 1 and len(app.session.forward_stack) == 1, "Backspace goes back")
    root.event_generate("<Alt-Right>")
    settle(root, app)
    expect(len(app.session.forward_stack) == 0, "Alt+Right goes forward")
    root.event_generate("<Key-bracketright>")
    settle(root, app)
    expect(app.session.view.iterations == 200, "] doubles the iterations")
    root.event_generate("<Key-m>")
    settle(root, app)
    expect(app.session.smooth is False and app.values.dtype.kind == "i", "M switches to bands (integer counts)")
    root.event_generate("<Key-m>")
    settle(root, app)
    expect(app.session.smooth is True and app.values.dtype.kind == "f", "and back to smooth")
    palette = app.session.palette.copy()
    root.event_generate("<Key-c>")
    root.update()
    expect(app.session.palette_name == "fire" and (app.session.palette != palette).any(), "C picks the next palette")
    x0 = app.session.view.x
    root.event_generate("<Key-Right>")
    settle(root, app)
    expect(app.session.view.x > x0, "the right arrow moves the view")
    root.event_generate("<Key-Home>")
    settle(root, app)
    expect(app.session.view.radius == start.radius and app.session.view.iterations == 100, "Home returns to the first view")

    # the wheel (X11 buttons 4 and 5) zooms about the pointer
    point = app.session.view.point(250, 50)
    c.event_generate("<Button-4>", x=250, y=50)
    settle(root, app)
    expect(app.session.view.radius < start.radius, "the wheel zooms in")
    expect(all(abs(a - b) < 1e-12 for a, b in zip(app.session.view.point(250, 50), point, strict=True)), "about the pointer")

    # resizing the window draws a picture of the new size
    root.geometry("400x300")
    end = time.monotonic() + 10
    while time.monotonic() < end and (app.session.view.width, app.session.view.height) == (320, 240):
        root.update()
        time.sleep(0.01)
    settle(root, app)
    expect(app.session.view.width > 320 and app.rgb.shape[1] == app.session.view.width, "resizing redraws at the new size")

    app.close()
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
