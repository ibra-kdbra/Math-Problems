# Chaos Patterns

Five small C++ programs that draw fractals and a strange attractor from simple iterated maps.

| Program | Method | Output | Preview |
| --- | --- | --- | --- |
| [Barnsley fern](barnsley-fern/) | iterated function system (chaos game with four affine maps) | `fern.ppm` | <img src="barnsley-fern/preview.png" width="90" alt="Barnsley fern"> |
| [Burning Ship](burning-ship-fractal/) | escape time of z -> (\|Re z\| + i\|Im z\|)² + c | `burning-ship.ppm` | <img src="burning-ship-fractal/preview.png" width="120" alt="Burning Ship"> |
| [Mandelbrot set](mandelbrot-set/) | escape time of z -> z² + c | `mandelbrot.ppm` | <img src="mandelbrot-set/preview.png" width="120" alt="Mandelbrot set"> |
| [Sierpinski gasket](sierpinski-gasket/) | chaos game: jump halfway to a random corner | `gasket.ppm` | <img src="sierpinski-gasket/preview.png" width="120" alt="Sierpinski gasket"> |
| [Tinkerbell map](tinkerbell-map/) | orbit of a quadratic map of the plane, shown with OpenGL | a window | <img src="tinkerbell-map/preview.png" width="140" alt="Tinkerbell map"> |

## Build

Requirements: CMake 3.16+, a C++17 compiler, and for the Tinkerbell viewer GLFW and OpenGL
(Ubuntu: `sudo apt install cmake g++ libglfw3-dev`). Without GLFW the other four programs are still built.

```sh
cmake -S . -B build -DCMAKE_BUILD_TYPE=Release
cmake --build build
ctest --test-dir build
```

The executables are `build/barnsley-fern`, `build/burning-ship`, `build/mandelbrot-set`, `build/sierpinski-gasket`
and `build/tinkerbell-map`. Each image program writes a binary PPM (P6) into the current directory and accepts
`--size`, `--iterations` and `--out` (the chaos games also `--seed`); `--help` lists them. With the defaults each
one finishes in under a second. Convert the output with any image tool, for example `convert fern.ppm fern.png`
(ImageMagick).

## Tests

`ctest --test-dir build` runs:

* `maps`: known values of every map: f1(x, y) = (0, 0.16y), the fixed point (2.6556, 9.9585) of f2 is the tip of
  the fern, the fern's map probabilities and bounding box, Sierpinski points stay in the triangle, Mandelbrot and
  Burning Ship points that do or do not escape, the asymmetry of the Burning Ship, the first Tinkerbell iterate
  (-0.154368, -0.8384), its bounded orbit, and a view that contains the whole orbit.
* one smoke test per image program with small arguments, which checks the PPM header, size and content;
* `tinkerbell_window`: the viewer renders ten frames under `xvfb-run` (only when `xvfb-run` is installed).
