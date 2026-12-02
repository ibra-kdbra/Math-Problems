# Mandelbrot Coloring

An SFML 3 window that draws the Mandelbrot set with `long double` arithmetic on every hardware
thread, tile by tile and progressively: a coarse picture appears in milliseconds and sharpens
while you look. Click to centre, drag to move, zoom with the wheel, pick one of six colour
schemes, supersample for smooth edges, and save the picture as PNG.

<p float="middle">
    <img src="imgs/full-view.png" width="300" alt="The whole set, smooth colours, 3x3 supersampling"/>
    <img src="imgs/seahorse-spiral.png" width="300" alt="Spirals in the seahorse valley at 1000x in the fire scheme"/>
</p>

<img src="imgs/colour-schemes.jpg" width="600" alt="One view in the six colour schemes: bands, smooth, rainbow, fire, ice, grey"/>

## The mathematics

A complex number $c$ belongs to the Mandelbrot set when the orbit of $0$ under

$$z_{n+1} = z_n^2 + c, \qquad z_0 = 0$$

stays bounded. If $|z_n| > 2$ for some $n$ then $|z_{n+1}| \ge |z_n|^2 - |c| > |z_n|$ and the orbit
grows without limit (for $|c| \le 2$; a point with $|c| > 2$ escapes at the first step), so the
radius 2 is a safe bailout. For each pixel the program computes the escape count

$$n(c) = \min\bigl(N,\ \min\{\, n \ge 1 : |z_n| > 2 \,\}\bigr),$$

testing $x^2 + y^2 > 4$ for $z = x + iy$ so that no square root is needed. $N$ is the iteration
limit (250 at the start). A point with $n(c) = N$ has not escaped and is drawn black.

**Shortcuts that change no answer.** Points of the main cardioid (the image of $|w| \le 1$ under
$w \mapsto w/2 - w^2/4$) and of the period-2 disc $|c + 1| \le \tfrac14$ never escape. With
$q = (x - \tfrac14)^2 + y^2$ they satisfy $q\,(q + x - \tfrac14) \le \tfrac14 y^2$ or
$(x + 1)^2 + y^2 \le \tfrac1{16}$, so they are marked inside without iterating. Other interior
points are recognised by Brent's cycle test: the orbit is compared with its position at the last
power-of-two step, and once it returns to within $10^{-17}$ it has settled on an attracting cycle
and never escapes. The tests compare the result with a plain loop on thousands of points,
including the boundary.

**Colouring.** The default scheme `bands` gives an escaping point the hue $H = n \bmod 360$
degrees, with saturation $S = 0.8$ and value $V = 1$, so the bands go once round the colour wheel
(red, yellow, green, cyan, blue, magenta) every 360 iterations. HSV is turned into RGB with the
closed form

$$f(k) = V - VS\,\max\bigl(0, \min(k',\, 4 - k',\, 1)\bigr), \quad k' = (k + H/60) \bmod 6,
\qquad (R, G, B) = \bigl(f(5), f(3), f(1)\bigr),$$

each channel scaled to 0-255 and rounded.

**Smooth colouring.** Neighbouring integer counts make visible bands. For a point that escapes,
the program continues to $|z_n| > 256$ and uses the continuous value

$$\nu = n - \log_2 \ln |z_n| .$$

Each step squares $|z|$, so $\ln|z_{n+1}| \approx 2 \ln|z_n|$ and one more step subtracts exactly 1
from $\log_2 \ln |z|$: $\nu$ does not depend on the bailout radius and has no jumps between
bands. It agrees with the integer count to within a few steps (on average to 0.1), so the default
`smooth` scheme uses the same hue $H = \nu \bmod 360$ as `bands` and looks like a continuous
version of it. `rainbow` turns the hue 8 degrees per step. `fire`, `ice` and `grey` are cyclic
gradients with a period of 64, 64 and 32 steps. Members of the set are black in every scheme.

