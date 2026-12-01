# Differentiator

A symbolic differentiator in C++20. It reads a formula in `x`, builds its expression tree,
differentiates and simplifies it, expands it in a Taylor series around a point, finds the tangent
there, and writes everything as a LaTeX article with a graph. When `pdflatex` is installed the
article is compiled to a PDF.

```text
$ ./build/release/differentiator assets/simple.math
f(x) = (7-x)*(x-3)^2+x^2
f^(1)(x) = 2*(7-x)*(x-3)-(x-3)^2+2*x
f^(2)(x) = 2*(10-2*x)-2*(x-3)+2
Taylor polynomial at 0: 63-51*x+14*x^2-x^3
Tangent at 0: y = -51*x+63
Wrote main.tex
Wrote main.pdf
```

## Requirements

* A C++20 compiler and GNU `make` (tested with GCC 13 and Clang 18; `make CXX=clang++` selects Clang).
* Optional: TeX Live with pgfplots to compile the article:
  `sudo apt install texlive-latex-base texlive-latex-recommended texlive-pictures`.
  Without `pdflatex` the program writes `main.tex` and says how to compile it.
* For `make test`: Python 3 with `venv` and network access, because the SymPy comparison installs
  SymPy into `build/venv` (`SKIP_SYMPY=1` leaves that part out).

## Build, run, test

```sh
make                              # release build (-O2): build/release/differentiator
make BUILD=debug                  # -O0 with AddressSanitizer and UBSan: build/debug/differentiator
make run ARGS="simple.math"       # copies assets/*.math into build/ and runs the release build there
make run ARGS="trig.math -D3 -S4 -P1"
make test                         # unit tests under ASan/UBSan, SymPy comparison, article compilation
make clean                        # removes build/
```

Objects go to `build/<release|debug|test>/obj/` and track their headers, so a second `make` only
rebuilds what changed. The build has no warnings with `-Wall -Wextra -Wpedantic -Wshadow` and more,
under GCC and Clang.

## Usage

```text
differentiator [options] [FILE]
```

The expression is the first line of `FILE` (default `simple.math`) that is neither blank nor a `#`
comment. A value may follow its flag directly (`-D3`) or as the next argument (`-D 3`).

| Option | Meaning | Default |
| --- | --- | --- |
| `-D<n>` | highest order of the derivatives written (0 to 20) | `2` |
| `-S<n>` | order of the Taylor expansion (0 to 20) | `5` |
| `-P<x>` | point of the Taylor expansion and of the tangent | `0` |
| `-e EXPR` | use `EXPR` instead of reading a file | |
| `-o DIR` | write `main.tex` (and `main.pdf`) into `DIR`, created if needed | current folder |
| `--no-pdf` | do not run `pdflatex` | |
| `--print` | print `f`, the derivatives, the Taylor coefficients and the tangent as plain text instead of writing the article | |
| `--dot FILE` | also write the expression tree in Graphviz format (`dot -Tpng FILE -o tree.png`) | |
| `-h`, `--help` | list the options | |

Exit status: 0 on success, 1 for an unreadable file, a syntax error or a failed `pdflatex` run, 2 for
a wrong option. Points where the function or its derivative is undefined are not errors: the article
says what happens there.

### Input syntax

| Element | Syntax |
| --- | --- |
| numbers | `2`, `0.5`, `.5`, `1e-3` (decimals are kept as exact fractions: `0.25` is 1/4) |
| variable | `x`; any other lower-case letter is a constant with respect to `x`, and counts as 0 where a number is needed (series, tangent, graph) |
| constants | `pi`, `e` |
| operators | `+ - * / ^` with the usual precedence; `^` is right associative (`2^3^2` = 2^9 = 512) |
| unary minus | `-x`, `2*-x`, `2^-x`; `-x^2` means -(x^2) |
| functions | `sin cos tan asin acos atan sinh cosh tanh exp ln sqrt`, written `sin(...)` |
| brackets | `( ... )` |

There is no implicit multiplication: write `2*x`, not `2x`. Errors are reported with their column,
for example

```text
Error: expected ')' at column 6.
  sin(x
       ^
```

The examples in `assets/`: `simple.math` holds `(x - 3)^2 * (7 - x) + x^2`, `trig.math`
`sin(x) + cos(x^2) / 3`, `power.math` `x^x` and `inverse.math` a mix of inverse and hyperbolic
functions.

### The article

`main.tex` (article class, amsmath, graphicx and pgfplots) contains:

1. the function as typed, and simplified when that changes it;
2. the derivatives f', f'', ... up to order `-D`, each simplified;
3. the Taylor polynomial of order `-S` at the point a, with the coefficients shown as fractions
   when they are fractions with small denominators and with six significant digits otherwise;
4. the tangent at a, or the reason there is none;
5. a graph of f, the Taylor polynomial and the tangent on [a - 3, a + 3].

Formulas wider than the page are scaled down to fit. Derivatives grow quickly with the order (each
product or quotient rule roughly doubles the size); once one has more than 4000 nodes the higher
orders are left out with a note.

## Mathematics

### Derivatives

The tree is differentiated recursively with

$$
(u \pm w)' = u' \pm w', \qquad (uw)' = u'w + uw', \qquad \left(\frac{u}{w}\right)' = \frac{u'w - uw'}{w^2},
$$

the chain rule $g(u)' = g'(u)\,u'$ with

| g(u) | g'(u) | g(u) | g'(u) |
| --- | --- | --- | --- |
| sin u | cos u | sinh u | cosh u |
| cos u | -sin u | cosh u | sinh u |
| tan u | 1 / cos² u | tanh u | 1 / cosh² u |
| asin u | 1 / √(1 - u²) | exp u | exp u |
| acos u | -1 / √(1 - u²) | ln u | 1 / u |
| atan u | 1 / (1 + u²) | √u | 1 / (2√u) |

