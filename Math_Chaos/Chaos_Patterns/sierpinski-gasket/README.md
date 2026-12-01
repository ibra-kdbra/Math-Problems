# Sierpinski Gasket

![Sierpinski gasket](preview.png)

The Sierpinski triangle (or gasket) is the set left after repeatedly removing the middle quarter of every
triangle. This program does not subdivide triangles: it plays the **chaos game**. Starting from a corner of the
triangle, it repeatedly picks one of the three corners at random and jumps halfway towards it. After the first
few steps every visited point lies (up to pixel rounding) on the Sierpinski triangle, because it is the attractor
of the three maps p -> (p + corner) / 2.

## Algorithm

[`sierpinski.h`](sierpinski.h) works on integer pixel coordinates (the midpoint is rounded down). On a
side x side canvas the corners are (0, 0.065 side), (side - 1, 0.065 side) and (side / 2, 0.931 side), a nearly
equilateral triangle. Visited pixels get a colour gradient that depends on their position.

## Build and run

From the `Chaos_Patterns` folder (see the [index](../README.md)):

```sh
cmake -S . -B build -DCMAKE_BUILD_TYPE=Release && cmake --build build
./build/sierpinski-gasket                              # 1000 x 1000, 2 million points, gasket.ppm
./build/sierpinski-gasket --size 10000 --iterations 500000000 --out gasket-large.ppm   # 300 MB
```

| Option | Meaning | Default |
| --- | --- | --- |
| `--size` | width and height in pixels | 1000 |
| `--iterations` | number of chaos-game steps | 2000000 |
| `--seed` | seed of the random number generator | 1 |
| `--out` | output file | `gasket.ppm` |

Writing the 10000 x 10000 image takes under a second (one buffered binary write); the 500 million steps take
a few seconds.
