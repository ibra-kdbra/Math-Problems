# Equa Plot

An interactive plotter for functions of one variable. Type formulas such as `sin(x)/x`, `tan(x)` or
`x < 0 ? -x : x^2`, then pan and zoom with the mouse. The curves are resampled for every view, so
they stay smooth at any zoom level, and they break at poles, steps and domain edges instead of
being joined by false vertical lines.

![Equa Plot showing sin(x)/x, tan(x) and a piecewise function with their derivatives](imgs/equa_plot.png)

- **A small programming language for formulas.** Besides arithmetic and about 60 functions it has
  comparisons, logic, conditionals (`c ? a : b`, `if (c) a; else b;`, `switch`), several statements
  with variables and assignment (`a := 3; a*x + 1`), loops, and `sum`, `avg`, `min`, `max` and
  friends. Formulas are compiled to a register bytecode and simplified first, so they evaluate
  two to three times faster than a plain stack machine.
- **Parameters.** Name a value, such as `a` or `freq`, and drag its slider while the curve follows.
- Up to 8 functions, each with its own colour, visibility toggle and optional derivative overlay
  $f'(x)$. A formula can have several lines.
- Parse errors are shown under the formula with a caret at the offending column. The last valid
  formula stays on screen until the text compiles again.
- A formula is compiled only when its text or a parameter changes. It is sampled only when the formula,
  the visible range, the plot size or the detail setting changes.
- The x and y range can be typed in, **Fit** shows the bulk of the curves (poles do not count), and
  **Equal axes** makes circles round.
- Save the window as a PNG (`Ctrl+S`), export the plotted points as CSV (`Ctrl+E`), pick a light
  or dark theme, and adjust the line width, smoothing and sampling detail.
- Command line: formulas, `--file`, `-p name=value`, `--view`, `--screenshot FILE.png` (render one
  image and exit) and `--eval FORMULA X...` (print values, no window).