**Supersampling.** With `A` (or `--samples N`) the last pass draws $N \times N$ samples on a
regular grid inside each pixel and averages their colours (in sRGB, as a plain mean), which
smooths the edges of the filaments at $N^2$ times the cost.

**The view.** The window shows a rectangle of the plane whose shorter side has length $s$, centred
on $c_0$; the first view has $c_0 = -0.5$ and $s = 2.5$. Window position $(p_x, p_y)$ of a
$w \times h$ window is the point

$$c = c_0 + \frac{s}{\min(w, h)}\Bigl(\bigl(p_x - \tfrac w2\bigr) + i\,\bigl(\tfrac h2 - p_y\bigr)\Bigr),$$

so the imaginary axis points up, a window of any shape works, and each pixel is sampled at its
centre.

**Tiles and threads.** A picture is drawn in up to three passes: one sample per $8 \times 8$
block (1/64 of the work, ready in a few milliseconds), then every pixel, then, if supersampling is
on, the supersampled pixels. Each pass is cut into $32 \times 32$ pixel tiles, ordered from the
centre of the window outwards, that the worker threads take one at a time: tiles through the black
interior take $N$ iterations per pixel while tiles outside finish quickly, and tiles of equal size
are shared out as the threads become free. Starting a new picture (a drag, a zoom, a key) cancels
the old one: tiles still waiting are dropped and tiles that finish late are ignored. While you
drag or zoom, the old picture is moved and scaled at once so the window never shows a gap.

## Requirements

- A C++17 compiler (GCC, Clang or MSVC) and CMake 3.25 or newer
- SFML 3.1.0 (graphics, window and system modules), downloaded and built by CMake
- On Linux, the libraries SFML builds against and, optionally, fontconfig and a monospace font for
  the overlay text. On Debian or Ubuntu:

  ```sh
  sudo apt install cmake g++ libx11-dev libxrandr-dev libxcursor-dev libxi-dev libudev-dev \
      libgl1-mesa-dev libfreetype-dev libharfbuzz-dev libfontconfig-dev fonts-dejavu-core
  ```

## Build, run and test

```sh
cmake -B build -DCMAKE_BUILD_TYPE=Release
cmake --build build                    # builds build/mandelbrot and the tests
cmake --build build --target run       # opens the window
ctest --test-dir build --output-on-failure
```

Pass `-DMANDELBROT_BUILD_TESTS=OFF` to skip the tests. `-DMANDELBROT_BUILD_APP=OFF` builds only the
tested core (no SFML, no display needed). `-DFETCHCONTENT_SOURCE_DIR_SFML=<checkout>` builds with a
local SFML checkout, without network.

### CMake presets

`CMakePresets.json` has configure, build and test presets with the same names:

| Preset | What it does |
| --- | --- |
| `default` | Release build in `build/default` |
| `debug` | Debug build |
| `sanitize` | Debug build with AddressSanitizer and UndefinedBehaviorSanitizer |
| `core` | tests only, no SFML (`-DMANDELBROT_BUILD_APP=OFF`) |
| `core-sanitize` | tests only, with the sanitizers: `cmake --preset core-sanitize && cmake --build --preset core-sanitize && ctest --preset core-sanitize` |
| `msvc` | Visual Studio 2022, x64, Release (Windows only) |

```sh
cmake --preset default && cmake --build --preset default && ctest --preset default
```

### Style and static analysis

```sh
cmake --build build --target format        # clang-format -i with .clang-format
cmake --build build --target format-check  # fails if a file is not formatted
cmake --build build --target tidy          # clang-tidy with .clang-tidy on the sources
```

The build itself runs with `-Wall -Wextra -Wpedantic -Wshadow` (`/W4` on MSVC) and has no
warnings; SFML is included as a system dependency so its headers are not checked.

### Windows

Install Visual Studio 2022 with the "Desktop development with C++" workload (it includes CMake and
Ninja), or any CMake 3.25 and a MinGW-w64 compiler. In a developer prompt:

