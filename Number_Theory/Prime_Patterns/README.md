# Prime Patterns

Primes seem to fall anywhere. Yet there are patterns: written on a spiral, they gather on some of the diagonals. In the
plane of complex numbers they form a star, and you can try to walk across it from prime to prime. And their count, a
staircase with uneven steps, is a sum of smooth waves. This program shows all three and puts the numbers predicted by
theory next to the counted ones.

![The Gaussian primes as a star, coloured by the number of jumps that a walk needs to reach them](screenshot.png)

*The Gaussian primes that you reach with jumps of at most √8. After 55 jumps the walk is over.*

## The mathematics

### The spiral

Stanisław Ulam doodled in a dull meeting in 1963: he wrote the whole numbers in a spiral and marked the primes. Some
diagonals had far more of them than others.

Along half a diagonal the numbers are the values of a polynomial, $j^2 + j + c$ or $j^2 + c$, where $j$ takes every
second value. Whether such numbers are often prime depends on the small primes. In general one number in $p$ is divisible
by $p$. Among the values of a polynomial it is as many in $p$ as the polynomial has roots modulo $p$: none, one or
two. Hardy and Littlewood took all primes together in 1923 and conjectured that the values are prime $C$ times as often as
other numbers of their size, with

$$C = 2 \prod_{p > 2} \left( 1 - \frac{\chi(p)}{p - 1} \right),$$

where $\chi(p)$ is 1 if the discriminant is a square modulo $p$, −1 if not, and 0 if $p$ divides it. For Euler's
$j^2 + j + 41$ no prime below 41 ever divides a value, and $C$ is 6.64. The program predicts the primes on every
half diagonal in this way, without a look at the real ones, and marks the best ten:

```console
$ ./build/prime-patterns --report
spiral       from 1, 500 rings
numbers      1002001, 78650 of them prime
…
numbers                       j  how many    primes  predicted  elsewhere
j^2 + j + 41                odd       481       272      269.3       40.6
j^2 + j + 41               even       481       271      269.1       40.5
j^2 + 58                    odd       472       235      233.4       39.4
j^2 + 163                  even       420       227      224.2       33.8
…
all ten                                        2184     2170.0
```

![The spiral with 41 in the middle: one diagonal through the middle is almost entirely prime](../../docs/src/assets/imgs/prime_patterns/spiral.png)

*With 41 in the middle, Euler's polynomial fills a whole diagonal. The first 40 numbers on it are all prime.*

Nobody has proved the conjecture, not even that any of these polynomials has infinitely many prime values.

### Primes in the plane

The numbers $a + bi$ with whole $a$ and $b$ have primes of their own, and factor into them in just one way. Some primes of
the line fall apart, such as $5 = (2+i)(2-i)$. Others stay, such as 3 and 7. A prime stays if it leaves the remainder 3 when
divided by 4; all others are sums of two squares, $a^2 + b^2 = (a+bi)(a-bi)$. The Eisenstein primes do the same with
$\omega$, a third of a full turn, in place of $i$. Their picture repeats after a sixth of a turn, not after a quarter.

Start at the primes next to 0 and jump from prime to prime. How far can you go?

| Longest jump | Primes reached | Farthest | Distance |
| --- | ---: | --- | ---: |
| 1 | 12 | 2 + i | 2.24 |
| √2 | 100 | 11 + 4i | 11.70 |
| 2 | 720 | 42 + 17i | 45.31 |
| √8 | 2,996 | 84 + 41i | 93.47 |
| √10 | 249,508 | 976 + 311i | 1024.35 |
| 4 | 2,780,476 | 3297 + 2780i | 4312.61 |

Every one of these walks ends at a moat without primes. Whether some length of jump leads arbitrarily far is an open
question. On the line the answer is no, since the gaps between primes grow beyond every bound.

![The walk with jumps of at most √10, a star of a quarter of a million primes with ragged arms](../../docs/src/assets/imgs/prime_patterns/gaussian.png)

*Jumps of at most √10 reach 249,508 primes. The last ones are 535 jumps from the start.*

### The staircase

$\pi(x)$ counts the primes up to $x$. The young Gauss guessed that a number near $x$ is prime with a chance of $1/\ln x$, and so

$$\pi(x) \approx \int_2^x \frac{dt}{\ln t}.$$

Riemann went further in 1859. His formula is exact, and it consists of waves:

$$J(x) = \mathrm{li}(x) - \sum_\rho \mathrm{li}(x^\rho) - \ln 2 + \int_x^\infty \frac{dt}{t (t^2 - 1) \ln t}, \qquad \pi(x) = \sum_{n \ge 1} \frac{\mu(n)}{n} J(x^{1/n}).$$

Here $\mathrm{li}$ is the same integral from 0 on. $J$ counts primes too, together with half of every square of a prime, a third of every cube and so on. The sum runs over the
zeros $\rho = \tfrac12 + i\gamma$ of the zeta function, and each of them adds a wave that goes up and down with $\gamma \ln x$. Add
them one by one and the smooth curve bends into steps.

![The staircase of the primes up to 100, and the curve built from 30 zeros that already follows it](../../docs/src/assets/imgs/prime_patterns/staircase.png)

*Thirty zeros. Below, the wave of the last one.*

| Zeros | Off on average, up to 100 |
| ---: | ---: |
| 0 | 0.331 |
| 10 | 0.199 |
| 100 | 0.075 |
| 500 | 0.029 |

