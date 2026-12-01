# Tinkerbell Map

![Tinkerbell map](preview.png)

The Tinkerbell map is a discrete dynamical system of the plane:

x' = x² - y² + a x + b y
y' = 2 x y + c x + d y

With a = 0.9, b = -0.6013, c = 2.0 and d = 0.5 the orbit of (-0.72, -0.64) is chaotic and fills a strange
attractor in about [-1.23, 0.46] x [-1.55, 0.54]. The first iterate is (-0.154368, -0.8384).

## Program

[`tinkerbell.h`](tinkerbell.h) computes the orbit (100,000 points by default) and the view that contains it.
[`tinkerbell-map.cpp`](tinkerbell-map.cpp) opens an 800 x 600 GLFW window and draws the points with OpenGL,
coloured from red (first points) to blue (last points). The view fits the whole attractor with a small margin and
keeps its aspect ratio when the window is resized.

Controls: drag with the left mouse button to pan, scroll to zoom, press R to reset the view.

## Build and run

Needs GLFW and OpenGL (Ubuntu: `sudo apt install libglfw3-dev`). From the `Chaos_Patterns` folder (see the
[index](../README.md)):

```sh
cmake -S . -B build -DCMAKE_BUILD_TYPE=Release && cmake --build build
./build/tinkerbell-map
./build/tinkerbell-map --points 500000
xvfb-run -a ./build/tinkerbell-map --frames 10        # without a display: draw ten frames and exit
```

Or with the Makefile in this folder (uses `pkg-config` to find GLFW): `make && ./TinkerbellMap`.

| Option | Meaning | Default |
| --- | --- | --- |
| `--points` | number of orbit points | 100000 |
| `--frames` | close after this many frames (0: run until the window is closed) | 0 |
