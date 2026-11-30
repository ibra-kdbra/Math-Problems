# Interactive--Mandelbrot
A clickable interactive mandelbrot set, made with Python 3, Pillow, NumPy and Tkinter. Rendering is vectorised with NumPy and split across worker processes; the colour palette is randomly generated.

**Update**: For a faster, browser-based Mandelbrot set explorer, see the original author's [mandelbrot.site](https://github.com/rosslh/mandelbrot.site), or the browser-based [Fractal-gh](../Fractal-gh) in this repository.

## Requirements
- Python 3.10 or newer (tested with 3.12 and 3.13)
- Tkinter, which comes from the operating system on Linux (`sudo apt install python3-tk` on Debian/Ubuntu) and with the python.org installers on Windows and macOS
- The packages in `requirements.txt` (Pillow, NumPy, and pytest for the tests)

## Usage
1. Install required modules: `python3 -m venv .venv` then `.venv/bin/pip install -r requirements.txt`
   (on Windows: `py -3 -m venv .venv` then `.venv\Scripts\pip install -r requirements.txt`).
2. Run the program with `.venv/bin/python framework.py`
3. Left-click the image where you want to zoom in (10x)
4. Right-click the image to zoom out (10x)
5. Control+left-click to shift the view to that point
6. Control+right-click (or the `p` key) to change the image colour-palette
7. Middle-click (or the `s` key) to save the image as `output/<date>_<time>.png`

On macOS with Tk 8.6 the right mouse button is button 2; the program detects this, so right-click
zooms out there too. Every redraw prints the time it took and the current view as `x, y, radius`,
which can be passed back with `-x`, `-y` and `-r` to return to the same place.

## Commandline options
    -h, --help               Command-line help dialogue.
    -i, --iterations         Maximum number of iterations per pixel (default 200). Higher is more accurate but slower.
    -x                       Real part of the centre of the view (default -0.75).
    -y                       Imaginary part of the centre of the view (default 0).
    -r, --radius             Half of the shorter side of the view in the complex plane (default 1.5).
                             Smaller values zoom in; scientific notation (e.g. 3E-4) is permitted.
                             -m/--magnification is the old name of this option and still works.
    -wi, --width             The number of pixels wide the image is.
    -he, --height            The number of pixels high the image is.
    -s, --save               Save every generated image.
    -o, --out                Folder for saved images (default: output).
    -nm, --noMulti           Don't use multiprocessing.

`-x`, `-y` and `-r` are only used when all three are given. Example (a spiral near the seahorse valley):

    python3 framework.py -x -0.7436 -y 0.1318 -r 3E-4 -i 1000

## How it works
For each pixel the program takes the point c of the complex plane under it and iterates
z<sub>n+1</sub> = z<sub>n</sub><sup>2</sup> + c from z<sub>0</sub> = 0. The escape time is the first n
with |z<sub>n</sub>| > 2 (tested as x<sup>2</sup> + y<sup>2</sup> > 4); points that have not escaped
after `--iterations` steps are taken to be inside the set and drawn black. An escape time n is drawn
with colour `1 + (n - 1) % 256` of a 257-entry palette whose entries 1..256 are three sinusoids with
random periods (128 to 256 steps) and phases, one per RGB channel, so no escaping point is black.

`mandelbrot.py` holds the maths, the NumPy renderer (all pixels at once, dropping points as they
escape) and the palette, with no GUI code. With multiprocessing the image is cut into horizontal
bands that a pool of worker processes, created once, renders in parallel. An 800x800 view at 200
iterations takes about 0.3 s on 4 cores.

## Tests
    .venv/bin/python -m pytest

The tests check known escape times, the renderer against a point-by-point reference, the single and
multi-process paths, zooming, the palette mapping, and (with Tkinter and `xvfb-run` or a display)
the GUI with the `fork`, `spawn` and `forkserver` start methods.

## Mandelbrot Set feature rendered by this program
<img src="./pictures/image.png" width="100%">

## Origin and licence

This program is [rosslh/Mandelbrot-set-explorer](https://github.com/rosslh/Mandelbrot-set-explorer) by Ross Hill,
modified in this repository (GUI-free maths module, NumPy renderer, persistent worker pool, saving,
macOS buttons, keyboard shortcuts, tests), and is licensed under the GNU General Public License v3.0
([`LICENSE`](LICENSE)), which applies to this directory.
