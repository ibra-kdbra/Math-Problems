# Chaos Equations

Random quadratic maps of the plane, iterated hundreds of thousands of times per frame while a time
parameter sweeps, drawn live with SFML as round, anti-aliased dots, with optional glow, a help panel,
mouse zoom and pan, picture saving and a text overlay that works with or without a system font. Each
equation fits in a six-letter code that can be saved and shared.

![The equation SJZOAH at t = -0.346, 3 px dots](screenshot.png)

## The mathematics

An equation is a pair of quadratic polynomials in $x$, $y$ and a parameter $t$:

$$
\begin{aligned}
x' &= a_1 x^2 + a_2 y^2 + a_3 t^2 + a_4 xy + a_5 xt + a_6 yt + a_7 x + a_8 y + a_9 t \\
y' &= b_1 x^2 + b_2 y^2 + b_3 t^2 + b_4 xy + b_5 xt + b_6 yt + b_7 x + b_8 y + b_9 t
\end{aligned}
$$

with every coefficient in $\{-1, 0, 1\}$: $3^{18} = 387\,420\,489$ equations.

For a fixed $t$ this is an ordinary quadratic map $F_t$ of the plane (the $t$ terms only change its linear
and constant coefficients, which the program folds in once per value of $t$). The program starts at
$(x_0, y_0) = (t, t)$ and draws the first 800 iterates

$$(x_n, y_n) = F_t(x_{n-1}, y_{n-1}), \qquad n = 1, \dots, 800,$$

iterate $n$ always in the same colour. An orbit whose $|x|$ or $|y|$ passes $10^6$ is considered gone.

Then $t$ moves on a little, from $-3$ to $3$. Each iterate $(x_n(t), y_n(t))$ is a polynomial in $t$ (of
degree up to $2^n$), so where the map is tame the coloured points glide along smooth curves, and the
fading trails draw those curves. Where $F_t$ is chaotic (like the Hénon map, it stretches and folds
the plane), nearby starting points separate like $e^{\lambda n}$ for a positive Lyapunov exponent
$\lambda$; the late iterates then jump about with the slightest change of $t$, and the points fill a
strange attractor that bends and folds as $t$ changes. For most pairs of an equation and a value of $t$
the orbit escapes to infinity (92% of them, in a sample of 2000 random equations and $t$ on a grid of
step 0.01), and the sweep skips quickly through such stretches.

### Adaptive time step

Every frame takes 500 sub-steps in $t$. After each sub-step the program measures $m$, the largest
distance in pixels that an iterate visible at both the previous and the current $t$ has moved. If the
last step $h$ moved it $m$ pixels, the step that would move it one pixel is $h \cdot 1/m$, so the next
step is

$$h' = \operatorname{clamp}\left(\min\left(\frac{h}{m},\; 1.05\,h\right),\; 10^{-7} s,\; 10^{-5} s\right)$$

where $s$ is the playback speed (0.1 with LShift, 10 with RShift). Playback slows down at once where
the picture changes quickly (chaos is shown at the smallest step) and speeds up again by at most 5% per
sub-step. While no iterate is on screen, $t$ jumps by $0.01\,s$ per sub-step. Holding Space plays $t$
backwards with exactly the same step sizes, so the reverse passes through the same frames. At the
base step a sweep takes $6/10^{-5} = 600\,000$ sub-steps, 20 seconds at 60 frames per second.

### Colours and trails

Iterate $n$ gets the hue $(h_0 + n\varphi) \bmod 1$ turns with $\varphi = (\sqrt5 - 1)/2$, the golden
ratio conjugate, and a random $h_0$ per equation: consecutive iterates always get clearly different
colours. The points are drawn into a persistent image that is faded every frame by multiplying it by
0.80 (short trails) or 0.96 (long trails) and subtracting one colour level, so that faint pixels really
reach black.

### The six-letter code

