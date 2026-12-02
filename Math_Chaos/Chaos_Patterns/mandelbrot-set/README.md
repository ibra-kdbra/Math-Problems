# Mandelbrot Set

![Mandelbrot set](preview.png)

The Mandelbrot set is the set of complex numbers c for which the orbit of 0 under z -> z² + c stays bounded.
Once |z| > 2 the orbit is known to escape to infinity, so a point is coloured by how many steps it takes to
leave the disc of radius 2 (its *escape time*); points still inside after the iteration limit are taken to be in
the set and drawn black. The set is symmetric about the real axis.

## Algorithm

[`mandelbrot.h`](mandelbrot.h) iterates in single precision and tests |z|² <= 4, which avoids a square root per
step. [`mandelbrot-set.cpp`](mandelbrot-set.cpp) covers the square [-2, 2] x [-2, 2] and colours an escaped
point with green (15n + 42) mod 256 and blue 75, where n is its escape time.

## Build and run

From the `Chaos_Patterns` folder (see the [index](../README.md)):

```sh
cmake -S . -B build -DCMAKE_BUILD_TYPE=Release && cmake --build build
./build/mandelbrot-set                                 # 1024 x 1024, mandelbrot.ppm, under a second
./build/mandelbrot-set --size 2048 --iterations 2048 --out mandelbrot-2048.ppm   # the original render, ~3 s
```

| Option | Meaning | Default |
| --- | --- | --- |
| `--size` | width and height in pixels | 1024 |
| `--iterations` | iterations before a point counts as inside the set | 2048 |
| `--out` | output file | `mandelbrot.ppm` |
