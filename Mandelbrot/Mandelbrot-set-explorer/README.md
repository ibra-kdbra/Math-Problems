# Mandelbrot Set Explorer

A Tkinter window onto the Mandelbrot set: click to dive in, right-click to back out, and repaint
the picture with a new random palette whenever you like. Escape counts are computed with NumPy,
split into bands that a pool of worker processes renders in parallel.

![Spirals in the seahorse valley](pictures/seahorse-spiral.jpg)

*`python3 framework.py -x -0.74329 -y 0.13125 -r 0.001 -i 1500 -wi 900 -he 600 --seed 1`*

## Requirements

- Python 3.12 or newer (the pinned NumPy needs it; tested with 3.12 and 3.13)
- Tkinter, which comes with the python.org installers on Windows and macOS and from the system on
  Linux (`sudo apt install python3-tk` on Debian/Ubuntu)
- NumPy and Pillow, plus pytest for the tests, pinned in `requirements.txt`

## Run

```sh
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt          # Windows: .venv\Scripts\pip ...
.venv/bin/python framework.py                       # the whole set
.venv/bin/python framework.py -x -0.74329 -y 0.13125 -r 0.001 -i 1500
```

### Mouse and keys

| Action | Effect |
| --- | --- |
| Left click | zoom in 10x, centred on the clicked point |
| Right click | zoom out 10x, centred on the clicked point |
| Ctrl + left click | move the centre of the view to the clicked point |
| Ctrl + right click, or P | repaint with a new random palette (the escape counts are kept) |
| Middle click, or S | save the image as `output/<date>_<time>.png` |

Tk 8 on macOS numbers the right mouse button 2 and the middle one 3; the program asks Tk which
windowing system it runs on and binds the buttons accordingly.

After every redraw the program prints how long it took and the view as command-line options, for
example `800x800 in 0.03 s; view: -x -0.75 -y 0.0 -r 1.5 -i 200`, so you can come back to a place
later.

### Options

| Option | Meaning | Default |
| --- | --- | --- |
| `-i`, `--iterations` | iteration limit per pixel | 200 |
| `-x` | real part of the centre | -0.75 |
| `-y` | imaginary part of the centre | 0 |
| `-r`, `--radius` (also `-m`, `--magnification`) | half the shorter side of the view; smaller zooms in, e.g. `3E-4` | 1.5 |
| `-wi`, `--width` / `-he`, `--height` | image size in pixels; give one for a square | a square of 90% of the screen height |
| `-s`, `--save` | save every image that is drawn | off |
| `-o`, `--out` | folder for saved images | `output` |
| `-nm`, `--noMulti` | render in the main process only | off |
| `--seed` | seed of the random palettes, for repeatable colours | random |

`-x`, `-y` and `-r` can be given separately. A negative value in scientific notation must be
written with `=`, e.g. `-x=-7.4e-1`, because argparse would read `-7.4e-1` as an option.

## The mathematics

**Escape count.** A complex number $c$ is in the Mandelbrot set when the orbit
$z_0 = 0,\ z_{n+1} = z_n^2 + c$ stays bounded. As soon as $|z_n| > 2$ the orbit is certain to
diverge: for $|c| \le 2$, $|z_{n+1}| \ge |z_n|^2 - |c| > |z_n|(|z_n| - 1) > |z_n|$, and a point with
$|c| > 2$ already has $|z_1| > 2$. The escape count is the first $n$ with $|z_n| > 2$; a point
with no such $n$ up to the iteration limit is treated as inside the set and drawn black. With
$z = x + iy$ one step is

$$x' = x^2 - y^2 + \operatorname{Re} c, \qquad y' = 2xy + \operatorname{Im} c,$$

and the test $x'^2 + y'^2 > 4$ reuses the squares for the next step, so no square root is taken.

**Shortcut for the two largest components.** Points of the main cardioid and of the period-2 disc
never escape, and they cover a large part of most views. With $q = (x - \tfrac14)^2 + y^2$ the
cardioid is $q\,(q + x - \tfrac14) \le \tfrac14 y^2$ (the image of $|w| \le 1$ under
$w \mapsto w/2 - w^2/4$), and the disc is $(x + 1)^2 + y^2 \le \tfrac1{16}$. These points are marked
inside without iterating.

**The view.** A view is a centre $x_0 + iy_0$ and a radius $r$, half the shorter side of the
visible rectangle. For a $w \times h$ image the pixel spacing is $s = 2r / \min(w, h)$, and window
position $(p_x, p_y)$ is the point

$$c = x_0 + (p_x - \tfrac w2)\,s + i\,\bigl(y_0 - (p_y - \tfrac h2)\,s\bigr),$$

so the imaginary axis points up. Pixels are sampled at their centres $(p_x + \tfrac12, p_y + \tfrac12)$.
Zooming moves the centre to the clicked point and divides or multiplies $r$ by 10.

**Palettes.** A palette has 257 colours. Colour 0 is black and is kept for the inside. Colours
$1 \dots 256$ form a closed loop: channel $k$ (red, green, blue) of colour $1 + j$ is

$$v_k(j) = 1 + \operatorname{round}\Bigl(127\,\bigl(1 + \cos(2\pi m_k\,j/256 + \varphi_k)\bigr)\Bigr), \qquad j = 0, \dots, 255,$$

with a random whole number of periods $m_k \in \{1, 2, 3\}$ and a random phase $\varphi_k$. Because
the periods are whole, colour 256 runs smoothly back into colour 1, and every channel lies in
$1 \dots 255$, so an escaping point is never black. An escape count $n$ is drawn with colour
$1 + (n - 1) \bmod 256$: the bands repeat every 256 iterations without a seam.

**Parallel rendering.** All pixels of a band are iterated together as NumPy arrays, and each
point leaves the arrays as soon as it escapes, so a step costs only as much as the points still in
play. The image is cut into four bands per CPU core (rows through the set are slow, so smaller
bands balance the load); a `ProcessPoolExecutor`, created on the first render and kept for the
session, computes them, and workers receive only the view and their row range. On a 4-core machine
the default 800 x 800 view at 200 iterations takes about 0.03 s with workers and 0.09 s in one
process.

## Files

| File | Contents |
| --- | --- |
| `framework.py` | command line, the Tk window, mouse and key bindings, saving |
| `render.py` | the view, the escape-count loop, the NumPy renderer and the worker pool (no GUI) |
| `palette.py` | random palettes and the mapping from escape counts to colours (no GUI) |
| `tests/` | pytest suite; `gui_check.py` drives the window for the GUI test |

## Tests

```sh
.venv/bin/python -m pytest
```

The tests check escape counts of known points (0, -1, -2, 1/4, $\pm i$, -1.75 and others are
inside; 2 escapes at $n = 2$, 1 at $n = 3$, $0.5$ at $n = 5$), 300 random points against a loop over
Python complex numbers, the cardioid and disc tests, the NumPy renderer against the point loop
(exactly equal), the area of the set (about 1.5066) from a pixel count, the view mapping and zooms,
the row bands, the single and multi-process renderers, the palettes (range, no black, smooth
closed loop, wrap-around indices), the options and file names, and, with Tkinter and a display or
`xvfb-run`, a scripted session with the `fork`, `spawn` and `forkserver` start methods.
