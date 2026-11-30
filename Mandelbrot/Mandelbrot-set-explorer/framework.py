# Interactive Mandelbrot set explorer
# Originally by Ross Hill: https://github.com/rosslh/Mandelbrot-set-explorer
# Licensed under the GNU General Public License v3.0; see LICENSE.
# Modified in this repository (2026): __main__ guard, NumPy colouring, image
# saving into output/, macOS button mapping, keyboard shortcuts, CLI help.

import argparse
import os
import time
import tkinter as tk

from PIL import Image, ImageTk

from mandelbrot import Mandelbrot, colorize, random_palette


def mouse_buttons(windowing_system, tk_version):
    """
    (right, middle) mouse button numbers.  Tk 8.6 on macOS (Aqua) reports the
    right button as 2 and the middle button as 3; X11, Windows and Tk 8.7+
    on macOS use 3 for right and 2 for middle.
    """
    if windowing_system == "aqua" and tk_version < 8.7:
        return 2, 3
    return 3, 2


class Framework(tk.Frame):
    def __init__(
        self,
        parent,
        h,
        x=-0.75,
        y=0,
        m=1.5,
        iterations=None,
        imgWidth=None,
        imgHeight=None,
        save=False,
        multi=True,
        outDir="output",
    ):
        tk.Frame.__init__(self, parent)
        self.parent = parent
        self.parent.title("Mandelbrot")
        self.pack(fill=tk.BOTH, expand=1)
        self.canvas = tk.Canvas(self)

        if None in {imgWidth, imgHeight}:
            imgWidth, imgHeight = h, h
        if imgWidth > imgHeight:
            ratio = imgHeight / imgWidth
            self.canvasW, self.canvasH = h, round(h * ratio)
        else:
            ratio = imgWidth / imgHeight
            self.canvasW, self.canvasH = round(h * ratio), h

        self.fractal = Mandelbrot(
            self.canvasW,
            self.canvasH,
            x=x,
            y=y,
            m=m,
            iterations=iterations,
            w=imgWidth,
            h=imgHeight,
            multi=multi,
        )
        self.setPalette()
        self.img = None
        self.save = save
        self.outDir = outDir
        self.draw()

        right, middle = mouse_buttons(
            parent.tk.call("tk", "windowingsystem"), tk.TkVersion
        )
        parent.bind("<Button-1>", self.zoomIn)
        parent.bind(f"<Button-{right}>", self.zoomOut)
        parent.bind("<Control-Button-1>", self.shiftView)
        parent.bind(f"<Control-Button-{right}>", self.changePalette)
        parent.bind(f"<Button-{middle}>", self.saveImage)
        parent.bind("<Key-s>", self.saveImage)
        parent.bind("<Key-p>", self.changePalette)
        parent.protocol("WM_DELETE_WINDOW", self.close)

    def zoomIn(self, event):
        self.fractal.zoomIn(event)
        self.draw()

    def zoomOut(self, event):
        self.fractal.zoomOut(event)
        self.draw()

    def shiftView(self, event):
        self.fractal.shiftView(event)
        self.draw()

    def draw(self):
        print("-" * 20)
        start = time.time()
        self.fractal.getPixels()
        self.drawPixels()
        print("Process took {} seconds".format(round(time.time() - start, 2)))
        print(
            "Current coordinates (x, y, radius): {}, {}, {}".format(
                self.fractal.xCenter, self.fractal.yCenter, self.fractal.delta
            )
        )

    def setPalette(self):
        self.palette = random_palette()

    def changePalette(self, event=None):
        self.setPalette()
        self.drawPixels()

    def drawPixels(self):
        self.img = Image.fromarray(colorize(self.fractal.pixels, self.palette))
        if self.save:
            self.saveImage(None)
        photoimg = ImageTk.PhotoImage(self.img.resize((self.canvasW, self.canvasH)))
        self.background = photoimg
        self.canvas.create_image(0, 0, image=self.background, anchor=tk.NW)
        self.canvas.pack(fill=tk.BOTH, expand=1)

    def saveImage(self, event=None):
        os.makedirs(self.outDir, exist_ok=True)
        stamp = time.strftime("%Y-%m-%d_%H-%M-%S")
        path = os.path.join(self.outDir, stamp + ".png")
        n = 1
        while os.path.exists(path):
            n += 1
            path = os.path.join(self.outDir, "{}_{}.png".format(stamp, n))
        self.img.save(path, "PNG", optimize=True)
        print("Saved", path)

    def close(self):
        self.fractal.close()
        self.parent.destroy()


def parse_args(argv=None):
    parser = argparse.ArgumentParser(
        description="Explore the Mandelbrot set. Left-click zooms in, right-click zooms out, "
        "Control+left-click recentres, Control+right-click or p changes the palette, "
        "middle-click or s saves the image."
    )
    parser.add_argument(
        "-i",
        "--iterations",
        type=int,
        help="Maximum number of iterations per pixel (default 200). Higher is more accurate but slower.",
    )
    parser.add_argument("-x", type=float, help="Real part of the centre of the view (default -0.75).")
    parser.add_argument("-y", type=float, help="Imaginary part of the centre of the view (default 0).")
    parser.add_argument(
        "-r",
        "--radius",
        "-m",
        "--magnification",
        dest="radius",
        type=float,
        help="Half of the shorter side of the view in the complex plane (default 1.5); smaller values zoom in, "
        "scientific notation such as 3E-4 is accepted. -m/--magnification is the old name.",
    )
    parser.add_argument("-wi", "--width", type=int, help="The width of the image in pixels.")
    parser.add_argument("-he", "--height", type=int, help="The height of the image in pixels.")
    parser.add_argument(
        "-s", "--save", action="store_true", help="Save every generated image."
    )
    parser.add_argument(
        "-o", "--out", default="output", help="Folder for saved images (default: output)."
    )
    parser.add_argument(
        "-nm", "--noMulti", action="store_false", help="Don't use multiprocessing."
    )
    return parser.parse_args(argv)


def main():
    args = parse_args()
    master = tk.Tk()
    height = round(master.winfo_screenheight() * 0.9)
    options = dict(
        multi=args.noMulti,
        iterations=args.iterations,
        imgWidth=args.width,
        imgHeight=args.height,
        save=args.save,
        outDir=args.out,
    )
    if None not in [args.x, args.y, args.radius]:
        render = Framework(master, height, x=args.x, y=args.y, m=args.radius, **options)
    else:
        if not all(arg is None for arg in [args.x, args.y, args.radius]):
            print("Arguments ignored. Please provide all of x, y & r.")
        render = Framework(master, height, **options)
    master.geometry("{}x{}".format(render.canvasW, render.canvasH))
    master.mainloop()


if __name__ == "__main__":
    main()
