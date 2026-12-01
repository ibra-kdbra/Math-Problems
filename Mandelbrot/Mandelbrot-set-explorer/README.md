# Mandelbrot Set Explorer

A Tkinter window onto the Mandelbrot set: click to dive in, drag to move, turn the wheel to zoom
about the pointer, draw a box to zoom to it, step back through your views, and paint the same
picture in a new palette whenever you like. Escape counts are computed with NumPy in worker
processes while the window stays responsive: a coarse picture appears at once and sharpens band by
band.

![Spirals in the seahorse valley](pictures/seahorse-spiral.jpg)

*`python3 framework.py --render spiral.png -x -0.74329 -y 0.13125 -r 0.001 -i 1500 -wi 900 -he 600 --seed 1`*

![The window with menus and status bar](pictures/window.png)

## Requirements

- Python 3.10 or newer (tested with 3.10, 3.12 and 3.13)
- Tkinter, which comes with the python.org installers on Windows and macOS and from the system on
  Linux (`sudo apt install python3-tk` on Debian/Ubuntu); `--render` needs no Tkinter
- NumPy and Pillow, plus pytest for the tests, pinned in `requirements.txt` (the pins depend on the
  Python version: NumPy 2.2.6 below 3.12, 2.5.5 from 3.12 on)

## Run

```sh
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt          # Windows: .venv\Scripts\pip ...
.venv/bin/python framework.py                       # the whole set
.venv/bin/python framework.py -x -0.74329 -y 0.13125 -r 0.001 -i 1500 --palette fire
.venv/bin/python framework.py --render spiral.png -wi 1600 -he 1000 -x -0.74329 -y 0.13125 -r 0.001 -i 1500
```

### Mouse and keys (F1 or H shows this list in the window)

| Action | Effect |
| --- | --- |
| Left click | zoom in 10x, centred on the clicked point |
| Right click | zoom out 10x, centred on the clicked point |
| Drag | move the view; the picture follows the pointer at once |
| Shift + drag | rubber band: zoom to the box |
| Mouse wheel | zoom 1.5x per notch about the pointer |
| Ctrl + left click | move the centre of the view to the clicked point |
| Ctrl + right click, or P | repaint with a new random palette (the escape counts are kept) |
| Middle click, or S | save the image as `output/<date>_<time>.png` |
| Arrow keys | move the view by a tenth of its shorter side |
| `+` / `-` | zoom in / out 2x about the centre |
| `[` / `]` | half / double the iteration limit |
| Backspace or Alt+Left, Alt+Right | previous / next view (the history keeps 200 views) |
| Home or R | the first view |
| M | smooth colours or bands of whole escape counts |
| C | next palette: random, fire, ice, rainbow, grey, sunset |
| K | save the palette to a JSON file (File menu: Load palette) |
| F | full screen |
| Q or Esc | quit |

The menus (File, View, Colours, Help) offer the same actions with their keys. The window can be
resized: the picture is drawn again at the new size, keeping the centre and the radius. The status
bar shows the centre, radius, magnification, iteration limit, colouring, and the time of the last
picture; at its right end the point under the pointer.

Tk 8 on macOS numbers the right mouse button 2 and the middle one 3; the program asks Tk which
windowing system it runs on and binds the buttons accordingly.

After every picture the program prints how long it took and the view as command-line options, for
example `800x800 in 0.03 s; view: -x -0.75 -y 0.0 -r 1.5 -i 200`, so you can come back to a place
later.

### Options

| Option | Meaning | Default |
| --- | --- | --- |
| `-i`, `--iterations` | iteration limit per pixel (1 to 1,000,000) | 200 |
| `-x` | real part of the centre (within 4 of the origin) | -0.75 |
| `-y` | imaginary part of the centre | 0 |
| `-r`, `--radius` (also `-m`, `--magnification`) | half the shorter side of the view, $10^{-13}$ to 4; smaller zooms in, e.g. `3E-4` | 1.5 |
| `-wi`, `--width` / `-he`, `--height` | image size in pixels (at most 16384 per side, 40 million in all); give one for a square | a square of 90% of the screen height |
| `-s`, `--save` | save every image that is drawn | off |
| `-o`, `--out` | folder for saved images | `output` |
| `-nm`, `--noMulti` | render in the main process only (in a thread, so the window stays responsive) | off |
| `--workers N` | number of worker processes | one per CPU |
| `--seed` | seed of the random palettes, for repeatable colours | random |
| `--palette NAME\|FILE` | start palette: `random`, `fire`, `ice`, `rainbow`, `grey`, `sunset`, or a palette file saved with K | `random` |
| `--smooth` / `--no-smooth` | continuous colouring, or the bands of whole escape counts | smooth |
| `--render FILE.png` | draw one image of this view without a window, save it and exit | |