```bat
cmake --preset msvc
cmake --build --preset msvc
ctest --preset msvc
build\msvc\Release\mandelbrot.exe
```

With MinGW: `cmake -B build -G "MinGW Makefiles" -DCMAKE_BUILD_TYPE=Release` and
`cmake --build build`. SFML is linked statically, so `mandelbrot.exe` runs without DLLs. On MSVC
`long double` is a plain 64-bit `double`, so the deepest zoom is about $2 \cdot 10^{-12}$ instead
of $10^{-15}$; the program computes the limit from the type, so nothing else changes.

### macOS

Install the command line tools and CMake (`xcode-select --install`, `brew install cmake`), then
`cmake --preset default`, `cmake --build --preset default` and `./build/default/mandelbrot`. SFML
links against the system frameworks and needs no other package. On Apple Silicon `long double` is
also 64 bits (same zoom limit as MSVC). The overlay uses Menlo from `/System/Library/Fonts`.

## Running

```sh
./build/mandelbrot                                   # the whole set
./build/mandelbrot --view -0.7436,0.1318,0.002 --iterations 1000 --colours fire
./build/mandelbrot --render seahorse.png --size 1600x1600 --samples 3 --view -0.7436,0.1318,0.002
./build/mandelbrot --bench                           # time the renderer, no window
```

| Option | Meaning |
| --- | --- |
| `-h`, `--help` | usage |
| `--size WxH` | window size, 100 to 8192 each (default 600x600); the window can be resized |
| `--view RE,IM,SPAN` | start view: centre and length of the shorter side (default -0.5,0,2.5) |
| `--iterations N` | iteration limit, 25 to 100000 (default 250) |
| `--colours NAME` | `bands`, `smooth` (default), `rainbow`, `fire`, `ice` or `grey` |
| `--samples N` | supersampling, 1 to 3 samples per pixel side |
| `--threads N` | worker threads, 1 to 256 (default: one per hardware thread) |
| `--fullscreen` | start fullscreen |
| `--no-system-font` | draw the overlay with the built-in pixel font |
| `--render FILE.png` | draw one picture with these settings, save it and exit; needs no window |
| `--bench` | time the renderer on three views and exit |

Every value is checked; a wrong one prints a message and exits with status 2.

## Controls

| Action                | Control                                                  |
| --------------------- | -------------------------------------------------------- |
| Centre on a point     | Left click                                               |
| Move the view         | Drag with the left button (the picture follows the pointer) |
| Zoom                  | Mouse wheel (1.2x per notch, the point under the cursor stays put) |
| Zoom in / out         | W (1.5x) / S (1.2x), about the centre                    |
| Pan                   | Arrow keys (1/25 of the view per press)                  |
| Iteration limit       | `[` / `]` (25 fewer / more, never below 25)              |
| Colour scheme         | C (Shift+C: backwards)                                   |
| Supersampling         | A (1x1, 2x2, 3x3 samples per pixel)                      |
| Save the picture      | P: `mandelbrot_<date>_<time>.png` in the working directory |
| Fullscreen            | F                                                        |
| Overlay / help        | O hides the overlay, H shows the list of keys            |
| Reset view and limit  | R                                                        |
| Quit                  | Esc or close the window                                  |

Zooming out stops at a view four times as wide as the first one; zooming in stops at a side of
$9000\,\varepsilon$ ($10^{-15}$ for 80-bit `long double`), where neighbouring pixels approach the
spacing of the numbers.

<img src="imgs/window-help.png" width="400" alt="The window with the overlay and the list of keys"/>

### The overlay and its font

The overlay shows the frame rate and the time of one pass of the event loop, the iteration limit,
the magnification, the colour scheme and supersampling, the centre of the view, and either the
progress of the picture being drawn or how long the last one took. Its text is drawn with a system
monospace font found at run time: the file named by the `MANDELBROT_FONT` environment variable;
else fontconfig's match for DejaVu Sans Mono, or for any monospace TrueType font; else DejaVu Sans
Mono, Liberation Mono, Menlo, Monaco, Courier New or Consolas at their usual paths. When no font is
found (or with `--no-system-font`) the program draws the overlay with its own 5 x 7 pixel font, so
it never needs a font file and never fails for want of one.