That all zeros have the real part ½ is the Riemann hypothesis. It would mean that no wave ever grows faster than about
$\sqrt x$. The program finds the zeros as changes of sign on that line, and as many as there must be in all.

Without any wave, the estimates are already good:

| $x$ | Primes | $x / \ln x$ | Gauss | Riemann |
| --- | ---: | ---: | ---: | ---: |
| $10^3$ | 168 | −23 | +9 | 0 |
| $10^6$ | 78,498 | −6,116 | +129 | +29 |
| $10^9$ | 50,847,534 | −2,592,592 | +1,700 | −79 |
| $10^{12}$ | 37,607,912,018 | −1,416,705,193 | +38,262 | −1,476 |

`--count` counts them exactly in about a second, up to $10^{12}$, without finding a single one of the large primes. It starts
with all numbers and takes away those with the smallest factor 2, then 3, then 5.

## The window

| Input | Action |
| --- | --- |
| Tab | spiral, plane, staircase |
| Wheel, drag | zoom and move |
| H, S | hide the panel, save the picture as PNG |
| **Spiral** | |
| Mouse | the diagonal through a number: its polynomial, its primes and the prediction |
| 1 to 5 | start with 1, 17, 41, a million or a million million |
| Left, Right, Up, Down | start with one less or more, ten times or a tenth |
| D, L | colour by the number of divisors, mark the best diagonals |
| **Plane** | |
| Mouse | the number and its prime factors |
| 1 to 5 | a longer jump |
| E, 0 | Gaussian or Eisenstein primes, the whole walk |
| **Staircase** | |
| Space | add waves, or pause |
| Left, Right | one zero less or more, with Shift ten |
| Home, End | none, or all 500 |
| +, - | up to 30, 100, 300 or 1000 |

![Every number coloured by how many divisors it has, from blue for few to yellow for many](../../docs/src/assets/imgs/prime_patterns/divisors.png)

*Every number by its count of divisors, from blue to yellow; primes are white. The spiral has bright lines too, where the
polynomials have many small factors.*

## The command line

```console
$ ./build/prime-patterns --factor 7,4
7 + 4i = i * (2 - i) * (3 - 2i)
```

| Option | Meaning |
| --- | --- |
| `--show NAME` | `spiral`, `plane` or `steps` |
| `--start N`, `--rings N` | the number in the middle of the spiral, and how far it goes |
| `--divisors`, `--plain` | colour by divisors, do not mark diagonals |
| `--lattice NAME`, `--jump N` | `gauss` or `eisenstein`, and the squared length of the longest jump |
| `--zeros N`, `--up-to N` | how many waves, and where the staircase ends |
| `--report` | the numbers behind the picture |
| `--count N` | the primes up to N, next to three estimates |
| `--factor A,B` | the prime factors of A + Bi, or of A + Bω |
| `--image FILE`, `--pixels WxH`, `--across N` | write the spiral or the plane as a BMP picture |
| `--frames N`, `--screenshot FILE` | close the window after N frames and save the last one |

The exit status is 0 on success, 1 when a file cannot be written, and 2 for a mistake on the command line.

## Build, run and test

You need a C++17 compiler (GCC or Clang), [CMake](https://cmake.org) 3.25 or later and [Ninja](https://ninja-build.org).
An installed raylib 5.0 or later is used; otherwise CMake downloads and builds raylib 5.5, which on Linux needs the
X11 and OpenGL development packages:

```bash
sudo apt-get install cmake ninja-build libx11-dev libxrandr-dev libxinerama-dev libxcursor-dev libxi-dev libgl1-mesa-dev
```

```bash
cmake --preset=default
cmake --build --preset=default
./build/prime-patterns
ctest --test-dir build --output-on-failure
```

Add `-DPRIMES_VIEWER=OFF` to the first command to build only the command line, without raylib.

The tests compare every result with a slower and simpler way to get it: divisors by trial, the spiral wound up step by step,
primes in the plane by trying all smaller numbers. Counts, zeros and walks are checked against published tables.

## Files

| File | Contents |
| --- | --- |
| `src/primes.hpp` | the prime test, sieves, and the count without a sieve |
| `src/spiral.hpp` | cells, diagonals, their polynomials and the prediction |
| `src/plane.hpp` | Gaussian and Eisenstein numbers, factoring and the walk |
| `src/zeta.hpp` | the zeta function, its zeros, and the waves |
| `src/rebuilt.hpp` | the staircase and the curve that follows it |
| `src/picture.hpp` | colours, pictures and BMP files |
| `src/viewer.cpp` | the window |
| `src/main.cpp` | the command line |

## References

- M. L. Stein, S. M. Ulam and M. B. Wells, "A visual display of some properties of the distribution of primes",
  *American Mathematical Monthly* 71, 1964: the spiral.
- G. H. Hardy and J. E. Littlewood, "Some problems of 'Partitio numerorum' III: On the expression of a number as a sum of
  primes", *Acta Mathematica* 44, 1923: how often a polynomial is prime (their Conjecture F).
- E. Gethner, S. Wagon and B. Wick, "A stroll through the Gaussian primes", *American Mathematical Monthly* 105, 1998: the
  walk.
- B. Riemann, "Ueber die Anzahl der Primzahlen unter einer gegebenen Grösse", *Monatsberichte der Berliner Akademie*,
  1859: the waves.
- H. M. Edwards, *Riemann's Zeta Function*, Academic Press, 1974: how to compute the function and its zeros.
