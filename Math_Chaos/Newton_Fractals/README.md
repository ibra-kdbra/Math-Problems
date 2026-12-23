# Newton Fractals

Newton's method finds a root of a function by following the tangent, again and again. If there are several roots, which
one does it find? Colour every starting point by the answer and a fractal appears. This program draws it, lets you drag
the roots, shows the function itself in colours, and maps all cubics at once. On that map Mandelbrot sets turn up: they
mark the cubics on which Newton's method gets stuck.

![Three coloured basins with fractal borders and black spots where Newton's method finds no root](screenshot.png)

*z³ − 2z + 2. Each colour belongs to one root. Starts in the black spots jump between 0 and 1 for ever.*

## The mathematics

**Newton's method** replaces a guess $z$ by

$$N(z) = z - \frac{f(z)}{f'(z)}.$$

The program describes a function by its roots $r_k$ and, if there are any, its poles $q_k$. Then the step needs no
coefficients, and nothing is lost to rounding near a root:

$$\frac{f'(z)}{f(z)} = \sum_k \frac{1}{z - r_k} - \sum_k \frac{1}{z - q_k}.$$

**Basins.** All starts that lead to the same root form its basin. For two roots the border is a straight line (Cayley,
1879). For three or more it is a fractal, and wherever two basins meet, all the others are there too. Near a root the
number of correct digits doubles with every step, so most starts need only a few. The colour gets darker with the number
of steps.

**Other steps.** Halley's method also uses the second derivative and triples the digits:

$$H(z) = z - \frac{2 f f'}{2 f'^2 - f f''}.$$

It is the same as Newton's method for $f / \sqrt{f'}$, so for $z^3 - 1$ it has the basins of $(z^3 - 1) / z$, which is
built in as `pole`. A step factor $a$ takes $a$ times the step. Then the distance to a root only shrinks to
$\lvert 1 - a \rvert$ of its size each time.

| $z^3 - 1$, starts within ±1.6 | Average steps to 0.001 from a root |
| --- | --- |
| Halley's method | 2.7 |
| Newton's method | 5.2 |
| Newton, half steps | 11.1 |
| Newton, 1.8 times the step | 27.9 |

**Getting stuck.** For $z^3 - 2z + 2$ the start 0 leads to 1, and 1 leads back to 0. Points near that cycle are pulled
in, so whole regions never reach a root. By a theorem of Fatou every such cycle also attracts a zero of $f''$ that is not
a root. Following those few points therefore finds all cycles, which is what `--report` does.

**All cubics.** Moving, turning and scaling the plane does not change Newton's method. Two roots of a cubic can
therefore stay at -1 and 1, and the third root $c$ is a point of the plane. The only zero of $f''$ is the middle of the
roots, $c / 3$. The map shows where it leads for every $c$. Black points are the cubics with a cycle, and they form
copies of the Mandelbrot set. This is no accident: near such a cycle, several steps together act like
$z \mapsto z^2 + c$ (Douady and Hubbard, 1985).

![A black Mandelbrot set between orange, blue and green areas](../../docs/src/assets/imgs/newton_fractals/cubics.png)

*The map around c = 4.52i, drawn with* `--show cubics --centre 4.52i --radius 0.13 --steps 300`.

**The function in colours.** The hue is the angle of $f(z)$, and the size of $f(z)$ doubles from ring to ring. Around a
simple root all colours appear once, around a double root twice, and around a pole once in the opposite order.

## The window

| Input | Action |
| --- | --- |
| Drag a root or a pole | move it; dropped on another root it makes a double root |
| Drag the plane, wheel | move and zoom |
| Click | show the path of that start; on the map of all cubics, open that cubic |
| Tab | basins, the function, all cubics |
| 1 to 8 | the built-in functions |
| A, P, X | add a root or a pole at the pointer, remove the one there (at most 8 together) |
| M, Left, Right | Newton or Halley, step factor from 0.2 to 1.8 |
| Up, Down | more or fewer steps before giving up |
| Space | grow the fractal step by step, starting from the nearest root of every point |
| R, C, H, S | reset the view, clear the path, hide the panel, save the picture |

## The command line

```console
$ ./build/newton-fractals --coefficients 1,0,-2,2 --report --from 0.4+0.3i
function     your function: z^3 - 2z + 2
method       Newton, step factor 1
picture      middle 0, radius 2.831, at most 60 steps

root                        basin  average steps
0.884646+0.589743i         37.5 %            5.6
-1.76929                   24.3 %            4.8
0.884646-0.589743i         37.5 %            5.6
none                        0.7 %

traps        a cycle of 2 points: 0, 1

 step point                                   |f|  to the root
    0 0.4+0.3i                          1.253e+00    5.647e-01
    1 1.049294829+0.2913364674i         8.656e-01    3.408e-01
    2 0.7180010109+0.5324154796i        5.085e-01    1.762e-01
    3 0.9078840623+0.5655438494i        1.061e-01    3.355e-02
    4 0.883568822+0.5893247709i         3.703e-03    1.156e-03
    5 0.8846473668+0.5897422115i        4.263e-06    1.329e-06
    6 0.8846461771+0.589742805i         5.638e-12    1.758e-12
    7 0.8846461771+0.589742805i         0.000e+00    0.000e+00
```

The basins are measured in the square around the middle that touches the nearest edges of the picture.

| Option | Meaning |
| --- | --- |
| `--function NAME`, `--list` | a built-in function; list them |
| `--roots LIST`, `--poles LIST` | your own function, such as `--roots 1,-1,2i --poles 0` |
| `--coefficients LIST` | or a polynomial, highest power first |
| `--method NAME`, `--factor A` | `newton` or `halley`, and the step factor |
| `--steps N` | most steps before giving up (default 60, for all cubics 200) |
| `--show NAME` | `basins`, `function` or `cubics` |
| `--centre Z`, `--radius R` | the part of the plane in the picture |
| `--report`, `--from Z` | basins, cycles, and the path of one start |
| `--image FILE`, `--size WxH` | the picture as a BMP image, with 9 points averaged in every pixel |
| `--after N` | the picture after only N steps, coloured by the nearest root |
| `--frames N`, `--screenshot FILE` | close the window after N frames and save the last one |

```bash
./build/newton-fractals --function ring --image ring.bmp --size 1920x1080
```

The exit status is 0 on success, 1 when a file cannot be written, and 2 for a mistake on the command line.

## Build, run and test

You need a C++17 compiler, [CMake](https://cmake.org) 3.25 or later and [Ninja](https://ninja-build.org). An
installed raylib 5.0 or later is used; otherwise CMake downloads and builds raylib 5.5, which on Linux needs the
X11 and OpenGL development packages:

```bash
sudo apt-get install cmake ninja-build libx11-dev libxrandr-dev libxinerama-dev libxcursor-dev libxi-dev libgl1-mesa-dev
```

```bash
cmake --preset=default
cmake --build --preset=default
./build/newton-fractals
ctest --test-dir build --output-on-failure
```

Add `-DNEWTON_VIEWER=OFF` to the first command to build only the command line, without raylib.

The tests compare the steps with the textbook formulas on 500 random functions written out as polynomials. For
$z^2 - 1$ they use Cayley's exact solution: with $w = (z - 1)/(z + 1)$ a step of Newton is $w \mapsto w^2$, and one of
Halley is $w \mapsto w^3$. They measure the speed of convergence at simple and double roots, check that moving, turning
and scaling changes nothing, find the known cycles and measure how strongly they pull, and count how often the colours
go round roots and poles.

## Files

| File | Contents |
| --- | --- |
| `src/newton.hpp` | the function, both methods, polynomials and their roots, cycles, and the built-in functions |
| `src/picture.hpp` | colours, the three pictures, and the BMP file |
| `src/text.hpp` | complex numbers and polynomials as text |
| `src/viewer.cpp` | the window |
| `src/main.cpp` | the command line |

## References

- A. Cayley, "The Newton-Fourier imaginary problem", *American Journal of Mathematics* 2, 1879.
- J. H. Curry, L. Garnett and D. Sullivan, "On the iteration of a rational function: computer experiments with Newton's
  method", *Communications in Mathematical Physics* 91, 1983: the map of all cubics.
- A. Douady and J. H. Hubbard, "On the dynamics of polynomial-like mappings", *Annales scientifiques de l'École Normale
  Supérieure* 18, 1985: why Mandelbrot sets appear in it.
- E. Wegert, *Visual Complex Functions*, Birkhäuser, 2012: complex functions in colours.
