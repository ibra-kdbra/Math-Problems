"""The Tk window of the explorer: mouse, keys, menus, background drawing.

Importing this module does not open a window. The window class is `Explorer`; `framework.py`
builds it from the command line.
"""

from __future__ import annotations

import contextlib
import os
import time
import tkinter as tk
from tkinter import filedialog, messagebox

import numpy as np
from palette import PALETTE_NAMES, paint, save_palette
from PIL import Image, ImageTk
from preview import preview_image
from render import INSIDE, Renderer, View
from session import Session

WHEEL_FACTOR = 1.5  # per notch of the mouse wheel
KEY_ZOOM = 2.0  # + and -
DRAG_THRESHOLD = 4  # pixels the mouse must move before a press is a drag and not a click
POLL_MS = 15  # how often the window looks for finished bands
RESIZE_DELAY_MS = 250

HELP = (
    ("Mouse", (
        ("click", "zoom in 10x on the point"),
        ("right click", "zoom out 10x"),
        ("drag", "move the view"),
        ("Shift + drag", "zoom to the box"),
        ("wheel", "zoom in or out about the pointer"),
        ("Ctrl + click", "centre on the point"),
        ("Ctrl + right click", "new random palette"),
        ("middle click", "save the image"),
    )),
    ("Keys", (
        ("arrows", "move the view"),
        ("+  /  -", "zoom in / out 2x"),
        ("[  /  ]", "half / double the iterations"),
        ("Backspace, Alt+Left", "previous view"),
        ("Alt+Right", "next view"),
        ("Home, R", "first view"),
        ("M", "smooth colours or bands"),
        ("P", "new random palette"),
        ("C", "next palette"),
        ("K", "save the palette to a file"),
        ("S", "save the image"),
        ("F", "full screen"),
        ("F1, H, ?", "this help"),
        ("Q, Esc", "quit"),
    )),
)


def mouse_buttons(windowing_system: str, tk_version: float) -> tuple[int, int]:
    """Tk event numbers of the (right, middle) mouse buttons. Tk 8 on macOS (the "aqua"
    windowing system) calls the right button 2 and the middle one 3; X11, Windows and Tk 9
    everywhere use 3 and 2."""
    if windowing_system == "aqua" and tk_version < 9:
        return 2, 3
    return 3, 2