The 18 coefficients, $x'$ first, are read in groups of three $(c_0, c_1, c_2)$. Each group is the base-3
number $9(c_0+1) + 3(c_1+1) + (c_2+1)$, between 0 and 26, written as one character of
`_ABCDEFGHIJKLMNOPQRSTUVWXYZ`. All-zero coefficients give `MMMMMM`; codes are case-insensitive and must
have exactly six characters. For example `SJZOAH` is

$$x' = x^2 - y^2 - xt + x + y + t, \qquad y' = y^2 - t^2 - xy - xt - x + y + t,$$

and `MMPMMV` is the swap $x' = y$, $y' = x$.

## Build

Needs CMake 3.16+, a C++17 compiler, SFML 2.5 or 2.6 (graphics, window, system; tested with 2.6.1;
SFML 3 is not supported) and OpenGL. Fontconfig is optional and helps find a font for the on-screen
text; no font ships with the program, and without one the text is drawn with a built-in pixel font.

### Linux

```bash
sudo apt install cmake g++ libsfml-dev libgl1-mesa-dev libfontconfig-dev fonts-dejavu-core   # Ubuntu / Debian
cmake -S . -B build
cmake --build build
ctest --test-dir build --output-on-failure
```

(`libsfml-dev` is SFML 2.6 on Ubuntu 24.04. On Fedora: `dnf install cmake gcc-c++ SFML-devel
fontconfig-devel dejavu-sans-fonts`; on Arch: `pacman -S cmake sfml fontconfig ttf-dejavu`.)

### Windows

Visual Studio 2022 with "Desktop development with C++" (it includes CMake), in a developer prompt.
Pick one of these ways to get SFML 2.6.1:

* **Download SFML.** Unpack the "Visual C++ 17 (2022) - 64-bit" package of SFML 2.6.1 from
  sfml-dev.org to `C:\SFML-2.6.1`, then
  ```bat
  cmake -S . -B build -DSFML_DIR=C:/SFML-2.6.1/lib/cmake/SFML
  cmake --build build --config Release
  ctest --test-dir build -C Release --output-on-failure
  ```
  and copy `sfml-graphics-2.dll`, `sfml-window-2.dll` and `sfml-system-2.dll` from
  `C:\SFML-2.6.1\bin` next to `build\Release\ChaosEquations.exe`. With
  `-DSFML_STATIC_LIBRARIES=TRUE` the program links the static libraries of that package and needs no
  DLLs.
* **Build SFML with the program.** `-DCHAOS_FETCH_SFML=ON` downloads SFML 2.6.1 (a pinned tag) and
  builds it statically with the program, so there is nothing to install and no DLL to copy:
  ```bat
  cmake -S . -B build -DCHAOS_FETCH_SFML=ON
  cmake --build build --config Release
  ```
* **vcpkg.** Current vcpkg ships SFML 3, which this program does not support, so ask for 2.6.1 with
  a manifest `vcpkg.json` next to `CMakeLists.txt`:
  ```json
  { "name": "chaos-equations", "version": "3.0.0", "dependencies": ["sfml"],
    "overrides": [{ "name": "sfml", "version": "2.6.1" }] }
  ```
  run `vcpkg x-update-baseline --add-initial-baseline` once, then configure with
  `-DCMAKE_TOOLCHAIN_FILE=%VCPKG_ROOT%/scripts/buildsystems/vcpkg.cmake`.

MinGW-w64 works with `-G "MinGW Makefiles" -DCHAOS_FETCH_SFML=ON`; the program then links the C++
runtime statically. The code builds with `/W4` on MSVC. Text uses `C:\Windows\Fonts\arial.ttf` if no
other font is named by `CHAOS_FONT`.

### macOS

```bash
xcode-select --install          # compiler and tools
brew install cmake sfml@2       # SFML 2 is keg-only: tell CMake where it is
cmake -S . -B build -DSFML_DIR="$(brew --prefix sfml@2)/lib/cmake/SFML"
cmake --build build
ctest --test-dir build --output-on-failure
./build/ChaosEquations --scale 2   # on a Retina screen, see below
```