and three cases for powers: $(u^c)' = c\,u^{c-1}u'$ when the exponent does not contain $x$,
$(c^w)' = c^w \ln c \; w'$ when the base does not, and otherwise the general rule

$$
(u^w)' = u^{w-1}\left(w\,u' + u\,w'\ln u\right).
$$

Keeping the first case separate matters: $(x-3)^2$ has the derivative $2(x-3)$ everywhere, while the
general rule would bring in $\ln(x-3)$, undefined for $x < 3$.

### Simplification

After every differentiation the tree is simplified bottom-up:

* numbers are exact fractions while numerator and denominator fit in 64 bits, so constants fold
  without rounding (`1/3 - 1` is `-2/3`);
* sums are flattened into terms $c_i t_i$ with numeric coefficients; equal terms are merged
  ($x + x + 2x = 4x$, $x - x = 0$), zero terms dropped, and a positive term is put first;
* products are flattened into a coefficient and factors $b_j^{e_j}$ above and below the fraction
  bar; equal bases add their exponents ($x \cdot x^2 = x^3$), bases above and below cancel
  ($x^3/x = x^2$), whole-number powers of products are distributed ($(2x)^3 = 8x^3$), and the
  factors are put in a fixed order so that $xy$ and $yx$ are recognised as the same term;
* $u^0 = 1$, $u^1 = u$, $1^u = 1$, $(u^a)^n = u^{an}$ for a whole number $n$, $\ln(e^u) = u$, and
  a function of a number is evaluated when the result is a whole number ($\cos 0 = 1$,
  $\sqrt 4 = 2$, but $\sqrt 2$ stays).

Wherever the original expression has a finite value the simplified one has the same value; the
reverse can fail at isolated points ($0 \cdot \ln x$ becomes $0$, also at $x = 0$).

### Taylor coefficients

The coefficients $c_k = f^{(k)}(a)/k!$ are not taken from the symbolic derivatives, whose size
grows exponentially with $k$. Instead every sub-expression is evaluated as a power series in
$t = x - a$ truncated after $t^n$: a constant is $(c, 0, 0, \dots)$, $x$ is $(a, 1, 0, \dots)$, and each
operation has a recurrence for its coefficients:

$$
(uv)_k = \sum_{j=0}^{k} u_j v_{k-j}, \qquad
\left(\frac{u}{v}\right)_k = \frac{1}{v_0}\Bigl(u_k - \sum_{j=1}^{k} v_j \left(\tfrac{u}{v}\right)_{k-j}\Bigr),
$$

and for $w = g(u)$ with $w' = h \, u'$ (so $h = w$ for $\exp$, $h = \cos u$ for $\sin$,
$h = 1 + \tan^2 u$ for $\tan$, $h = 1/\sqrt{1-u^2}$ for $\arcsin$, ...)

$$
w_k = \frac{1}{k}\sum_{j=1}^{k} j\,u_j\,h_{k-j}.
$$

Logarithms, square roots and constant powers $w = u^r$ use $u\,w' = u'$, $w^2 = u$ and
$u\,w' = r\,u'\,w$:

$$
(u^r)_k = \frac{1}{k\,u_0}\sum_{j=1}^{k}\bigl((r+1)\,j - k\bigr)\,u_j\,(u^r)_{k-j},
$$

whole-number powers are computed by repeated multiplication (exact for polynomials), and
$u^w = \exp(w \ln u)$ otherwise. When $u_0$ is outside the domain ($\ln$ of a non-positive number, a
division by zero, a non-integer power of 0) the coefficients become NaN and the article says that
there is no expansion of that order.

### Tangent

With $f(a)$ from the expression and $f'(a)$ from the simplified derivative:

* $f(a)$ not a finite number: f is not defined at a, no tangent (`ln(x)` or `1/x` at 0);
* $f'(a)$ finite: the line $y = f'(a)(x - a) + f(a)$, printed multiplied out;
* $f'(a)$ infinite: the vertical line $x = a$ (`x^(1/3)` at 0);
* $f'(a)$ NaN: no tangent (`x^x` at 0, where $0^0 = 1$ but the derivative has no value).

## Tests

`make test` runs:

* five test programs built with AddressSanitizer and UBSan:
  * `parser_test`: precedence and associativity, unary minus, every function and constant, error
    columns, the error message, 5000 nested brackets, and 20000 random inputs that must either parse
    and print back to the same value or fail with a position;
  * `calculus_test`: first and second derivatives against central differences, exact forms
    (`d/dx x^(1/3) = 1/(3*x^(2/3))`), simplification rules, other letters as constants, and 3000
    random trees whose simplified form must keep their value and 2000 whose derivatives must match
    central differences;
  * `tex_test`: TeX that needs brackets or `\cdot`, and a round trip that reads the printed TeX of
    4000 random trees and derivatives back with an independent evaluator;
  * `series_test`: Taylor coefficients of sin, cos, ln(1+x), atan, asin, tan, tanh, sqrt(1+x), x^x
    at 1 and others, the agreement $k!\,c_k = f^{(k)}(a)$ with the symbolic derivatives, points
    outside the domain, the tangent cases and the article file;
  * `input_test`: missing files, directories, a 300 kB file, comments, blank lines and CRLF;
* `test/sympy_check.py`: the program (debug build) against SymPy for a fixed list of expressions
  (derivatives compared symbolically) and 200 random ones (derivatives and Taylor coefficients
  compared numerically);
* when `pdflatex` is installed, the compilation of one article.
