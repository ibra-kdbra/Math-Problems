# Fourier Epicycles

Draw any closed shape and watch rotating circles, one on the rim of the other, draw it again. Choose how many
circles to keep, see how much error is left, and save the result as an SVG file that a browser animates by
itself.

![Twenty-four circles drawing the outline of a cat](screenshot.png)

*Twenty-four circles draw a cat. The grey line is the original.*

## The mathematics

A point of the plane is a complex number, $z = x + iy$, so a closed curve is a complex function $z(t)$ that
repeats with period 1. Its Fourier series

$$z(t) = \sum_k c_k\, e^{2\pi i k t}$$

says that the curve is a sum of circles. The term $c_k e^{2\pi i k t}$ is a point on a circle of radius $|c_k|$ that
starts at the angle $\arg c_k$ and turns $k$ times while the curve is drawn once; a negative $k$ turns clockwise.
Adding the terms puts each circle on the rim of the one before.

**From a drawing to circles.** The drawing is a polygon with unevenly spaced points. The program walks along it and
takes $N = 1024$ points at equal distances, so the pen moves at a steady speed. The coefficients are then the
discrete Fourier transform

$$c_k = \frac1N \sum_{n=0}^{N-1} z_n\, e^{-2\pi i k n / N}, \qquad -\tfrac N2 < k \le \tfrac N2,$$

computed with a radix-2 fast Fourier transform.

**How many circles?** The circles are sorted by radius and the largest ones are kept. By Parseval's theorem the mean
square distance between the curve and its copy is the sum of $|c_k|^2$ over the circles that were left out, so the
error for every number of circles comes from the radii alone. For a 1% error (relative to half the larger side of the
drawing) a star takes 6 circles, a heart 19 and the letter pi 42.

**Corners are expensive.** The radii of a smooth curve shrink very quickly with $k$. A curve with corners has
$|c_k| \sim 1/k^2$. The square shows it exactly: drawn at a steady speed, only $k = 1, -3, 5, -7, \dots$ appear, with
radius $8\sqrt2 / (\pi k)^2$ for half-side 1. Symmetry decides which circles appear at all: a shape with $m$-fold
symmetry has only the circles with $k \equiv 1 \pmod m$.

## The window

| Input | Action |
| --- | --- |
| Drag with the left button | draw a new shape; its ends are joined |
| 1 to 8 | square, star, heart, flower, infinity, pi, bolt, cat |
| Up, Down, mouse wheel | one circle more or less |
| Page Up, Page Down | twice or half as many circles |
| Left, Right | slower, faster |
| Space | pause |
| C, O, H | show or hide the circles, the original, the panel |
| S | save the animation as `epicycles.svg` |

## The command line

```console
$ ./build/fourier-epicycles --shape square --circles 3 --report
curve          square, 1024 points at equal distances; its larger side runs from -1 to 1
circles        3
typical error  0.031033 (root mean square)
...
 rank   turns       radius      start   error left
    1       1   1.14632193    -45.00°   0.13888676
    2      -3   0.12737230    -45.00°   0.05536993
    3       5   0.04585633    -45.00°   0.03103266
```

| Option | Meaning |
| --- | --- |
| `--shape NAME`, `--list` | a built-in curve; list them |
| `--points FILE` | a closed curve, one point `x y` per line |
| `--circles N` | how many circles to use, 1 to 1023 |
| `--report` | the largest circles and the error that is left |
| `--svg FILE` | write an animated SVG |
| `--frames N`, `--screenshot FILE` | close the window after N frames and save the last one |

The SVG needs no script: every circle is a group inside the group of the circle before it, and turns relative to it.
This one draws a curve from a file:

```bash
./build/fourier-epicycles --points data/three_loops.txt --circles 12 --svg loops.svg
```

The exit status is 0 on success, 1 when a file cannot be read or written, and 2 for a mistake on the command line.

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
./build/fourier-epicycles
ctest --test-dir build --output-on-failure
```

Add `-DEPICYCLES_VIEWER=OFF` to the first command to build only the command line, without raylib.

The tests compare the fast transform with the plain sum, a circle, an ellipse and the square with their exact
series, and the error from Parseval's theorem with the distance measured point by point. They also check that every
circle together gives the curve back, and that the circles in the SVG turn at the right relative speeds.

## Files

| File | Contents |
| --- | --- |
| `src/fourier.hpp` | resampling, the fast Fourier transform, the circles and the error |
| `src/shapes.hpp` | the built-in curves |
| `src/picture.hpp` | the animated SVG |
| `src/viewer.cpp` | the window |
| `src/main.cpp` | the command line |

## References

- J. W. Cooley and J. W. Tukey, "An algorithm for the machine calculation of complex Fourier series", *Mathematics of
  Computation* 19, 1965.
- E. M. Stein and R. Shakarchi, *Fourier Analysis: An Introduction*, Princeton University Press, 2003: decay of the
  coefficients and Parseval's theorem.
- C. T. Zahn and R. Z. Roskies, "Fourier descriptors for plane closed curves", *IEEE Transactions on Computers* C-21,
  1972.
