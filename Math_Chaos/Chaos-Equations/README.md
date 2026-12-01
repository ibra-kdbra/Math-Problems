# Chaos Equations

Random quadratic maps of the plane, iterated hundreds of thousands of times per frame while a time
parameter sweeps, drawn live with SFML. Each equation fits in a six-letter code that can be saved and
shared.

![The equation SJZOAH at t = -0.354, long trails](screenshot.png)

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

Needs CMake 3.16+, a C++17 compiler, SFML 2.5 or 2.6 (graphics, window, system; tested with 2.6.1; SFML 3
is not supported) and OpenGL. Fontconfig is optional and helps find a font for the on-screen text; no font ships with the
program.

```bash
sudo apt install cmake g++ libsfml-dev libgl1-mesa-dev libfontconfig-dev fonts-dejavu-core   # Ubuntu / Debian
cmake -S . -B build
cmake --build build
```

`-DCHAOS_PROGRAM=OFF` builds only the tested core (no SFML needed); `-DCHAOS_TESTS=OFF` skips the tests.
Only Linux is tested; on other systems point CMake at SFML with `-DSFML_DIR=<SFML>/lib/cmake/SFML`.

## Run

```bash
./build/ChaosEquations                  # random equations, a new one after every sweep
./build/ChaosEquations SJZOAH           # this equation, in repeat mode
./build/ChaosEquations --seed 42 --time -0.5 --size 1600x900
```

| Option | Meaning |
| --- | --- |
| `CODE` | six characters from `_` and `A`-`Z`: start with this equation in repeat mode |
| `--seed N` | seed for the random equations and colours (default: random) |
| `--time T` | start the sweep at $t = T$, between -3 and 3 (default -3) |
| `--size WxH` | window size (default 1280x720) |
| `--help` | usage and controls |

The text in the window (code, $t$, both equations, messages) uses the font named by the `CHAOS_FONT`
environment variable, else the one fontconfig finds for DejaVu Sans or any sans-serif TrueType font,
else DejaVu or Arial at their usual paths. Without any font the program runs without text; the window
title still shows the code, and every new equation is printed on the console.

## Controls

| Key | Action |
| --- | --- |
| `A` | Automatic mode: a new random equation after each sweep of $t$ |
| `R` | Repeat mode: sweep the same equation again |
| `N` | New random equation now |
| `C` | Center and zoom on the points (the middle 96% of them in $x$ and $y$) |
| `D` | Dot size: 1, 3 or 10 pixels |
| `I` | Hide or show the first 100 iterates of every orbit (the transient) |
| `T` | Trails: short, long (default), permanent, none |
| `P` | Pause |
| `S` | Append the current code to `saved.txt` in the working directory |
| `L` | Type a code in the window (letters, `-` for `_`, Backspace), Enter loads it, Esc cancels |
| `H` | Show or hide the list of keys |
| hold `Space` | Play $t$ backwards |
| hold `LShift` | Slower (x0.1) |
| hold `RShift` | Faster (x10) |
| `Esc` | Quit |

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

The tests and a run of the program are clean under AddressSanitizer, LeakSanitizer and
UndefinedBehaviorSanitizer (`-DCMAKE_CXX_FLAGS="-fsanitize=address,undefined"`).

## Source

* [`src/quadratic_map.cpp`](src/quadratic_map.cpp): maps, evaluation, codes, equation text, random maps.
* [`src/time_sweep.cpp`](src/time_sweep.cpp): the sweep of $t$ and the adaptive step.
* [`src/palette.cpp`](src/palette.cpp): HSV colours of the iterates.
* [`src/viewer.cpp`](src/viewer.cpp): the window, drawing, trails and keys.
* [`src/font_lookup.cpp`](src/font_lookup.cpp): finds a system font.

## Licence

MIT, like the rest of this repository.