C++17, built on [Dear ImGui](https://github.com/ocornut/imgui) and
[ImPlot](https://github.com/epezent/implot), with GLFW and OpenGL 3.

![A parameterised curve and a Fourier sum in the light theme, with an error caret under a formula that does not compile](imgs/equa_plot_light.png)

## Build and run

Requirements: CMake 3.16 or newer, a C++17 compiler (tested with GCC 13 and Clang 18), OpenGL, and
GLFW 3.3 or newer (`sudo apt install cmake g++ libglfw3-dev libgl-dev`). If GLFW is not installed,
CMake fetches GLFW 3.4. Dear ImGui and ImPlot are downloaded by CMake's FetchContent at pinned
release tags on the first configure, which needs network access.

```shell
cmake -S . -B build
cmake --build build -j
./build/equa_plot                       # starts with sin(x)/x and tan(x)
./build/equa_plot "x^3 - 3*x" "1/x"     # your own formulas (up to 8)
```

The default build type is Release. The build uses `-Wall -Wextra -Wpedantic -Wshadow -Wconversion`
and compiles without warnings. To build only the OpenGL-free core, the tests and the benchmark,
which needs no network, OpenGL or display:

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

The code is portable C++17 on GLFW and OpenGL 3.3 core (a forward-compatible context is requested,
as macOS requires), but it is built and tested on Linux only.

### Command line

```
equa_plot [options] [formula ...]

  -h, --help                 show help and exit
      --version              show the version and exit
      --file FILE            read formulas from FILE (one per line, '#' starts a comment)
  -p, --param NAME=VALUE     define a parameter (up to 8; a slider in the window)
      --view X0 X1 Y0 Y1     visible range at start (default -10 10 -4 4)
      --derivative           start with the derivative overlays on
      --light                light colour theme
      --show-help            open the help window at start
      --size WxH             window size (default 1280x800)
      --screenshot FILE.png  draw one image, save it and exit
      --eval FORMULA [X ...] print the value of FORMULA at each X and exit (no window)
      --                     the rest are formulas, even if they start with '-'
```

```shell
./build/equa_plot -p a=2 -p b=0.5 "a*sin(b*x)"
./build/equa_plot "s := 0; for (k := 1; k <= 9; k += 2) s += sin(k*x)/k; s" --view -8 8 -2 2
./build/equa_plot --eval "sum(1, 2, x)" 0 0.5 10      # f(0) = 3, f(0.5) = 3.5, f(10) = 13
./build/equa_plot --screenshot out.png --light "sinc(x)" "cos(x)"
```

Bad arguments are reported with the reason and the usage text, and the exit status is 2. A formula
file is limited to 64 KiB, 8 formulas and 4096 bytes per formula.

### Window controls

| Control | Effect |
|---|---|
| Formula box | f(x) in terms of `x`; recompiled whenever the text changes. Enter confirms, `Ctrl+Enter` starts a new line |
| Colour square, tick box, `x` | pick the curve colour, show or hide the function, remove it |
| `f'(x)` | overlay the numerical derivative |
| `+ Add function` (`Ctrl+N`) | add another formula (up to 8) |
| Parameters | name and value; drag to change, `Ctrl+click` to type a value |
| x min / x max / y min / y max | type an exact visible range; the boxes follow the plot while you pan and zoom |
| Reset view (`R`), Fit (`F`) | back to $x \in [-10, 10]$, $y \in [-4, 4]$; or show the bulk of the curves |
| Equal axes | the same number of pixels per unit on both axes |
| Save PNG (`Ctrl+S`), Export CSV (`Ctrl+E`) | write `equa_plot-001.png` or `equa_plot-001.csv` (the next free number) in the current folder |
| Appearance and quality | sampling detail (0.5 to 4 samples per pixel), line width, smooth lines, crosshair, light theme (`T`) |
| Help (`F1`) | mouse and key reference and the formula language |
| Left-drag on the plot | pan |
| Scroll wheel | zoom around the cursor; over an axis, zoom only that axis |
| Right-drag | zoom into the dragged box |
| Double-click | fit the axes to the curves (ImPlot's own fit; **Fit** ignores poles) |
| Right-click | ImPlot context menu (axis options, legend, grid) |
| Click a legend entry | hide or show that curve |

`Tab` moves between the controls and `Space` or `Enter` activates them. The window follows the
display scale of the monitor.

## Formula language

A formula is a program in the variable `x`. The value of its last statement is $f(x)$.

| | |
|---|---|
| Numbers, constants | `2`, `.5`, `1e-3`; `pi`, `e`, `inf`, `nan`, `true`, `false` |
| Variable | `x`, and the parameters, which behave like constants |
| Arithmetic | `+ - * /`, `%` (floored modulo: `-7 % 3 = 2`), `^` or `**` (power) |
| Comparisons | `< <= > >= == != ` (also `=` and `<>`); the value is 1 or 0 |
| Logic | `and or not xor nand nor xnor`, also `& && \| \|\| !`; `and` and `or` stop early |
| Conditionals | `c ? a : b`, `if(c, a, b)`, `if (c) a; else b;`, `switch { case c: a; default: b; }` |
| Statements | separated by `;`; `a := 3`, `var a := 3`, `a += 1` (also `-= *= /= %=`); blocks `{ ... }` |
| Loops | `for (var i := 0; i < 10; i += 1) body`, `while (c) body` |
| Functions | below |

Precedence, from loosest to tightest: assignment, `?:`, `or`, `and`, `not`, comparison, `+ -`,
`* / %`, unary sign, `^`. `^` is right associative ($2^{3^2} = 2^9 = 512$). A leading minus binds
more loosely than `^`, so `-x^2` means $-(x^2)$, while `2^-x` is accepted and means $2^{-x}$.
Comparisons do not chain: write `0 < x and x < 1`. Products need `*` (`2*x`, not `2x`).

**Truth.** A condition is true when it is neither 0 nor NaN, so a domain error never counts as true:
`sqrt(x) > 0` is 0 for $x < 0$. Comparisons and logic give exactly 1 or 0.

**Conditionals without an else** give NaN when the condition is false, which leaves a gap in the
curve: `if (x > 0) log(x);` is drawn only for positive $x$. `switch` takes the first case whose
condition is true, then `default`, then NaN.

**Variables.** `a := 3` declares `a` in the current block when it does not exist and assigns
otherwise; `var a := 3` always declares (in a nested block it hides an outer `a`). A variable that is
declared but not set is 0. Assignment is an expression: `a := b := 4`. `x`, the constants, the
functions and the parameters cannot be assigned.

**Loops** run at most 2000 passes per value; a formula that needs more gives NaN. A loop has the value
of its last pass, NaN if it never ran. Loops make Fourier sums, iterations and series possible:

```
s := 0; for (var k := 1; k <= 9; k += 2) s += sin(k*x)/k; s     # square-wave partial sum
g := x; for (var i := 0; i < 20; i += 1) g := (g + x/g)/2; g    # Newton iteration for sqrt(x)
```

**Domain errors** follow IEEE 754: `sqrt(-1)` and `0/0` are NaN, `log(0)` is $-\infty$ and `1/0` is
$+\infty$. The sampler uses these values to find gaps.

### Functions

| Group | Functions |
|---|---|
| Trigonometry | `sin cos tan cot sec csc sinc asin acos atan atan2(y, x) sinh cosh tanh asinh acosh atanh` |
| Angles | `deg2rad rad2deg deg2grad grad2deg` |
| Exponential | `exp expm1 log ln log10 log2 log1p logn(v, b) sqrt cbrt root(v, n) nroot pow(a, b) hypot(a, b)` |
| Rounding | `floor ceil round trunc frac roundn(v, digits) mod(a, b)` |
| Signs and ranges | `abs sign sgn clamp(lo, v, hi) iclamp(lo, v, hi) inrange(lo, v, hi)`; `clamp` is the median of its arguments, so `clamp(v, lo, hi)` gives the same value |
| Special | `erf erfc ncdf gamma lgamma` |
| Comparison | `equal(a, b)` (agreement to 9 digits), `not_equal(a, b)` |
| Several arguments | `sum avg min max mul prod sumsq median mand mor` take 1 to 32 arguments; `mand` and `mor` are "all" and "any" of the truth of the arguments |

`min`, `max` and `median` give NaN if any argument is NaN, so a domain error is not hidden.
`log` is the natural logarithm. `x^2` and `x^3` are multiplied out, which is exact for squares.
`clamp(-1.0, sin(2*pi*x) + cos(x/2*pi), +1.0)` works as written.

## How it works

### Formulas: from text to bytecode

1. **Tokenizer and parser.** Recursive descent, with the grammar given at the top of
   `src/expression.cpp`, builds a syntax tree. Nesting is limited to 256 levels and a formula to
   4096 bytes, so hostile input is an error and not a stack overflow.
2. **Simplifier.** Constant folding (`2*3 + 4*5` becomes 26, `sin(pi/2)` becomes 1), conditionals
   with a constant condition, `x*1`, `x + 0`, `x^1`, `--x`, `x^2` to a square and `x^3` to a cube.
   Identities that are not exact for NaN and infinity, such as `x*0`, are not applied.
3. **Code generator.** The tree becomes register bytecode: each instruction names a destination and up
   to three operand registers in a frame of doubles (x, user variables, temporaries and constants).
   `and`, `or`, conditionals and loops use jumps. A value is computed straight into the variable it
   is assigned to, and a variable read before a later operand assigns it is copied first.
4. **Evaluator.** One loop with a `switch` over the instructions. The frame lives on the stack and is not
   cleared, so an evaluation does no allocation. Programs without jumps can also be run
   **blockwise** (`evaluate_many`): every instruction runs over 16 values before the next one,
   which the sampler uses for its initial grid.

Errors carry the byte position and a message in plain words, for example "missing operator before
'x' (write products with '*', e.g. 2*x; separate statements with ';')".
`Expression::disassemble()` prints the bytecode; `t0`, `t1` are temporaries and `#3` is the constant 3.
The program for `x^3 - 3*x + 1` is five instructions, and `x > 0 ? sqrt(x) : 0` has a jump on each branch:

```
0: cube t0, x            0: gt t1, x, #0
1: mul t1, #3, x         1: jmpfalse t1, 4
2: sub t0, t0, t1        2: call1 t0, x
3: add t0, t0, #1        3: jmp 5
4: ret t0                4: move t0, #0
                         5: ret t0
```

### Sampling: from $f$ to polylines

The sampler (`src/sampling.cpp`) does not use OpenGL. It takes $f$, the visible window
$[x_{\min}, x_{\max}] \times [y_{\min}, y_{\max}]$ and the plot size $W \times H$ in pixels, and
returns a list of polylines.

1. **Grid tied to pixels.** $N = \lceil W s \rceil$ intervals, where $s$ is the number of samples
   per pixel (default 1, the **Detail** slider), and $x_i = x_{\min} + i\,(x_{\max}-x_{\min})/N$. Each
   $x_i$ is computed from its index, so rounding errors do not accumulate. The spacing in plot units
   grows and shrinks with the visible range. Zooming into a window 0.01 wide still gives one sample
   per pixel.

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
   `1/x` and `gamma(x)` and the steps of `floor(x)`, `sign(x)` and `x < 0 ? a : b` are found this way. If both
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
NaN as a gap, with anti-aliased lines.

### Derivative overlay

$f'(x)$ is approximated by the central difference

$$f'(x) \approx \frac{f(x+h) - f(x-h)}{2h}, \qquad h = \varepsilon^{1/3} \max(1, |x|),$$

where $\varepsilon = 2^{-52}$. The truncation error is about $f'''(x)\,h^2/6$ and the rounding
error about $\varepsilon |f| / h$. Taking $h \propto \varepsilon^{1/3}$ balances them at roughly
$10^{-11}$ relative. At a kink of $f$, such as `abs(x)` at 0, the difference quotient is a steep
but continuous ramp about $2h$ wide. Derivative curves are therefore sampled with a jump
resolution of $4h$: a change that is still large at that width counts as a jump. Then $f'$ shows a
gap at the kink instead of a vertical line.

### Fit

**Fit** (and the `F` key) chooses $y$ from the plotted points inside the visible $x$ range: the
lowest and highest 2 % do not count, and the rest is widened by 8 % of its height on each side.
A pole such as $\tan(\pi/2)$ therefore does not blow the range up to $10^{16}$. A flat curve gets
$\pm\max(1, 10\,\%)$ around its value.

### Files

PNG export uses a small encoder (`src/png.cpp`): per row the filter None, Sub or Up with the smallest
sum of absolute values, then LZ77 and the fixed Huffman code of DEFLATE (RFC 1951) inside a zlib
stream (RFC 1950), with CRC-32 and Adler-32. CSV (`src/export.cpp`) has the header `series,piece,x,y`
and one row per plotted point with 17 significant digits; a label that starts with `=`, `+`, `-` or
`@` gets a leading apostrophe so that a spreadsheet does not run it as a formula. Both are written to a
temporary file that is renamed into place, never over an existing numbered file.

## Performance

`equaplot_bench` (built with the tests) times the evaluator and the sampler in CPU seconds. Evaluations
per second for a 1000 pixel wide plot, GCC 13 `-O2`, one core of a busy machine; "stack machine" is
a postfix evaluator with a zero-initialised 64-value stack:

| formula | stack machine | bytecode | sampler, pointwise | sampler, blockwise |
|---|---:|---:|---:|---:|
| `sin(x)/x` | $2.6 \cdot 10^7$ | $6.6 \cdot 10^7$ | $2.9 \cdot 10^7$ | $3.3 \cdot 10^7$ |
| `x^3 - 3*x + 1` | $1.9 \cdot 10^7$ | $5.9 \cdot 10^7$ | $3.8 \cdot 10^7$ | $4.9 \cdot 10^7$ |
| `clamp(-1, sin(2*pi*x) + cos(x/2*pi), 1)` | $1.4 \cdot 10^7$ | $2.5 \cdot 10^7$ | $1.6 \cdot 10^7$ | $1.8 \cdot 10^7$ |
| `exp(-x^2/2)*cos(3*x) + 0.5*sin(7*x)` | $1.0 \cdot 10^7$ | $1.8 \cdot 10^7$ | $1.2 \cdot 10^7$ | $1.4 \cdot 10^7$ |
| `sqrt(abs(x))*sin(10*x) + 2*x^2 - x/3` | $1.4 \cdot 10^7$ | $2.5 \cdot 10^7$ | $1.7 \cdot 10^7$ | $2.2 \cdot 10^7$ |

Arithmetic-heavy formulas gain most (three times); formulas dominated by `sin`, `cos` and `exp` are
limited by the C library. The sampler column counts all function evaluations it makes for one plot,
including the refinement and the searches near discontinuities, which are always pointwise.

## Test

```shell
ctest --test-dir build --output-on-failure
./build/equaplot_bench 1          # throughput, 1 second per case
```

The tests are plain C++ with a 75-line harness in `tests/check.hpp`, so they need no download.
They run headless:

- **expression**: precedence and associativity, every function of the first group against `<cmath>`,
  `clamp` in both argument orders, IEEE 754 domain errors, error messages with exact positions
  (`sin(` reports "ends too early" at column 5, `2x` a missing operator at column 2), and nesting
  deeper than the limit giving an error and not a crash.
- **language**: every comparison, logic operator and truth table; precedence of the new operators;
  short-circuit evaluation; the ternary operator, `if` in function and statement form with else-if
  chains, `switch`; statements, variables, scopes, compound assignment; `for` and `while` loops and
  their iteration limit (2000 passes pass, 2001 give NaN); the variadic and additional functions
  against reference values; parameters; the simplifier (instruction counts, and that unsafe
  identities are kept); about 40 error cases with exact columns; programs against plain C++
  reference code; a differential test of 1500 random formulas with and without the simplifier, and
  of 400 random formulas blockwise against pointwise evaluation; 40,000 random strings and token
  soups that must never crash; size limits.
- **sampling** (19 cases):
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
  - Blockwise grid evaluation gives identical curves.
- **tools**: CRC-32 and Adler-32 against known values; PNG round trips through a decoder written for
  the test (gradients, noise, patterns, a flat 1280 x 800 image); CSV quoting, apostrophes and
  exact number round trips; atomic writes and numbered file names; every command line option and error;
  formula files (comments, limits, NUL bytes); `--eval` output and error caret; the robust fit.

An ASan + UBSan build passes the same tests:

```shell
cmake -S . -B build-asan -DEQUAPLOT_BUILD_APP=OFF -DCMAKE_BUILD_TYPE=Debug \
      -DCMAKE_CXX_FLAGS="-fsanitize=address,undefined"
cmake --build build-asan -j && ctest --test-dir build-asan
```

## Layout

```
CMakeLists.txt        build: core library, tests, benchmark, application
src/expression.*      formula language: tokenizer, parser, simplifier, bytecode, evaluator
src/sampling.*        grid, domain-edge and jump search, refinement, clipping, central difference
src/view.*            robust vertical range for Fit
src/cli.*             command line, formula files, --eval
src/export.*          CSV text, atomic file writes, numbered file names
src/png.*             PNG encoder
src/main.cpp          window, ImGui panel, ImPlot plot, caching
tests/                unit tests, the minimal harness and the benchmark
imgs/                 screenshots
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
  2nd ed., 2006, sections 2.4-2.5, 4.4 and 8.6. Recursive-descent parsing, syntax-directed translation and
  code generation for a register machine.
- IEEE 754-2019, *Standard for Floating-Point Arithmetic*. NaN and infinity semantics.
- P. Deutsch, "DEFLATE Compressed Data Format Specification 1.3", RFC 1951, and "ZLIB Compressed Data
  Format Specification 3.3", RFC 1950, 1996; *PNG Specification, Third Edition*, W3C, 2025.
- M. Okabe, K. Ito, *Color Universal Design*, 2008. The default curve colours.
- Libraries fetched at build time: Dear ImGui and ImPlot (MIT) for the interface, GLFW (zlib) for
  windows and input.
