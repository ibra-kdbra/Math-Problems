# LeaPHI

Striking discoveries can be made when analyzing growth patterns of various plants.
For example, many develop a set of five or eight spirals depending on counting direction.
These emerge from the rule by which new parts branch off of the main structure: the golden ratio *phi*.

In this project my goal was to devise a method for leaf and growth pattern generation based on *phi*.
For the result to look **natural and organic**, a number of basic considerations were made:

- For a smooth and characteristic contour, the leaves are generated from a custom setup of **cubic Bézier curves**, controlled by a growth-stage factor and a random factor.
The latter affects the course of the leaf's primary vein to add variation between leaves, while the growth stage determines the size by how far this vein is evaluated and shifts the contour proportions.
For the stem, a section of the inverted vein is used to ensure a continuous transition.
- The resulting 1-dimensional outline of every leaf is then filled with a constrained Delaunay triangulation computed by `src/triangulation.cpp` (ear clipping followed by Delaunay edge flips) and colored in a dim green with some red, again chosen at random for variation.
- Finally, a set of leaves is arranged around a common center and animated along a timeline, which is controlled by a growth rate and a leaf spawn rate.
To account for a natural growth progression, the growth-stage factor is adjusted with the **decadic logarithm**.
Thus, leaves grow ever slower the bigger they get.

Because every step of the generation is rooted in a parametric model, the resulting growth animation is smooth, and thanks to the above-mentioned considerations and the golden ratio *phi*, it looks natural and organic.

![Growth animation](pics/growth.gif "the growth animation, started with Space")

## The math

- **Golden angle.** Leaf *i* is rotated by *i* times the golden angle, `pi (3 - sqrt 5)` ≈ 2.39996 rad ≈ 137.5°
  (`inc/phyllotaxis.hpp`). It splits a full turn in the golden ratio; because *phi* is the irrational number
  that is hardest to approximate by fractions, no two leaves ever line up.
- **Cubic Bézier curves.** The vein and the upper margin of a leaf are cubic Bézier curves
  `B(u) = (1-u)^3 P0 + 3(1-u)^2 u P1 + 3(1-u) u^2 P2 + u^3 P3`, evaluated with de Casteljau's algorithm at
  16 parameters. The lower margin mirrors the upper one, and both are bent along the vein. The control
  points depend on the growth stage *g* (in [0, 1]): a young leaf is short and narrow, a grown one wider.
  For *g* > 1 the grown leaf just scales up by `(size + g - 1) / size`.
- **Growth model.** Leaf *i* sprouts at `time = i * spawn rate` and has growth stage
  `g = log10(growth rate * (time - i * spawn rate) + 1)`, so its growth slows down as it gets bigger.
- **Triangulation.** The closed outline (upper margin forwards, lower margin backwards) is triangulated by
  ear clipping and made Delaunay by edge flips (`src/triangulation.cpp`).

## Dependencies

- CMake 3.16 or newer and a C++17 compiler
- OpenGL 3.3, [GLEW](https://glew.sourceforge.net/), [GLM](https://github.com/g-truc/glm) and [GLFW 3.3+](https://www.glfw.org/)
- [Dear ImGui](https://github.com/ocornut/imgui) v1.92.9b, fetched by CMake on the first configure (needs network access to github.com)

On Ubuntu/Debian: `sudo apt install cmake g++ libglfw3-dev libglew-dev libglm-dev`.

## Build and run

```bash
cmake -S . -B build
cmake --build build
ctest --test-dir build     # unit tests (no display needed)
./build/LeaPHI             # works from any directory, e.g. also: cd build && ./LeaPHI
```

or with the helper script:

```bash
./run.sh cmake
./run.sh make
./run.sh test
./run.sh
```

The shaders are read from `res/shaders/` in the working directory if it exists, otherwise from the source
tree the program was built from.

## Controls

| Input | Action |
|---|---|
| `Space` | start / pause the growth animation |
| `Q` | quit |
| Mouse wheel | zoom (changes the field of view) |
| Middle-drag, or `Shift` + left-drag | pan |
| *growth time* slider | the timeline position (drag it to scrub through the growth) |
| *growth rate* slider | how fast each leaf grows |
| *spawn rate* slider | time between two new leaves |

The leaf shapes and colours come from `rand()`, which is not seeded, so every run shows the same plant.

## Results

Successive leaves are rotated by the golden angle, pi(3 - sqrt 5) ~ 137.5 degrees (`inc/phyllotaxis.hpp`):
![Golden angle](pics/result_golden_angle.png "leaves placed at the golden angle")

Earlier versions used 0.618 * pi ~ 111.25 degrees between leaves.

First results:
![F](pics/result_0.png "first results")

After some tweaking:
![S](pics/result_1.png "tweaked results")
