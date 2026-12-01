# Equation differentiator & article generator

## Description & Purpose

The program reads a formula in one variable, builds its expression tree, differentiates it symbolically
(with simplification after every step) and writes the results as a LaTeX article: the successive
derivatives, the Taylor expansion at a point and the tangent line at that point, with a pgfplots graph.

## Requirements

* `g++` with C++20 support and `make`.
* Optional: [graphviz](https://graphviz.org/) (`dot`) for the pictures of the expression tree in the log.
  Without it the log simply has no pictures.
* Optional: TeX Live with `pgfplots` to turn the article into a PDF
  (`apt install texlive-latex-base texlive-latex-recommended texlive-pictures`).

`make install-deps` installs graphviz and these TeX Live packages with apt.

## Building and testing

```sh
make                 # release build (-O2): build/release/differentiator
make BUILD=debug     # -O0 with AddressSanitizer/UBSan and strict warnings: build/debug/differentiator
make test            # builds the tests with BUILD=debug and runs them
make clean           # removes build/
```

Objects go to `build/<release|debug>/obj/` and track their headers, so `make` after an edit rebuilds only
what changed.

## Running

```sh
make run ARGS="simple.math"          # same as: cd build && ./release/differentiator simple.math
make run ARGS="trig.math -D3 -S4 -P1"
```

`make run` copies the files from `assets/` into `build/` and runs the program there, so the input file
name is relative to `build/` and the outputs are written there.

### Input syntax

The first line of the input file (default `simple.math`) holds one expression:

| Element | Syntax |
| --- | --- |
| numbers | `2`, `0.5`, `.5`, `1e-3` |
| variable | `x`; any other single letter (`a`, `y`, ...) is a constant with respect to `x` and evaluates to 0 in the series and tangent |
| operators | `+ - * / ^`, with the usual precedence; `^` is right associative (`2^3^2` = 2^9 = 512) |
| unary minus | `-x`, `2*-x`, `2^-x`; `-x^2` means `-(x^2)` |
| functions | `sin(...)`, `cos(...)` (radians), `ln(...)` |
| brackets | `( ... )` |

Example inputs: [`assets/simple.math`](assets/simple.math) contains `(x - 3)^2 * (7 - x) + x^2` and
[`assets/trig.math`](assets/trig.math) contains `sin(x) + cos(x^2) / 3`.

Unknown names and syntax errors are reported with the column, and the program exits with status 1:

```text
Error: expected ')' at column 6.
  sin(x
       ^
```

### Command-line flags

The value is written directly after the flag, without a space (`-D3`, not `-D 3`).

| Flag | Meaning | Default |
| --- | --- | --- |
| `-D<n>` | highest order of the derivatives written to the article | `2` |
| `-S<n>` | order of the Taylor expansion (at most 20) | `5` |
| `-P<x>` | point of the Taylor expansion and of the tangent | `0` |
| `-I<n>` | log threshold: 0 logs everything, 5 only errors | `1` |
| `-O`, `--owl` | print ten owls | |
| `-h`, `--help` | list the flags and exit | |

### Outputs

All in the working directory (`build/` with `make run`):

* `main.tex`: the article. Compile it with `pdflatex main.tex`.
* `program_log.html`: the log, including pictures of the expression tree when graphviz is installed.
* `temp.dot` and `log_assets/*.png`: the graphviz input and the tree pictures.

If the function or its derivative is not defined at the chosen point (for example `ln(x)` at 0), the
article says so instead of giving a series or a tangent, and the program still exits with status 0.

## Mathematics

Derivatives are computed on the expression tree with the rules

* (f ± g)' = f' ± g', (fg)' = f'g + fg', (f/g)' = (f'g - g'f) / g²
* sin(f)' = f' cos(f), cos(f)' = -f' sin(f), ln(f)' = f' / f
* the general power rule (f^g)' = f^(g-1) (g f' + f g' ln f), which covers x^n, a^x and x^x

After each step constant sub-expressions are folded and neutral operations (`x*1`, `x+0`, `x^1`, `0*x`, ...)
are removed. The Taylor expansion of order n at a is the sum of f^(k)(a) / k! (x - a)^k for k = 0..n, and the
tangent is y = f'(a)(x - a) + f(a) (a vertical line when f'(a) is infinite).

## Tests

`make test` runs five programs under AddressSanitizer and UBSan:

* `parser_test`: precedence, associativity, unary minus, brackets, error columns, and 5000 random inputs.
* `diff_test`: first and second derivatives against central finite differences, simplification that keeps
  the value, other variables, unknown function names.
* `tex_test`: TeX output that needs brackets or `\cdot`, and a round trip that evaluates the printed TeX of
  3000 random expressions and their derivatives.
* `article_test`: Taylor coefficients (`sin`, `cos`, `ln(1+x)`, `simple.math`, ...), the tangent statement at
  points outside the domain, and the article path.
* `file_test`: reading the input file, including a missing file.

## Origin and licence

This project is [Sigmarik/differentiator](https://github.com/Sigmarik/differentiator) by Ilya Kudryashov,
included under the MIT licence in [`LICENSE`](LICENSE). Local changes: the parser (unary minus, right
associative `^`, error positions), the TeX printer, the article's handling of undefined points, input file
reading, the `Makefile`, the tests and this README. The unused speech module was removed.
