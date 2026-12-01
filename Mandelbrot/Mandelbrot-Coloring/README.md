# Mandelbrot Coloring

A 600 x 600 SFML 3 window that draws the Mandelbrot set with `long double` arithmetic on every
hardware thread and colours each escaping point by walking around the HSV colour wheel. Click to
centre, zoom with the wheel or keys, pan with the arrows and change the iteration limit while you
explore.

<p float="middle">
    <img src="imgs/full-view.png" width="300" alt="The whole set in the first view"/>
    <img src="imgs/seahorse-spiral.png" width="300" alt="Spirals in the seahorse valley at 1480x"/>
</p>

## The mathematics

A complex number $c$ belongs to the Mandelbrot set when the orbit of $0$ under

$$z_{n+1} = z_n^2 + c, \qquad z_0 = 0$$

stays bounded. If $|z_n| > 2$ for some $n$ then $|z_{n+1}| \ge |z_n|^2 - |c| > |z_n|$ and the orbit
grows without limit (for $|c| \le 2$; a point with $|c| > 2$ escapes at the first step), so the
radius 2 is a safe bailout. For each pixel the program computes the escape count

$$n(c) = \min\bigl(N,\ \min\{\, n \ge 1 : |z_n| > 2 \,\}\bigr),$$

testing $x^2 + y^2 > 4$ for $z = x + iy$ so that no square root is needed. $N$ is the iteration
limit (250 at the start). A point with $n(c) = N$ has not escaped and is drawn black.

**Colouring.** An escaping point gets the hue $H = n \bmod 360$ degrees, with saturation
$S = 0.8$ and value $V = 1$, so the bands go once round the colour wheel (red, yellow, green, cyan,
blue, magenta) every 360 iterations, and neighbouring counts differ by one degree of hue. HSV is
turned into RGB with the closed form

$$f(k) = V - VS\,\max\bigl(0, \min(k',\, 4 - k',\, 1)\bigr), \quad k' = (k + H/60) \bmod 6,
\qquad (R, G, B) = \bigl(f(5), f(3), f(1)\bigr),$$

each channel scaled to 0-255 and rounded.

**The view.** The window shows a square of side $s$ centred on $c_0$; the first view has
$c_0 = -0.5$ and $s = 2.5$. Window position $(p_x, p_y)$ is the point

$$c = c_0 + \frac{s}{600}\Bigl((p_x - 300) + i\,(300 - p_y)\Bigr),$$

so the imaginary axis points up, and each pixel is sampled at its centre.

**Threads.** With $k$ hardware threads (at least one), thread $j$ draws rows
$j, j + k, j + 2k, \dots$. Rows through the black interior take $N$ iterations per pixel while
rows outside finish quickly; interleaving gives every thread a similar share of both.

## Requirements

- A C++17 compiler (GCC, Clang or MSVC) and CMake 3.25 or newer
- SFML 3.1.0 (graphics, window and system modules), downloaded and built by CMake
- On Linux, the libraries SFML builds against. On Debian or Ubuntu:
  `sudo apt install libx11-dev libxrandr-dev libxcursor-dev libxi-dev libudev-dev libgl1-mesa-dev libfreetype-dev libharfbuzz-dev`

## Build, run and test

```sh
cmake -B build -DCMAKE_BUILD_TYPE=Release
cmake --build build                    # builds build/mandelbrot and the tests
cmake --build build --target run       # opens the window
ctest --test-dir build --output-on-failure
```

The overlay text is drawn from a small built-in 5 x 7 pixel font, so the program needs no font file
and `build/mandelbrot` runs from any folder. Pass `-DMANDELBROT_BUILD_TESTS=OFF` to skip the tests.

## Controls

| Action                | Control                                                  |
| --------------------- | -------------------------------------------------------- |
| Centre on a point     | Left click                                               |
| Zoom                  | Mouse wheel (1.2x per notch, the point under the cursor stays put) |
| Zoom in / out         | W (1.5x) / S (1.2x), about the centre                    |
| Pan                   | Arrow keys (1/25 of the view per press)                  |
| Iteration limit       | `[` / `]` (25 fewer / more, never below 25)              |
| Reset view and limit  | R                                                        |
| Quit                  | Esc or close the window                                  |

The overlay shows the frame rate, the iteration limit and the magnification relative to the first
view. Zooming out stops at a view four times as wide as the first one; zooming in stops at a side
of $10^{-15}$, where neighbouring pixels approach the spacing of `long double` numbers.

## Code

| File | Contents |
| --- | --- |
| `src/fractal.hpp` | escape count, HSV colouring, pixel-to-plane mapping and the threaded renderer (no SFML) |
| `src/controls.hpp` | the view state and what zoom, pan, centre, limit and reset do to it (no SFML) |
| `src/pixel_font.hpp` | the 5 x 7 pixel font and the overlay text (no SFML) |
| `src/main.cpp` | the SFML window: events, texture upload and the overlay |
| `tests/test_fractal.cpp` | unit tests, run by `ctest` without a display |

The tests check escape counts of known points (0, -1, -2, 1/4, $i$, $-0.1 + 0.1i$ and $-1.75$ are
inside; 1 escapes after 3 steps, 2 after 2 and 3 after 1) and of 200 sample points against a direct
`std::complex` loop, every hue against the textbook chroma form of the HSV conversion, the pixel
mapping, that the interleaved rows cover every row exactly once for 1 to 128 threads, that the
threaded renderer matches a pixel-by-pixel loop, the zoom, pan and limit rules, and that the font has
a well-formed glyph for every character the overlay prints.