`-x`, `-y` and `-r` can be given separately. A negative value in scientific notation must be
written with `=`, e.g. `-x=-7.4e-1`, because argparse would read `-7.4e-1` as an option. Every
value is checked and a wrong one prints a message and exits with status 2.

## The mathematics

**Escape count.** A complex number $c$ is in the Mandelbrot set when the orbit
$z_0 = 0,\ z_{n+1} = z_n^2 + c$ stays bounded. As soon as $|z_n| > 2$ the orbit is certain to
diverge: for $|c| \le 2$, $|z_{n+1}| \ge |z_n|^2 - |c| > |z_n|(|z_n| - 1) > |z_n|$, and a point with
$|c| > 2$ already has $|z_1| > 2$. The escape count is the first $n$ with $|z_n| > 2$; a point
with no such $n$ up to the iteration limit is treated as inside the set (`INSIDE`, $-1$) and drawn
black. With $z = x + iy$ one step is

$$x' = x^2 - y^2 + \operatorname{Re} c, \qquad y' = 2xy + \operatorname{Im} c,$$

and the test $x'^2 + y'^2 > 4$ reuses the squares for the next step, so no square root is taken.

**Shortcuts for the inside.** Points of the main cardioid and of the period-2 disc never escape,
and they cover a large part of most views. With $q = (x - \tfrac14)^2 + y^2$ the cardioid is
$q\,(q + x - \tfrac14) \le \tfrac14 y^2$ (the image of $|w| \le 1$ under $w \mapsto w/2 - w^2/4$),
and the disc is $(x + 1)^2 + y^2 \le \tfrac1{16}$. These points are marked inside without iterating.
Other interior points are caught by Brent's cycle test: from step 48 on, every 8th step the orbit
is compared with its position at the last power-of-two step, and a point that has come back to
within $10^{-14}$ is on an attracting cycle and never escapes. Neither shortcut changes a count:
the tests compare the renderer with the plain loop on thousands of boundary points.

**Smooth counts.** Whole counts make bands. With `--smooth` (the default) a point keeps iterating to
$|z_n| > 256$ and gets the continuous value

$$\nu = n - \log_2 \ln |z_n| .$$

Each step squares $|z|$, so $\ln|z_{n+1}| \approx 2 \ln|z_n|$ and one more step subtracts exactly 1
from $\log_2 \ln |z|$: $\nu$ does not depend on the bailout radius and has no jumps between
neighbouring counts. It lies within a few steps of the whole count.

**The view.** A view is a centre $x_0 + iy_0$ and a radius $r$, half the shorter side of the
visible rectangle. For a $w \times h$ image the pixel spacing is $s = 2r / \min(w, h)$, and window
position $(p_x, p_y)$ is the point

$$c = x_0 + (p_x - \tfrac w2)\,s + i\,\bigl(y_0 - (p_y - \tfrac h2)\,s\bigr),$$

so the imaginary axis points up. Pixels are sampled at their centres $(p_x + \tfrac12, p_y + \tfrac12)$.
Zooming by $f$ about the pointer at $p$ keeps the point under it fixed: $r \to r/f$ and the centre
moves by $(p - \text{centre})(1 - 1/f)$. A click divides or multiplies $r$ by 10 around the clicked
point; a drag by $(d_x, d_y)$ pixels moves the centre by $(-d_x s, +d_y s)$; a box zoom centres on the
box and chooses $r$ so that the whole box fits. Radii stay between $10^{-13}$ and 4 (below that,
double precision cannot tell neighbouring pixels apart).

**Palettes.** A palette has 257 colours. Colour 0 is black and is kept for the inside. Colours
$1 \dots 256$ form a closed loop. The random palettes are cosines: channel $k$ (red, green, blue)
of colour $1 + j$ is

$$v_k(j) = 1 + \operatorname{round}\Bigl(127\,\bigl(1 + \cos(2\pi m_k\,j/256 + \varphi_k)\bigr)\Bigr), \qquad j = 0, \dots, 255,$$