`-DCHAOS_FETCH_SFML=ON` builds SFML 2.6.1 from source instead (Xcode command line tools only). The
program uses the OpenGL framework, which Apple has deprecated but still ships. Text uses
`/System/Library/Fonts/Supplemental/Arial.ttf` (or `Arial Unicode`) if no font is named.

Only the Linux build (with the system SFML 2.6.1 and with `-DCHAOS_FETCH_SFML=ON`) is tested here; the
Windows and macOS steps follow SFML's documented layouts.

### Options of the build

| CMake option | Meaning |
| --- | --- |
| `CHAOS_PROGRAM=OFF` | build only the tested core (no SFML needed) |
| `CHAOS_TESTS=OFF` | skip the tests |
| `CHAOS_FETCH_SFML=ON` | download and build SFML 2.6.1 with the program |
| `CHAOS_SANITIZE=ON` | AddressSanitizer and UndefinedBehaviorSanitizer (GCC, Clang) |

## Run

```bash
./build/ChaosEquations                  # random equations, a new one after every sweep
./build/ChaosEquations SJZOAH           # this equation, in repeat mode
./build/ChaosEquations --seed 42 --time -0.5 --size 1600x900
./build/ChaosEquations --scale 2        # a high-resolution screen: twice as big dots and text
./build/ChaosEquations --bench          # time the simulation, no window
```

| Option | Meaning |
| --- | --- |
| `CODE` | six characters from `_` and `A`-`Z`: start with this equation in repeat mode |
| `--seed N` | seed for the random equations and colours (default: random) |
| `--time T` | start the sweep at $t = T$, between -3 and 3 (default -3) |
| `--size WxH` | window size, 200x150 to 8192x8192 (default 1280x720) |
| `--scale F` | size of dots and text, 0.5 to 4 (default 1, or the `CHAOS_SCALE` environment variable): use 2 on a high-resolution screen |
| `--fullscreen` | start in full screen |
| `--no-smooth` | square dots instead of round, anti-aliased ones |
| `--no-system-font` | always draw text with the built-in pixel font |
| `--bench [FRAMES]` | time FRAMES frames (default 120) of the simulation without a window and exit |
| `--help` | usage and controls |

Every value is checked; a wrong one prints a message and exits with status 2.

The text in the window (code, $t$, both equations, timings, messages, help) uses the font named by the
`CHAOS_FONT` environment variable, else the one fontconfig finds for DejaVu Sans or any sans-serif
TrueType font, else DejaVu or Arial at their usual paths. When no font is found (or with
`--no-system-font`) the text is drawn with the program's own 5 x 7 pixel font, with $x^2$ spelled
`x^2`, so the overlay, the code entry and the help always work.

## Controls

| Key | Action |
| --- | --- |
| `A` | Automatic mode: a new random equation after each sweep of $t$ |
| `R` | Repeat mode: sweep the same equation again |
| `N` | New random equation now |
| `C` | Center and zoom on the points (the middle 96% of them in $x$ and $y$) |
| `D` | Dot size: 1, 3 or 10 pixels (times `--scale`) |
| `O` | Round, anti-aliased dots or square dots (1 px dots are always square) |
| `B` | Glow: overlapping dots add their colours up instead of covering each other |
| `I` | Hide or show the first 100 iterates of every orbit (the transient) |
| `T` | Trails: short, long (default), permanent, none |
| `P` | Pause |
| `S` | Append the current code to `saved.txt` in the working directory |
| `L` | Type a code in the window (letters, `-` for `_`, Backspace), Enter loads it, Esc cancels |
| `X` | Save the picture as `chaos_<date>_<time>.png` |
| `F` | Full screen on or off |
| `H` | Show or hide the help panel (this list) |
| hold `Space` | Play $t$ backwards |
| hold `LShift` | Slower (x0.1) |
| hold `RShift` | Faster (x10) |
| mouse drag, wheel | Move and zoom the picture (about the pointer) |
| `Esc` | Quit |

The overlay shows the code, $t$, the equations, the frame rate and how long the simulation and the
drawing of the last frame took, and the number of dots.

![The help panel drawn with the built-in pixel font](screenshot-help.png)

## Graphics