class Explorer:
    """The window: shows the current view and turns clicks and keys into new views."""

    def __init__(self, root: tk.Misc, view: View, *, parallel: bool = True, save_all: bool = False,
                 out_dir: str = "output", seed: int | None = None, smooth: bool = True,
                 palette: str = "random", workers: int | None = None) -> None:
        self.root = root
        self.session = Session(view, smooth=smooth, palette_name=palette, seed=seed)
        self.save_all = save_all
        self.out_dir = out_dir
        self.renderer = Renderer(parallel=parallel, workers=workers)
        self.job = None
        self.started = 0.0
        self.values: np.ndarray | None = None  # counts of the finished rows of the current picture
        self.rows_done = 0
        self.rgb: np.ndarray | None = None
        self.image: Image.Image | None = None
        self.photo: ImageTk.PhotoImage | None = None  # Tk shows the image only while it is referenced
        self.saved: list[str] = []
        self.dragging = False
        self.press: tuple[int, int] | None = None
        self.box_id: int | None = None
        self.box_mode = False
        self.help_window: tk.Toplevel | None = None
        self.resize_timer: str | None = None
        self.fullscreen = False
        self.closed = False
        self.last_seconds = 0.0

        root.title(self.session.title())
        self._build_menu()
        bar = tk.Frame(root)
        bar.pack(side="bottom", fill="x")
        self.status = tk.Label(bar, anchor="w", borderwidth=1, relief="sunken", font=("TkDefaultFont", 9), width=1)
        self.pointer = tk.Label(bar, anchor="e", borderwidth=1, relief="sunken", font=("TkDefaultFont", 9), width=30)
        self.pointer.pack(side="right")
        self.status.pack(side="left", fill="x", expand=True)
        self.canvas = tk.Canvas(root, width=view.width, height=view.height, bg="black", borderwidth=0,
                                highlightthickness=0, cursor="crosshair")
        self.canvas.pack(fill="both", expand=True)
        self.image_id = self.canvas.create_image(0, 0, anchor="nw")
        self._bind()
        self.redraw()

    # --- window plumbing ------------------------------------------------------------------------

    def _build_menu(self) -> None:
        bar = tk.Menu(self.root)
        file_menu = tk.Menu(bar, tearoff=False)
        file_menu.add_command(label="Save image", accelerator="S", command=self.save)
        file_menu.add_command(label="Save palette...", accelerator="K", command=self.save_palette_file)
        file_menu.add_command(label="Load palette...", command=self.load_palette_file)
        file_menu.add_separator()
        file_menu.add_command(label="Quit", accelerator="Q", command=self.close)
        view_menu = tk.Menu(bar, tearoff=False)
        view_menu.add_command(label="Zoom in", accelerator="+", command=lambda: self.zoom_centre(KEY_ZOOM))
        view_menu.add_command(label="Zoom out", accelerator="-", command=lambda: self.zoom_centre(1 / KEY_ZOOM))
        view_menu.add_command(label="Previous view", accelerator="Backspace", command=self.back)
        view_menu.add_command(label="Next view", accelerator="Alt+Right", command=self.forward)
        view_menu.add_command(label="First view", accelerator="Home", command=self.reset)
        view_menu.add_separator()
        view_menu.add_command(label="Double the iterations", accelerator="]", command=lambda: self.iterations(2.0))
        view_menu.add_command(label="Halve the iterations", accelerator="[", command=lambda: self.iterations(0.5))
        view_menu.add_separator()
        view_menu.add_command(label="Full screen", accelerator="F", command=self.toggle_fullscreen)
        colour_menu = tk.Menu(bar, tearoff=False)
        self.smooth_var = tk.BooleanVar(master=self.root, value=self.session.smooth)
        colour_menu.add_checkbutton(label="Smooth colours", accelerator="M", variable=self.smooth_var,
                                    command=self.set_smooth)
        colour_menu.add_command(label="New random palette", accelerator="P", command=self.new_palette)
        colour_menu.add_command(label="Next palette", accelerator="C", command=self.next_palette)
        colour_menu.add_separator()
        for name in PALETTE_NAMES:
            if name != "random":
                colour_menu.add_command(label=name.capitalize(), command=lambda n=name: self.use_palette(n))
        help_menu = tk.Menu(bar, tearoff=False)
        help_menu.add_command(label="Keys and mouse", accelerator="F1", command=self.show_help)
        bar.add_cascade(label="File", menu=file_menu)
        bar.add_cascade(label="View", menu=view_menu)
        bar.add_cascade(label="Colours", menu=colour_menu)
        bar.add_cascade(label="Help", menu=help_menu)
        self.root.configure(menu=bar)

    def _bind(self) -> None:
        right, middle = mouse_buttons(self.root.tk.call("tk", "windowingsystem"), tk.TkVersion)
        c = self.canvas
        c.bind("<ButtonPress-1>", self._press)
        c.bind("<B1-Motion>", self._motion)
        c.bind("<ButtonRelease-1>", self._release)
        c.bind(f"<Button-{right}>", lambda e: self.new_palette() if e.state & 0x4 else self.zoom_out(e.x, e.y))
        c.bind(f"<Button-{middle}>", lambda e: self.save())
        c.bind("<Motion>", lambda e: self.pointer.configure(text=self.session.pointer_text(e.x, e.y)))
        c.bind("<MouseWheel>", self._wheel)  # Windows and macOS
        c.bind("<Button-4>", lambda e: self.zoom_wheel(e.x, e.y, WHEEL_FACTOR))  # X11
        c.bind("<Button-5>", lambda e: self.zoom_wheel(e.x, e.y, 1 / WHEEL_FACTOR))
        c.bind("<Configure>", self._configure)
        r = self.root
        keys = {
            "p": self.new_palette, "c": self.next_palette, "s": self.save, "k": self.save_palette_file,
            "m": self.toggle_smooth, "f": self.toggle_fullscreen, "r": self.reset, "q": self.close,
            "h": self.show_help, "question": self.show_help, "F1": self.show_help, "Escape": self.close,
            "Home": self.reset, "BackSpace": self.back, "bracketleft": lambda: self.iterations(0.5),
            "bracketright": lambda: self.iterations(2.0), "plus": lambda: self.zoom_centre(KEY_ZOOM),
            "equal": lambda: self.zoom_centre(KEY_ZOOM), "KP_Add": lambda: self.zoom_centre(KEY_ZOOM),
            "minus": lambda: self.zoom_centre(1 / KEY_ZOOM), "KP_Subtract": lambda: self.zoom_centre(1 / KEY_ZOOM),
            "Left": lambda: self.pan_key(-1, 0), "Right": lambda: self.pan_key(1, 0),
            "Up": lambda: self.pan_key(0, 1), "Down": lambda: self.pan_key(0, -1),
        }
        for key, action in keys.items():
            r.bind(f"<Key-{key}>", lambda e, a=action: a())
            if len(key) == 1:
                r.bind(f"<Key-{key.upper()}>", lambda e, a=action: a())
        r.bind("<Alt-Left>", lambda e: self.back())
        r.bind("<Alt-Right>", lambda e: self.forward())

    # --- mouse ----------------------------------------------------------------------------------

    def _press(self, event: tk.Event) -> None:
        self.press = (event.x, event.y)
        self.dragging = False
        self.canvas.focus_set()

    def _motion(self, event: tk.Event) -> None:
        if self.press is None:
            return
        dx, dy = event.x - self.press[0], event.y - self.press[1]
        if not self.dragging and abs(dx) + abs(dy) <= DRAG_THRESHOLD:
            return
        shift = bool(event.state & 0x1)
        if not self.dragging:
            self.dragging = True
            self._cancel_job()
            self.box_mode = shift
        if self.box_mode:
            self._rubber_band(self.press, (event.x, event.y))
        else:
            self.canvas.coords(self.image_id, dx, dy)  # the picture follows the pointer

    def _release(self, event: tk.Event) -> None:
        press, self.press = self.press, None
        if press is None:
            return
        if self.dragging:
            self.dragging = False
            if self.box_id is not None:
                self.canvas.delete(self.box_id)
                self.box_id = None
            self.canvas.coords(self.image_id, 0, 0)
            if self.box_mode:
                if abs(event.x - press[0]) >= 4 and abs(event.y - press[1]) >= 4:
                    self.show(self.session.box, press[0], press[1], event.x, event.y)
                else:
                    self.redraw()
            else:
                self.show(self.session.drag, event.x - press[0], event.y - press[1])
        elif event.state & 0x4:  # Ctrl + click
            self.recentre(event.x, event.y)
        else:
            self.zoom_in(event.x, event.y)

    def _rubber_band(self, start: tuple[int, int], end: tuple[int, int]) -> None:
        if self.box_id is None:
            self.box_id = self.canvas.create_rectangle(*start, *end, outline="white", dash=(4, 4))
        self.canvas.coords(self.box_id, *start, *end)

    def _wheel(self, event: tk.Event) -> None:
        self.zoom_wheel(event.x, event.y, WHEEL_FACTOR if event.delta > 0 else 1 / WHEEL_FACTOR)

    # --- actions: each asks the session for a new view and shows it ------------------------------

    def show(self, action, *args) -> None:
        """Run a session action that changes the view and, if it did, draw the new view."""
        old = self.session.view
        if action(*args):
            self._preview(old)
            self.redraw()

    def _preview(self, old: View) -> None:
        """Show the old picture moved to the new view while the real one is computed."""
        new = self.session.view
        if self.image is None or (old.width, old.height) != (new.width, new.height):
            return
        self.image = preview_image(self.image, old, new)
        self.rgb = np.asarray(self.image).copy()
        self._display()

    def zoom_in(self, px: float, py: float) -> None:
        self.show(self.session.zoom_in, px, py)

    def zoom_out(self, px: float, py: float) -> None:
        self.show(self.session.zoom_out, px, py)

    def recentre(self, px: float, py: float) -> None:
        self.show(self.session.recentre, px, py)

    def zoom_wheel(self, px: float, py: float, factor: float) -> None:
        self.show(self.session.zoom_at, px, py, factor)

    def zoom_centre(self, factor: float) -> None:
        v = self.session.view
        self.show(self.session.zoom_at, v.width / 2, v.height / 2, factor)

    def pan_key(self, columns: int, rows: int) -> None:
        self.show(self.session.pan_by_key, columns, rows)

    def iterations(self, factor: float) -> None:
        self.show(self.session.scale_iterations, factor)

    def back(self) -> None:
        old = self.session.view
        if self.session.back():
            self._preview(old)
            self.redraw()

    def forward(self) -> None:
        old = self.session.view
        if self.session.forward():
            self._preview(old)
            self.redraw()

    def reset(self) -> None:
        self.show(self.session.reset)

    def _configure(self, event: tk.Event) -> None:
        if (event.width, event.height) == (self.session.view.width, self.session.view.height):
            return
        if self.resize_timer is not None:
            self.root.after_cancel(self.resize_timer)
        self.resize_timer = self.root.after(RESIZE_DELAY_MS, lambda: self._resized(event.width, event.height))

    def _resized(self, width: int, height: int) -> None:
        self.resize_timer = None
        if self.closed or width < 2 or height < 2 or not self.session.resize(width, height):
            return
        self.image = None
        self.redraw()

    def toggle_fullscreen(self) -> None:
        self.fullscreen = not self.fullscreen
        with contextlib.suppress(tk.TclError):
            self.root.attributes("-fullscreen", self.fullscreen)

    # --- colours ---------------------------------------------------------------------------------

    def new_palette(self) -> None:
        """Draw the same escape counts with a new random palette."""
        self.session.new_random_palette()
        self._recolour()

    def next_palette(self) -> None:
        self.session.next_palette()
        self._recolour()

    def use_palette(self, name: str) -> None:
        try:
            self.session.use_palette(name)
        except ValueError as error:
            messagebox.showerror("Palette", str(error), parent=self.root)
            return
        self._recolour()

    def set_smooth(self) -> None:
        self.session.smooth = bool(self.smooth_var.get())
        self.redraw()

    def toggle_smooth(self) -> None:
        self.smooth_var.set(not self.session.smooth)
        self.set_smooth()

    def save_palette_file(self) -> None:
        path = filedialog.asksaveasfilename(parent=self.root, defaultextension=".json", initialfile="palette.json",
                                            filetypes=[("Palette", "*.json")])
        if path:
            save_palette(path, self.session.palette)
            print(f"saved palette {path}", flush=True)

    def load_palette_file(self) -> None:
        path = filedialog.askopenfilename(parent=self.root, filetypes=[("Palette", "*.json")])
        if path:
            self.use_palette(path)

    def show_help(self) -> None:
        if self.help_window is not None and self.help_window.winfo_exists():
            self.help_window.lift()
            return
        window = tk.Toplevel(self.root)
        window.title("Mandelbrot set explorer: keys and mouse")
        frame = tk.Frame(window, padx=14, pady=10)
        frame.pack()
        row = 0
        for title, entries in HELP:
            tk.Label(frame, text=title, font=("TkDefaultFont", 10, "bold")).grid(row=row, column=0, columnspan=2,
                                                                                sticky="w", pady=(6, 2))
            row += 1
            for key, action in entries:
                tk.Label(frame, text=key, anchor="w").grid(row=row, column=0, sticky="w", padx=(10, 20))
                tk.Label(frame, text=action, anchor="w").grid(row=row, column=1, sticky="w")
                row += 1
        tk.Button(window, text="Close", command=window.destroy).pack(pady=(0, 10))
        window.bind("<Escape>", lambda e: window.destroy())
        self.help_window = window

    # --- drawing ---------------------------------------------------------------------------------

    def _cancel_job(self) -> None:
        if self.job is not None:
            self.job.cancel()
            self.job = None

    def redraw(self) -> None:
        """Start computing the current view in the background; bands are shown as they finish."""
        self._cancel_job()
        v = self.session.view
        self.values = np.full((v.height, v.width), INSIDE, dtype=np.float32 if self.session.smooth else np.int32)
        self.rows_done = 0
        if self.rgb is None or self.rgb.shape[:2] != (v.height, v.width):
            self.rgb = np.zeros((v.height, v.width, 3), dtype=np.uint8)
        self.started = time.perf_counter()
        self.job = self.renderer.submit(v, smooth=self.session.smooth, coarse=v.width * v.height >= 40_000)
        self._set_status("drawing...")
        self.root.title(self.session.title())
        self.root.after(POLL_MS, self._poll, self.job)

    def _poll(self, job) -> None:
        if self.closed or job is not self.job:
            return
        pieces = job.poll()
        for piece in pieces:
            if piece[0] == "coarse":
                small = paint(piece[1], self.session.palette)
                big = Image.fromarray(small, "RGB").resize((job.view.width, job.view.height), Image.Resampling.NEAREST)
                if self.rows_done == 0:
                    self.rgb = np.asarray(big).copy()
            else:
                (start, stop), band = piece[1], piece[2]
                self.values[start:stop] = band
                self.rgb[start:stop] = paint(band, self.session.palette)
                self.rows_done += stop - start
        if pieces:
            self._display()
        if job.done and not job.poll():
            self._finish(job)
        else:
            self.root.after(POLL_MS, self._poll, job)

    def _finish(self, job) -> None:
        self.last_seconds = time.perf_counter() - self.started
        self.job = None
        v = job.view
        print(f"{v.width}x{v.height} in {self.last_seconds:.2f} s; view: {self.session.options_text()}", flush=True)
        self._set_status()
        if self.save_all:
            self.save()

    def _recolour(self) -> None:
        """Draw the same escape counts with the current palette (once the picture is complete)."""
        if self.values is not None and self.job is None:
            self.rgb = paint(self.values, self.session.palette)
            self._display()
            self._set_status()
            if self.save_all:
                self.save()
        elif self.job is not None:
            self.root.after(POLL_MS, self._recolour_later)

    def _recolour_later(self) -> None:
        if self.closed:
            return
        if self.job is None:
            self._recolour()
        else:
            self.root.after(POLL_MS, self._recolour_later)

    def _display(self) -> None:
        self.image = Image.fromarray(self.rgb, "RGB")
        self.photo = ImageTk.PhotoImage(self.image, master=self.root)
        self.canvas.itemconfigure(self.image_id, image=self.photo)

    def _set_status(self, extra: str | None = None) -> None:
        text = self.session.status()
        if extra:
            text += f"   {extra}"
        elif self.last_seconds:
            text += f"   {self.last_seconds:.2f} s"
        self.status.configure(text=text)

    def save(self) -> str | None:
        if self.image is None:
            return None
        os.makedirs(self.out_dir, exist_ok=True)
        from framework import save_path  # here to avoid a circular import at load time

        path = save_path(self.out_dir)
        self.image.save(path)
        self.saved.append(path)
        print(f"saved {path}", flush=True)
        return path

    def close(self) -> None:
        self.closed = True
        self._cancel_job()
        self.renderer.close()
        with contextlib.suppress(tk.TclError):  # the window may already be gone
            self.root.destroy()