with a random whole number of periods $m_k \in \{1, 2, 3\}$ and a random phase $\varphi_k$; `fire`,
`ice`, `rainbow`, `grey` and `sunset` are gradients through a few colour stops, closed into a loop.
Every channel lies in $1 \dots 255$, so an escaping point is never black. A whole count $n$ is drawn
with colour $1 + (n - 1) \bmod 256$; a smooth value $\nu$ mixes the two neighbouring colours,
$(1 - t)\,C_i + t\,C_{i+1}$ with $i + t = (\nu - 1) \bmod 256$, so the bands repeat every 256
iterations without a seam. A palette file is JSON, `{"format": "mandelbrot-palette", "colours":
[[r, g, b], ...]}` with 257 whole numbers from 0 to 255 per channel and a black first colour; the
program checks all of that, and the size of the file, before it uses one.

**Background drawing.** The picture is computed in a pool of worker processes that is created on the
first picture and kept for the session. First a quarter-size picture (1/16 of the work) is
computed and shown enlarged; meanwhile the image is cut into four bands per CPU core (rows through
the set are slow, so small bands balance the load) that the workers fill in. The window polls for
finished bands every 15 ms and paints them as they arrive, top to bottom or in any order. A new
view cancels the bands that have not started. While you drag, zoom or turn the wheel, the previous
picture is resampled to the new view and shown at once. All of this is in `render.py`, `preview.py`
and `gui.py`; workers receive only the view and their rows.

## Files

| File | Contents |
| --- | --- |
| `framework.py` | the command line (and `--render`), the entry point, save file names |
| `gui.py` | the Tk window: mouse and key bindings, menus, status bar, help, background drawing |
| `session.py` | the view, its history, zoom and pan rules, palette choice, status text (no GUI) |
| `render.py` | the view, the escape-count loops (whole and smooth), the NumPy renderer, background jobs, the worker pool (no GUI) |
| `palette.py` | random and preset palettes, mapping counts to colours, palette files (no GUI) |
| `preview.py` | moves the old picture to a new view for instant feedback |
| `mandelbrot.py` | the maths and colouring under one name: `import mandelbrot` gives `Mandelbrot` (the view class), `escape_time`, `escape_times`, `INSIDE`, `BAILOUT`, `Renderer`, the palette functions and more |
| `tests/` | pytest suite; `gui_check.py` and `gui_drive.py` drive the window for the GUI tests |

```python
import mandelbrot

view = mandelbrot.Mandelbrot(x=-0.7436, y=0.1318, radius=0.003, width=400, height=300, iterations=800)
counts = mandelbrot.escape_times(view)                    # int32, INSIDE (-1) for points that did not escape
image = mandelbrot.colorize(counts, mandelbrot.random_palette())   # height x width x 3 bytes
```

## Performance

NumPy escape counts of an 800 x 800 view in one process (CPU time on a shared 4-core machine, so
good for comparing, not for absolute numbers). The loop is the plain NumPy loop without the cycle
test; counts are identical:

| View | plain loop | with cycle test | smooth counts |
| --- | --- | --- | --- |
| whole set, 200 iterations | 106 ms | 111 ms | 156 ms |
| whole set, 2000 iterations | 221 ms | 180 ms | 238 ms |
| seahorse valley, radius 0.003, 1500 iterations | 1118 ms | 1283 ms | 1403 ms |
| around the period-3 bulb, radius 0.05, 3000 iterations | 15090 ms | 1101 ms | 1108 ms |

Views full of interior points that the cardioid test does not cover (here the period-3 bulb) gain
more than tenfold; views along the boundary pay about 15% for the cycle test. The window itself
stays responsive: the quarter-size first picture takes about a sixteenth of the full time and the
rest arrives band by band.

## Tests

```sh
.venv/bin/python -m pytest
```

The tests check escape counts of known points (0, -1, -2, 1/4, $\pm i$, -1.75 and others are
inside; 2 escapes at $n = 2$, 1 at $n = 3$, $0.5$ at $n = 5$), 300 random points against a loop over
Python complex numbers, the cardioid and disc tests, the NumPy renderer against the point loop
(exactly equal, also across four boundary regions with 2,000 to 3,000 iterations), smooth counts
(range, closeness, no jumps), the area of the set (about 1.5066) from a pixel count, the view
mapping, zooms about a point, drags and box zooms, the row bands, the single and multi-process
renderers and the background jobs (every band arrives once, the result equals the direct render,
cancelling drops what has not started), the palettes (range, no black, closed loops, presets,
smooth mixing, wrap-around indices, palette files and 11 kinds of broken files), the session
(history, limits, iterations, resizing, palettes), the instant preview, the command line (valid
and invalid options, `--help`, headless `--render`, importing without Tkinter) and the
`mandelbrot` module, and, with Tkinter and a display or `xvfb-run`, a scripted session with the
`fork`, `spawn` and `forkserver` start methods and a second one that drives the window with mouse
and key events (click, drag, rubber band, history, keys, wheel, resize).