The iterates of a frame are collected as dots (window position and iterate number) by the
simulation and drawn into the persistent canvas as GL points: with the default settings a 3 or
10 pixel dot is round with anti-aliased edges (`GL_POINT_SMOOTH`), blended by its alpha so that
the trails build up. `B` switches to additive blending with a much lower alpha, which makes dense
regions glow towards white. `--scale` multiplies dot sizes and text size for high-resolution
screens: SFML 2 does not report the scale factor of the screen, so you choose it (for example
`--scale 2` on a Retina or 4K screen where the text and the dots look too small).

## Performance

The simulation of a frame (500 values of $t$, 800 iterates each, in one thread) takes 0.3 to 1.3 ms
when the orbits escape quickly, as for most equations (`SJZOAH`: 15,000 dots), and 6 to 8 ms when
every orbit stays bounded and visible (`MMPMMV`, the swap: 400,000 dots per frame), measured with
`--bench` on a shared 4-core machine; that leaves most of a 16.7 ms frame for drawing. The time of
the simulation and of the drawing is shown in the overlay of the window. Drawing 400,000 points is
the work of the GPU: on a machine without one (software OpenGL under `xvfb`) a frame takes 50 to
200 ms, on a real GPU it is a fraction of a millisecond.

## Tests

```bash
ctest --test-dir build --output-on-failure
```

* `code_test`: `MMMMMM`, `______`, `ZZZZZZ` and `SJZOAH` against the formulas above; all $3^9$ patterns
  of $x'$ give distinct codes that decode back; 20,000 random maps round-trip; case-insensitivity and
  rejection of wrong lengths and characters; the equation text; `SJZOAH` and the swap `MMPMMV` evaluated
  by hand; the folded per-$t$ map against the full formula on 5,000 random points; uniform coefficients.
* `sweep_test`: the step rule $h' = h/m$ with its clamps and growth limit, bounds under 20,000 random
  measurements at three speeds, backward play mirroring forward play exactly, the skip while nothing is
  visible, the wrap at the ends of the sweep, and 600,000 sub-steps per sweep at the base step.
* `palette_test`: HSV to RGB for the primary and secondary colours, grey and black; 800 iterate colours
  with clearly different neighbours.
* `simulation_test`: the window mapping (inverse, zoom about a point, drag); the first iterates of a
  frame against the plain formula for five equations; every dot on screen with a valid index and
  every sample finite and below the escape limit, for six equations including ones that escape at
  once; the hidden transient; 400,000 dots for a bounded orbit; the step limits of one frame, speed and
  direction; the end of the sweep with and without a replacement equation; determinism; the overlay
  text.
* `options_test`: every option and 30 wrong command lines.
* `font_test`: the pixel font (well-formed, no duplicates, no two equal glyphs), the ASCII spelling
  of $x^2$, minus signs and primes, and that every character the overlay can print (3,000 random
  equations, all messages, the help) has a glyph.

The tests and a run of the program are clean under AddressSanitizer, LeakSanitizer and
UndefinedBehaviorSanitizer (`-DCHAOS_SANITIZE=ON`).

## Source

* [`src/quadratic_map.cpp`](src/quadratic_map.cpp): maps, evaluation, codes, equation text, random maps.
* [`src/time_sweep.cpp`](src/time_sweep.cpp): the sweep of $t$ and the adaptive step.
* [`src/simulation.cpp`](src/simulation.cpp): one frame of iterates and the window mapping (no graphics).
* [`src/palette.cpp`](src/palette.cpp): HSV colours of the iterates.
* [`src/options.hpp`](src/options.hpp), [`src/overlay_text.hpp`](src/overlay_text.hpp): the command line and the overlay text.
* [`src/pixel_font.hpp`](src/pixel_font.hpp): the built-in 5 x 7 font and the ASCII spelling.
* [`src/viewer.cpp`](src/viewer.cpp): the window, drawing, trails and keys.
* [`src/font_lookup.cpp`](src/font_lookup.cpp): finds a system font.

## Licence

MIT, like the rest of this repository.
