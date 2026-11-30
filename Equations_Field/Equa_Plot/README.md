# Equa Plot

An interactive plotter for functions of one variable. Type formulas such as `sin(x)/x`, `tan(x)` or
`floor(x)`, then pan and zoom with the mouse. The curves are resampled for every view, so they stay
smooth at any zoom level, and they break at poles, steps and domain edges instead of being joined
by false vertical lines.

![Equa Plot showing sin(x)/x with its derivative, and tan(x)](imgs/equa_plot.png)

- Up to 8 functions, each with its own colour, visibility toggle and optional derivative overlay f'(x).
- Parse errors are shown under the formula with a caret at the offending column. The last valid
  formula stays on screen until the text compiles again.
- A formula is compiled only when its text changes. It is sampled only when the formula, the
  visible range or the plot size changes.
- The x and y range can be typed in, and they follow the plot while you pan and zoom.

C++17, built on [Dear ImGui](https://github.com/ocornut/imgui) and
[ImPlot](https://github.com/epezent/implot), with GLFW and OpenGL 3.

## How it works

### Formulas

The formula is parsed by recursive descent with this grammar (lowest precedence first):

```
sum      := product  { ("+" | "-") product }
product  := signed   { ("*" | "/" | "%") signed }
signed   := ("+" | "-") signed | power
power    := primary  [ ("^" | "**") signed ]
primary  := number | x | pi | e | name "(" sum { "," sum } ")" | "(" sum ")"
```

`^` is right associative ($2^{3^2} = 2^9 = 512$). A leading minus binds more loosely than `^`, so
`-x^2` means $-(x^2)$, while `2^-x` is still accepted and means $2^{-x}$. While it parses, the
parser emits a postfix (reverse Polish) program. For example, `1 + 2*x` becomes `1 2 x * +`.
Evaluating the program is one loop over the instructions with a fixed-size value stack. It never
allocates, so the hundreds of thousands of evaluations made while panning stay cheap.
The compiler rejects formulas that would need more than 64 stack slots or more than 64 levels of
nesting.

Domain errors follow IEEE 754: `sqrt(-1)` and `0/0` are NaN, `log(0)` is $-\infty$ and `1/0` is
$+\infty$. The sampler uses these values to find gaps.

**Why a hand-written parser rather than exprtk.** The single header of exprtk is about 46,000
lines. A program that only compiles `sin(x)/x` with it took 75 s to build with GCC 13 at `-O2`,
and this plotter would use a small part of its features. The parser here is about 500 lines and
compiles in about a second. It reports errors in plain words with an exact column ("missing
operator before 'x' (write products with '*', e.g. 2*x)"). Its grammar is documented above and
unit-tested, and it adds no dependency.

### Sampling: from $f$ to polylines

The sampler (`src/sampling.cpp`) does not use OpenGL. It takes $f$, the visible window
$[x_{\min}, x_{\max}] \times [y_{\min}, y_{\max}]$ and the plot size $W \times H$ in pixels, and
returns a list of polylines.

1. **Grid tied to pixels.** $N = \lceil W s \rceil$ intervals, where $s$ is the number of samples
   per pixel (default 1), and $x_i = x_{\min} + i\,(x_{\max}-x_{\min})/N$. Each $x_i$ is computed
   from its index, so rounding errors do not accumulate. The number of samples depends only on the
   pixel width, so the spacing in plot units grows and shrinks with the visible range. Zooming
   into a window 0.01 wide still gives one sample per pixel.

2. **Domain edges.** If $f(a)$ is finite and $f(b)$ is not, then $f$ leaves its domain inside
   $[a,b]$. This happens for `sqrt(x)` at 0, `asin(x)` at $\pm 1$ and `1/x` at exactly 0.
   Bisection on the test "is $f(m)$ finite?" narrows the boundary down to about 64 halvings, and
   the piece ends there. So `sqrt(x)` on $[-1, 1]$ starts at $x = 0$.

3. **Jumps.** If $f(a)$ and $f(b)$ are both finite but differ by more than a pixel, the interval is
   bisected and the half in which $f$ changes more is kept. For a continuous $f$ the change goes
   to zero with the width: $|f(b)-f(a)| \le L\,(b-a)$ when $f$ is Lipschitz, and more slowly near
   points such as $\sqrt[3]{x}$ at 0. The search therefore stops once the change is below the
   tolerance. Across a jump of height $J$, every bracket that contains it changes by at least
   about $J$. Across a pole the change grows without bound. In both cases the search ends with two
   neighbouring floating-point numbers, and the curve is split between them. The poles of `tan(x)`,
   `1/x` and `gamma(x)` and the steps of `floor(x)` and `sign(x)` are found this way. If both
   values of a bracket lie beyond the same edge of the view, the segment between them would be
   invisible, and the search stops.

4. **Smoothness.** On a continuous interval, $f$ is evaluated at the midpoint $m$. If $M = (m, f(m))$
   lies further than $\tau$ = 0.5 px from the chord $AB$, both halves are refined again, up to 10
   levels. The distance is measured in pixels:

   $$d = \frac{\left| (B - A) \times (M - A) \right|}{\lVert B - A \rVert}.$$

   Hidden parts are never refined. A budget of about 33 evaluations per grid point for refinement
   and 128 more for the searches keeps pathological input such as `sin(1/x)` fast.

5. **Guard band.** Each piece is clipped to $y \in [y_{\min}-h,\; y_{\max}+h]$, where
   $h = y_{\max}-y_{\min}$. A segment from $(x_0,y_0)$ to $(x_1,y_1)$ crosses the edge $y = c$ at
   $t = (c - y_0)/(y_1 - y_0)$, as in parametric (Liang-Barsky) clipping, and the piece ends
   exactly there. The visible geometry is unchanged. The renderer never receives values like
   $10^{16}$ next to a pole, which single-precision vertex maths would turn into missing or
   degenerate lines.

The pieces are handed to ImPlot as one array per function, with NaN between pieces. ImPlot draws
NaN as a gap.

### Derivative overlay

$f'(x)$ is approximated by the central difference

$$f'(x) \approx \frac{f(x+h) - f(x-h)}{2h}, \qquad h = \varepsilon^{1/3} \max(1, |x|),$$

where $\varepsilon = 2^{-52}$. The truncation error is about $f'''(x)\,h^2/6$ and the rounding
error about $\varepsilon |f| / h$. Taking $h \propto \varepsilon^{1/3}$ balances them at roughly
$10^{-11}$ relative. At a kink of $f$, such as `abs(x)` at 0, the difference quotient is a steep
but continuous ramp about $2h$ wide. Derivative curves are therefore sampled with a jump
resolution of $4h$: a change that is still large at that width counts as a jump. Then $f'$ shows a
gap at the kink instead of a vertical line.

## Build

Requirements: CMake 3.16 or newer, a C++17 compiler (tested with GCC 13 and Clang 18), OpenGL, and
GLFW 3.3 or newer (`sudo apt install libglfw3-dev`). If GLFW is not installed, CMake fetches GLFW
3.4. Dear ImGui and ImPlot are downloaded by CMake's FetchContent at pinned release tags on the
first configure, which needs network access. Conan is not needed.

```shell
cmake -S . -B build
cmake --build build -j
```

The default build type is Release. Pass `-DCMAKE_BUILD_TYPE=Debug` for a debug build. The build
uses `-Wall -Wextra -Wpedantic -Wshadow -Wconversion` and compiles without warnings.

To build only the OpenGL-free core and its tests, which needs no network, OpenGL or display:

```shell
cmake -S . -B build -DEQUAPLOT_BUILD_APP=OFF
cmake --build build -j
```

| Dependency | Version | Licence | Source |
|---|---|---|---|
| Dear ImGui | v1.93.0 | MIT | FetchContent, tag `v1.93.0` |
| ImPlot | v1.1 | MIT | FetchContent, tag `v1.1` |
| GLFW | 3.3 or newer | zlib | system package, or FetchContent tag `3.4` |
| OpenGL | 3.3 core | | system |

## Run

```shell
./build/equa_plot                       # starts with sin(x)/x and tan(x)
./build/equa_plot "x^3 - 3*x" "1/x"     # start with your own formulas (up to 8)
```

### Controls

| Control | Effect |
|---|---|
| Formula box | f(x) in terms of `x`; recompiled whenever the text changes |
| Colour square | pick the curve colour |
| Tick box next to the colour | show or hide the function |
| `x` button | remove the function |
| `f'(x)` | overlay the numerical derivative |
| `+ Add function` | add another formula (up to 8) |
| x min / x max / y min / y max | type an exact visible range; the boxes follow the plot while you pan and zoom |
| Reset view | back to $x \in [-10, 10]$, $y \in [-4, 4]$ |
| Left-drag on the plot | pan |
| Scroll wheel | zoom around the cursor; over an axis, zoom only that axis |
| Right-drag | zoom into the dragged box |
| Double-click | fit the axes to the curves |
| Right-click | ImPlot context menu (axis options, legend, grid) |
| Click a legend entry | hide or show that curve |

### Formula syntax

| | |
|---|---|
| Variable | `x` |
| Constants | `pi`, `e` |
| Operators | `+ - * /`, `%` (floored modulo: `-7 % 3 = 2`), `^` or `**` (power) |
| Functions of one argument | `sin cos tan cot sec csc asin acos atan sinh cosh tanh asinh acosh atanh exp log ln log10 log2 sqrt cbrt abs sign floor ceil round trunc erf gamma` |
| Functions of two arguments | `atan2(y, x)`, `pow(a, b)`, `min`, `max`, `mod(a, b)`, `hypot(a, b)` |
| Clamping | `clamp(lo, v, hi)`. This is the median of the three arguments, so the C++ order `clamp(v, lo, hi)` gives the same result |

`log` is the natural logarithm. Products must be written with `*` (`2*x`, not `2x`). The formula
of earlier versions, `clamp(-1.0, sin(2*pi*x) + cos(x/2*pi), +1.0)`, still works.

### Parameters

The sampling parameters are fields of `equaplot::SamplingOptions` in `src/sampling.hpp`:

| Field | Default | Meaning |
|---|---|---|
| `samples_per_pixel` | 1 | density of the initial grid |
| `tolerance_px` | 0.5 | maximum distance between the curve and the polyline, in pixels |
| `max_refinement_depth` | 10 | how often a grid interval may be halved for smoothness |
| `refinement_budget_per_point` | 32 | cap on refinement evaluations per grid point |
| `jump_resolution` | 0 | relative bracket width at which a steep rise counts as a jump; `kDerivativeJumpResolution` for derivatives |

## Test

```shell
ctest --test-dir build --output-on-failure
```

The tests are plain C++ with a 75-line harness in `tests/check.hpp`, so they need no download.
They run headless:

- **expression** (13 cases): precedence and associativity, every built-in function against
  `<cmath>`, `clamp` in both argument orders, IEEE 754 domain errors, and error messages with exact
  positions (`sin(` reports "ends too early" at column 5, `2x` reports a missing operator at
  column 2). Nesting 10,000 levels deep gives an error, not a crash.
- **sampling** (18 cases):
  - `sin(x)` is one piece through exact samples.
  - `tan(x)` on $[-5,5]$ gives five increasing pieces, with exactly one pole $\pm\pi/2$ or
    $\pm 3\pi/2$ in each gap.
  - `1/x` splits at 0, with and without a grid point at 0.
  - `sqrt(x)` on $[-1,1]$ starts at $x = 0$ within $10^{-12}$.
  - `sqrt(1-x^2)` ends at $\pm 1$.
  - `floor(x)` gives 8 flat pieces that start exactly at the integers.
  - `gamma(x)` splits at its 5 poles.
  - `cbrt(x)`, `atan(1000*x)` and `tanh(10^6*x)` are not split, because they are continuous.
  - A straight line gives exactly one point per pixel, with spacing (range)/N for ranges from 0.01
    to 2000.
  - In a window 0.01 wide, `sin(x)` stays within a pixel of the polyline.
  - Polyline accuracy is checked against 20,000 probes per curve, and the guard-band invariants
    are checked for every result.
  - The evaluation budget holds for `sin(1/x)`.
  - The central difference agrees with known derivatives to $10^{-9}$.
  - The derivative of `abs(x)` splits at 0 without a stub.

An ASan + UBSan build passes the same tests:

```shell
cmake -S . -B build-asan -DCMAKE_BUILD_TYPE=Debug -DCMAKE_CXX_FLAGS="-fsanitize=address,undefined"
cmake --build build-asan -j && ctest --test-dir build-asan
```

## Layout

```
CMakeLists.txt        build: core library, tests, application
src/expression.*      tokenizer, recursive-descent parser, postfix evaluator
src/sampling.*        grid, domain-edge and jump search, refinement, clipping, central difference
src/main.cpp          window, ImGui panel, ImPlot plot, caching
tests/                unit tests and the minimal harness
imgs/equa_plot.png    screenshot
```

## References

- R. Avitzur, O. Bachmann, N. Kajler, "From honest to intelligent plotting", *Proc. ISSAC '95*,
  ACM, 1995, pp. 32-41. Plotting near singularities and discontinuities.
- Y.-D. Liang, B. A. Barsky, "A new concept and method for line clipping", *ACM Transactions on
  Graphics* 3(1), 1984, pp. 1-22. Parametric clipping.
- W. H. Press, S. A. Teukolsky, W. T. Vetterling, B. P. Flannery, *Numerical Recipes*, 3rd ed.,
  Cambridge University Press, 2007, section 5.7 "Numerical Derivatives". Step size
  $h \sim \varepsilon^{1/3}$ for central differences.
- A. V. Aho, M. S. Lam, R. Sethi, J. D. Ullman, *Compilers: Principles, Techniques, and Tools*,
  2nd ed., 2006, sections 2.4-2.5 and 4.4. Recursive-descent parsing and postfix translation.
- IEEE 754-2019, *Standard for Floating-Point Arithmetic*. NaN and infinity semantics.
- M. Okabe, K. Ito, *Color Universal Design*, 2008. The default curve colours.
- Dear ImGui (Omar Cornut, MIT). The GLFW/OpenGL 3 setup follows its `example_glfw_opengl3`.
  ImPlot (Evan Pezent, MIT). GLFW (zlib licence).

## History

Earlier versions of this folder held code adapted from <https://github.com/elinx/immath>, which has
no licence. This implementation was written from scratch (see
[issue #14](https://github.com/ibra-kdbra/Math-Problems/issues/14)).
