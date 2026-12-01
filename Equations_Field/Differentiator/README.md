# Differentiator

A symbolic differentiator in C++20. It reads a formula in `x`, builds its expression tree,
differentiates and simplifies it, expands it in a Taylor series around a point, finds the tangent
there, and writes everything as a LaTeX article with a graph (compiled to a PDF when `pdflatex` is
installed) together with an HTML log that shows every rule it applied, step by step, with the
formulas typeset and pictures of the expression trees.

```text
$ ./build/release/differentiator assets/simple.math
f(x) = (7-x)*(x-3)^2+x^2
f^(1)(x) = 2*(7-x)*(x-3)-(x-3)^2+2*x
f^(2)(x) = 2*(10-2*x)-2*(x-3)+2
Taylor polynomial at 0: 63-51*x+14*x^2-x^3
Tangent at 0: y = -51*x+63
Wrote main.tex
Wrote main.pdf
Wrote program_log.html
```

## Requirements

* A C++20 compiler and GNU `make` (tested with GCC 13 and Clang 18; `make CXX=clang++` selects Clang).
* Optional: [Graphviz](https://graphviz.org/) (`dot`) for the pictures of the expression trees in the
  log (`sudo apt install graphviz`). Without it the log shows the trees as nested lists instead and says so.
* Optional: TeX Live with pgfplots to compile the article:
  `sudo apt install texlive-latex-base texlive-latex-recommended texlive-pictures`.
  Without `pdflatex` the program writes `main.tex` and says how to compile it.
* `make install-deps` installs Graphviz and the TeX Live packages with apt.
* For `make test`: Python 3 with `venv` and network access, because the SymPy comparison installs
  SymPy into `build/venv` (`SKIP_SYMPY=1` leaves that part out).

## Build, run, test

```sh
make                              # release build (-O2): build/release/differentiator
make BUILD=debug                  # -O0 with AddressSanitizer and UBSan: build/debug/differentiator
make run ARGS="simple.math"       # copies assets/*.math into build/ and runs the release build there
make run ARGS="trig.math -D3 -S4 -P1"
make test                         # unit tests under ASan/UBSan, command-line check, SymPy comparison, article compilation
make fuzz FUZZ_TIME=60            # libFuzzer (clang++) on the parser and everything behind it
make lint                         # cppcheck, and every file compiled with clang++ and the same warnings
make clean                        # removes build/
```

Objects go to `build/<release|debug|test>/obj/` and track their headers, so a second `make` only
rebuilds what changed. The build has no warnings with `-Wall -Wextra -Wpedantic -Wshadow` and more,
under GCC and Clang, and cppcheck reports nothing.

## Usage

```text
differentiator [options] [FILE]
```

The expression is the first line of `FILE` (default `simple.math`) that is neither blank nor a `#`
comment; `FILE` can be `-` for standard input. A value may follow its flag directly (`-D3`) or as the
next argument (`-D 3`); `--dot`, `--log` and `--trees` also take `--name=value`.

| Option | Meaning | Default |
| --- | --- | --- |
| `-D<n>` | highest order of the derivatives written (0 to 20) | `2` |
| `-S<n>` | order of the Taylor expansion (0 to 20) | `5` |
| `-P<x>` | point of the Taylor expansion and of the tangent | `0` |
| `-I<n>` | log threshold, 0 to 5: 0 logs everything, 5 only errors (see [the log](#the-html-log)) | `1` |
| `-O`, `--owl` | print ten owls (with nothing else to do, that is all the program does) | |
| `-e EXPR` | use `EXPR` instead of reading a file | |
| `-o DIR` | write all files into `DIR`, created if needed | current folder |
| `--no-pdf` | do not run `pdflatex` | |
| `--print` | print `f`, the derivatives, the Taylor coefficients and the tangent as plain text instead of writing the article and the log | |
| `--dot FILE` | also write the expression tree in Graphviz format (`dot -Tpng FILE -o tree.png`) | |
| `--log FILE` | write the HTML log to `FILE` (with `--print`, only when given) | `DIR/program_log.html` |
| `--no-log` | do not write the log | |
| `--trees FMT` | pictures of the trees in the log: `png`, `svg` or `none` | `png` |
| `-h`, `--help` | list the options, with examples | |

Examples:

```sh
differentiator -e 'sin(x)/x' -P1 -S7        # Taylor polynomial of order 7 around x = 1
differentiator -e 'x^x' -D3 -I0 -o out      # a log with every rule, in the folder out/
differentiator -e 'atan(x)' --print         # the results as plain text
echo 'exp(-x^2)' | differentiator -         # the formula from standard input
```

Exit status: 0 on success, 1 for an unreadable file, a syntax error, a failed `pdflatex` run or a
file that cannot be written, 2 for a wrong option. Points where the function or its derivative is
undefined are not errors: the article says what happens there.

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

### Outputs

All files go to the folder given with `-o` (the current folder by default; `build/` with `make run`):

| File | Content |
| --- | --- |
| `main.tex`, `main.pdf` | the article (see below); the PDF when `pdflatex` is installed |
| `program_log.html` | the log of the run: every rule applied, with typeset formulas |
| `log_assets/tree_NNN.png` (or `.svg`) and `.dot` | the pictures of the expression trees in the log and the Graphviz sources they were drawn from; the pictures are also embedded in the log |
| the file of `--dot` | the tree of the input in Graphviz format |

Files are written atomically (to a temporary file that is then renamed), a symbolic link in the way is
replaced and never followed, and the pictures of an earlier run are removed from `log_assets/`.

### The article

`main.tex` (article class, amsmath, graphicx and pgfplots) contains:

1. the function as typed, and simplified when that changes it;
2. the differentiation rules the function needs, with their general form;
3. the derivatives f', f'', ... up to order `-D`, each simplified;
4. the Taylor polynomial of order `-S` at the point a, with a table of the coefficients and of
   f^(k)(a); coefficients are shown as fractions when they are fractions with small denominators and
   with six significant digits otherwise;
5. the tangent at a, or the reason there is none;
6. a table of f, the Taylor polynomial and the tangent at six points near a, with their errors, and
   the Lagrange form of the remainder;
7. a graph of f, the Taylor polynomial and the tangent on [a - 3, a + 3], with the point (a, f(a))
   marked.

Formulas wider than the page are scaled down to fit. Derivatives grow quickly with the order (each
product or quotient rule roughly doubles the size); once one has more than 4000 nodes the higher
orders are left out with a note.

### The HTML log

`program_log.html` is a single self-contained page: the formulas are MathML (rendered natively by
current Chrome, Edge, Firefox and Safari), the style sheet is inline, the pictures are embedded as
`data:` URIs, there are no scripts and no network requests (a content security policy forbids them),
and everything that came from the input is HTML-escaped. It follows the system's light or dark theme and is
laid out for phone widths.

It contains

* the input as typed, its typeset form, the settings and the picture of its expression tree;
* for the simplification of the input and for every derivative order: each rule that was applied,
  indented by its depth in the tree. A differentiation step names the rule, shows its general form and
  `d/dx(sub-expression) = result`; a simplification step shows `before → after` with the rules it
  used (numbers combined, like terms collected, equal bases combined, common factors cancelled, ...);
  then the simplified derivative, its tree and the sizes before and after (as a tree and as the
  graph with shared sub-trees stored once) and the time;
* the Taylor coefficients c_k and f^(k)(a), and at level 0 the power series of every sub-expression;
* the tangent;
* a list of notes at the top: omitted orders, points outside the domain, a missing `dot`, failures.

The threshold `-I<n>` selects what is logged; an entry appears when its level is at least `n`:

| Level | Name | Content |
| --- | --- | --- |
| 0 | trace | everything: also the trivial rules (a constant has derivative 0, `x' = 1`, reordering), the operands of every rule and the trees before simplification |
| 1 | rules (default) | each derivative and simplification rule with its formulas; the tree pictures |
| 2 | stages | one block per stage: sizes, times, the coefficient table |
| 3 | info | the input, the settings and the results: each derivative, the Taylor polynomial, the tangent |
| 4 | warnings | omitted orders, undefined points, no `dot` |
| 5 | errors | only failures (the syntax error, a failed write) |

A stage with more than 2000 rules lists the first 2000, and the page stops growing at 16 MB.

Tree pictures come from `dot` (`-Tpng` or `-Tsvg`, run without a shell). Trees larger than 80 nodes
(PNG) or 300 nodes (SVG) are not drawn, and at most 40 pictures are made; when `dot` is missing the log
shows the trees of up to 150 nodes as nested lists.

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
there is no expansion of that order. The error of the polynomial of order $n$ is
$R_n(x) = \frac{f^{(n+1)}(\xi)}{(n+1)!}(x-a)^{n+1}$ for some $\xi$ between $a$ and $x$.

### Tangent

With $f(a)$ from the expression and $f'(a)$ from the simplified derivative:

* $f(a)$ not a finite number: f is not defined at a, no tangent (`ln(x)` or `1/x` at 0);
* $f'(a)$ finite: the line $y = f'(a)(x - a) + f(a)$, printed multiplied out;
* $f'(a)$ infinite: the vertical line $x = a$ (`x^(1/3)` at 0);
* $f'(a)$ NaN: no tangent (`x^x` at 0, where $0^0 = 1$ but the derivative has no value).

## Design

| Module | Job |
| --- | --- |
| `number` | exact rationals in 64 bits, doubles beyond |
| `expression` | immutable, interned (hash-consed) tree nodes with cached size, depth and letters; the node budget |
| `parser`, `input` | the grammar with column-accurate errors; reading input files with limits |
| `derivative`, `simplify`, `rules`, `trace` | the differentiation rules, the simplifier, the rule table and the `Tracer` interface that reports every rewrite |
| `series` | Taylor coefficients by power-series arithmetic |
| `analysis` | derivatives, Taylor expansion and tangent of one function, with an `Observer` that watches each step |
| `printer`, `mathml` | text, TeX, Graphviz and MathML output |
| `article`, `runlog`, `graphviz` | the LaTeX article, the HTML log and the tree pictures |
| `cli`, `main`, `process`, `output`, `stack` | options, wiring, spawning programs without a shell, atomic file writes, a large stack for deep trees |

Expression nodes are interned: building the same node twice returns the same object, so two trees
are equal exactly when their pointers are, a derivative shares everything it can with the expression
it comes from, and results (the derivative of a node, the simplified form of a node, the series of a
node) are cached by node. A graph of 82 nodes that stands for a tree of $2^{40}$ leaves
($s_k = s_{k-1}^2 + 1$) is differentiated and simplified in microseconds.

## Safety and limits

Everything that comes from outside is checked before it is used:

| What | Limit |
| --- | --- |
| an expression given with `-e` or in a file | 100 000 characters |
| an input file | 1 MiB, regular files only (not folders, devices or pipes); standard input is limited the same way |
| depth of an expression tree | 1000 (a chain `x+x+...` of 990 terms is the longest) |
| nested brackets and unary operators | 500 |
| a number that overflows a double (`1e999`) | refused |
| new tree nodes one derivative order may create | 1 500 000, then the order is left out with a note |
| the printed derivative | 4000 nodes |
| `pdflatex` / `dot` | 120 s / 30 s, then killed |

The work runs on a thread with a 256 MiB stack, so the recursion along the tree cannot overflow it
even in a sanitizer build. `pdflatex` and `dot` are started without a shell (argument vectors, input
and output on `/dev/null`), `pdflatex` with `-no-shell-escape`, and names that start with `-` are
passed as `./-name`. Every file is written to a temporary file and renamed. The parser, the printers,
the calculus, the log and the article are fuzzed under AddressSanitizer and UBSan, both by a
deterministic fuzzer in `make test` and by libFuzzer in `make fuzz`.

## Performance

Derivative and simplification of large expressions (`--print -D3 -S5`, release build, best wall time of
several runs):

| Expression | Characters | Time |
| --- | --- | --- |
| `1/(1+1/(1+...x))`, 160 levels | 961 | 0.084 s |
| `1/(1+1/(1+...x))`, 80 levels | 481 | 0.024 s |
| `sin(sin(...x))`, 400 levels | 2001 | 0.40 s |
| `sin(sin(...x))`, 200 levels | 1001 | 0.076 s |
| `(x+1)(x+2)...(x+200)` | 1491 | 0.24 s |
| `1*x + 2*x^2 + ... + 900*x^900` | 10581 | 0.015 s |
| `1*x + 2*x^2 + ... + 400*x^400` | 4581 | 0.012 s |
| a nest of 10 quotients | 14323 | 0.013 s |

Nodes are interned and every result is cached by node, so shared sub-expressions are differentiated
and simplified once, and a chain of sums is flattened in one pass instead of once per term. Higher
orders of the large expressions are left out by the 4000-node cap on printed derivatives, so the times
are those of computing up to that cap. The tree pictures and the log cost more than the calculus: a log at
level 1 of the 400-term polynomial is about 10 MB and takes under a second, most of it typesetting.

## Tests

`make test` runs:

* test programs built with AddressSanitizer and UBSan:
  * `parser_test`: precedence and associativity, unary minus, every function and constant, error
    columns, the error message, the limits on length, depth and numbers, and 20000 random inputs
    that must either parse and print back to the same value or fail with a position;
  * `expression_test`: interning, cached sizes, sharing (the $2^{40}$-leaf graph), the node budget and the longest
    allowed chain through every printer and the calculus;
  * `calculus_test`: first and second derivatives against central differences, exact forms
    (`d/dx x^(1/3) = 1/(3*x^(2/3))`), simplification rules, other letters as constants, and 3000
    random trees whose simplified form must keep their value and 2000 whose derivatives must match
    central differences;
  * `trace_test`: every rule is reported for the expression that needs it, and on 600 random trees every
    reported derivative step equals the derivative of its operand and every simplification step keeps the value;
  * `tex_test`: TeX that needs brackets or `\cdot`, and a round trip that reads the printed TeX of
    4000 random trees and derivatives back with an independent evaluator;
  * `mathml_test`: well-formed MathML for 4000 random expressions and every rule formula, HTML escaping;
  * `series_test`: Taylor coefficients of sin, cos, ln(1+x), atan, asin, tan, tanh, sqrt(1+x), x^x
    at 1 and others, the agreement $k!\,c_k = f^{(k)}(a)$ with the symbolic derivatives, points
    outside the domain, the tangent cases and the article file;
  * `runlog_test`: what each log level contains, self-containment, escaping of hostile input, pictures
    with and without Graphviz, the size limits;
  * `cli_test`, `input_test`, `output_test`: every option and its range, files (limits, devices, pipes, standard input), atomic writes,
    symbolic links, programs without a shell and timeouts;
  * `fuzz_test`: 3000 mutated, generated and random inputs through the whole pipeline;
* `test/cli_check.sh`: the program itself end to end (options, files, messages, exit statuses, limits, `-O`);
* `test/sympy_check.py`: the program (debug build) against SymPy for a fixed list of expressions
  (derivatives compared symbolically) and 200 random ones (derivatives and Taylor coefficients
  compared numerically);
* when `pdflatex` is installed, the compilation of one article.