<img src="imgs/pixel-font.png" width="400" alt="The overlay in the built-in pixel font"/>

## Performance

Measured on a shared 4-core machine (so the numbers are only good for comparing; one thread,
600 x 600 pixels, `long double`, no supersampling, colours included):

| View (limit) | plain loop, no shortcuts | `bands` (1 thread) | `smooth` (1 thread) |
| --- | --- | --- | --- |
| whole set (250) | 122 ms | 41 ms | 68 ms |
| whole set (2000) | 805 ms | 75 ms | 99 ms |
| seahorse valley, side 0.002 (1000) | 160 ms | 171 ms | 225 ms |
| around the main cardioid, side 0.6 (1000) | 1620 ms | 7 ms | 7 ms |

The plain loop is the escape-time iteration without the cardioid and cycle tests; the pictures are
byte for byte the same. Views that cut across the boundary gain nothing from the shortcuts (the
cycle test costs about as much there as it saves); views with a lot of interior gain a factor of
10 to 200. Smooth colouring costs a few more iterations per escaping point. Threads divide the
time by their number on an idle machine.

`./build/mandelbrot --bench` prints such timings (best of three, wall clock) for 1 thread and all
threads. In the window, a coarse pass of the whole set takes a few milliseconds, so a drag or a zoom
is never more than a frame or two behind, and the loop of the window itself takes about 1 ms per
frame (shown in the overlay).

## Code

| File | Contents |
| --- | --- |
| `src/fractal.hpp` | escape count and smooth count of a point, pixel-to-plane mapping (no SFML) |
| `src/colour.hpp` | HSV conversion and the six colour schemes (no SFML) |
| `src/renderer.hpp` | tiles, passes, supersampling, the pool of worker threads, `render_image`, the moving of the old picture to a new view (no SFML) |
| `src/controls.hpp` | the view state and what zoom, pan, drag, centre, limit, colours and reset do to it (no SFML) |
| `src/options.hpp`, `src/overlay.hpp` | command-line parsing and checking; the text of the overlay (no SFML) |
| `src/font_lookup.cpp` | finds a system monospace font (fontconfig is optional) |
| `src/pixel_font.hpp` | the 5 x 7 pixel font, the fallback |
| `src/main.cpp` | the SFML window: events, texture updates, overlay drawing, PNG saving, `--render` and `--bench` |
| `tests/` | unit tests, run by `ctest` without a display |
| `CMakePresets.json`, `.clang-format`, `.clang-tidy` | presets and style |

The tests check escape counts of known points (0, -1, -2, 1/4, $i$, $-0.1 + 0.1i$ and $-1.75$ are
inside; 1 escapes after 3 steps, 2 after 2 and 3 after 1), 6,000 random and 3,000 boundary points
against a plain `std::complex` loop (so neither shortcut ever changes a count), the smooth count
(range, closeness to the integer count, continuity), every hue against the textbook chroma form of
the HSV conversion, the six colour schemes (inside black, periods, no jumps), the pixel mapping for
windows of any shape, the zoom, pan, drag and limit rules, that the tiles cover every pixel exactly
once, that the coarse pass fills 8 x 8 blocks with the colour of their centre, that supersampling is
the mean of its samples, that the threaded renderer equals a pixel-by-pixel loop with 1 to 8
threads, that cancelling and restarting delivers only the newest picture, that the moved picture
shifts and scales as it should, every command-line option (and 30 wrong ones), the overlay text
(the pixel font can draw every character of it), and the font lookup. They also run clean under
AddressSanitizer and UndefinedBehaviorSanitizer (`cmake --preset core-sanitize`).
