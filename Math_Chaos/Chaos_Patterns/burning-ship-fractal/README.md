# Burning Ship Fractal

![Burning Ship](preview.png)

The Burning Ship fractal (Michelitsch and Rössler, 1992) is drawn like the Mandelbrot set, but each step takes
the absolute values of the real and imaginary parts before squaring:

z(n+1) = (|Re z(n)| + i |Im z(n)|)² + c,  z(0) = 0

In real coordinates, with z = x + iy: x' = x² - y² + Re c and y' = 2|x||y| + Im c. The point c belongs to the
fractal when z stays bounded. Taking absolute values breaks the symmetry about the real axis that the Mandelbrot
set has: c and its conjugate behave differently (in the 800 x 800 output, 73 % of the pixels differ from their
mirror image across the real axis). The "ship" that gives the fractal its name sits near c = -1.75 - 0.03i.

## Algorithm

[`burning_ship.h`](burning_ship.h) iterates until |z|² > 4 (bailout radius 2, compared without a square root) or
until the iteration limit. Escaped points are coloured with the smooth escape time n + 1 - log2(log|z|), which
interpolates between the 16 colours of the palette; points that never escape are black. The image covers
[-2, 2] x [-2, 2] with the imaginary axis pointing down, so the ship stands upright.

## Build and run

From the `Chaos_Patterns` folder (see the [index](../README.md)):

```sh
cmake -S . -B build -DCMAKE_BUILD_TYPE=Release && cmake --build build
./build/burning-ship                                  # 800 x 800, burning-ship.ppm, about 0.5 s
./build/burning-ship --size 2000 --iterations 5000 --out ship-large.ppm
```

| Option | Meaning | Default |
| --- | --- | --- |
| `--size` | width and height in pixels | 800 |
| `--iterations` | iterations before a point counts as inside | 1000 |
| `--out` | output file | `burning-ship.ppm` |
