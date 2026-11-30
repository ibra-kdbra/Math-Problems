# mandelbrot

SFML-based Mandelbrot viewer program.

<p float="middle">
    <img src="imgs/mandelbrot.png" width="300"/>
    <img src="imgs/zoomed.png"     width="300"/>
</p>

# Requirements
 * C++17
 * CMake 3.24 or newer
 * SFML 3.0.2, downloaded and built automatically by CMake
 * On Linux, the system packages SFML needs, for example on Debian or Ubuntu:
   `sudo apt install libx11-dev libxrandr-dev libxcursor-dev libxi-dev libudev-dev libgl1-mesa-dev libfreetype-dev`

# Building & Running

```
cmake -B build -DCMAKE_BUILD_TYPE=Release
cmake --build build --config Release --target run
```

# Controls

| Action            | Control         |
| ----------------- | --------------- |
| Go to point       | Click           |
| Zoom              | Scroll (or W/S) |
| Pan               | Arrow keys      |
| Change iterations | [ and ]         |
| Reset view        | R               |

# Origin and licence

This viewer is [ChrisThrasher/mandelbrot](https://github.com/ChrisThrasher/mandelbrot) by Chris Thrasher,
included under the MIT licence in [`LICENSE`](LICENSE). The bundled font `data/font.ttf` is Roboto Mono,
licensed under the Apache License 2.0 ([`data/LICENSE-RobotoMono.txt`](data/LICENSE-RobotoMono.txt)).
