# mandelbrot

SFML-based Mandelbrot viewer program: a 600 x 600 window that renders the Mandelbrot set on all CPU
threads with `std::complex<long double>` arithmetic and colours each point by its iteration count.

<p float="middle">
    <img src="imgs/mandelbrot.png" width="300"/>
    <img src="imgs/zoomed.png"     width="300"/>
</p>

# Requirements
 * A C++17 compiler (GCC, Clang or MSVC)
 * CMake 3.24 or newer
 * SFML 3.0.2 (graphics, window and system modules), downloaded and built automatically by CMake
 * On Linux, the system packages SFML needs, for example on Debian or Ubuntu:
   `sudo apt install libx11-dev libxrandr-dev libxcursor-dev libxi-dev libudev-dev libgl1-mesa-dev libfreetype-dev`

# Building & Running

```
cmake -B build -DCMAKE_BUILD_TYPE=Release
cmake --build build --config Release --target run
```

The font is compiled into the program, so `build/mandelbrot` can be copied anywhere and run.

Other targets: `ctest --test-dir build` runs the unit tests (no display needed), `cmake --build build
--target tidy` runs clang-tidy with the project's `.clang-tidy`, and `--target format` applies
clang-format. Pass `-DMANDELBROT_BUILD_TESTS=OFF` to skip building the tests.

# Controls

| Action            | Control                                  |
| ----------------- | ---------------------------------------- |
| Go to point       | Click (the point becomes the centre)     |
| Zoom              | Scroll (1.2x), or W (in 1.5x) / S (out 1.2x) |
| Pan               | Arrow keys (1/25 of the view per press)  |
| Change iterations | [ and ] (25 fewer / more, at least 25)   |
| Reset view        | R                                        |
| Quit              | Esc                                      |

The overlay shows the frame rate, the iteration limit and the magnification relative to the start.

# How it works

For each pixel the program takes the point c of the complex plane under it (the first view is a square
of side 2.5 centred on -0.5, with the imaginary axis pointing up) and iterates
z<sub>n+1</sub> = z<sub>n</sub><sup>2</sup> + c from z<sub>0</sub> = 0 until |z| > 2 (tested as
|z|<sup>2</sup> > 4) or the iteration limit (250 at the start) is reached. A point that reaches the
limit is treated as inside the set and drawn black. Any other point gets the colour with
hue = (iteration count mod 360) degrees, saturation 0.8 and value 1, converted from HSV to RGB, so the
bands cycle through the colour wheel every 360 iterations.

The rows of the image are shared out between one thread per hardware thread (at least one): thread
k of n draws rows k, k + n, k + 2n, ..., which spreads the slow rows through the set evenly. The maths
(`calculate`, `color`, the pixel mapping and the row split) is in `src/MandelbrotMath.hpp`, which has no
SFML dependency and is covered by `tests/TestMandelbrotMath.cpp`.

# Origin and licence

This viewer is [ChrisThrasher/mandelbrot](https://github.com/ChrisThrasher/mandelbrot) by Chris Thrasher,
included under the MIT licence in [`LICENSE`](LICENSE) and modified in this repository (maths moved to a
header with unit tests, HSV colour fix, row split, embedded font, include fixes). The bundled font
`data/font.ttf` is Roboto Mono, licensed under the Apache License 2.0
([`data/LICENSE-RobotoMono.txt`](data/LICENSE-RobotoMono.txt)).
