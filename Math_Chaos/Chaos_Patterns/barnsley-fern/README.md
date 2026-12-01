# Barnsley Fern

The **Barnsley fern** is a fractal named after the British mathematician **Michael Barnsley**, who described it in
his book *Fractals Everywhere*. He made it to resemble the black spleenwort, *Asplenium adiantum-nigrum*.

![Barnsley fern](preview.png)

## Construction

The fern is the attractor of an **iterated function system (IFS)** of four **affine maps** of the plane:

| Map | (x', y') | Probability | Role |
| --- | --- | --- | --- |
| f1 | (0, 0.16y) | 1 % | stem |
| f2 | (0.85x + 0.04y, -0.04x + 0.85y + 1.6) | 85 % | successively smaller leaflets |
| f3 | (0.2x - 0.26y, 0.23x + 0.22y + 1.6) | 7 % | largest left-hand leaflet |
| f4 | (-0.15x + 0.28y, 0.26x + 0.24y + 0.44) | 7 % | largest right-hand leaflet |

The tip of the fern is the fixed point of f2, approximately (2.6556, 9.9585); the tips of the lowest two
leaflets are the images of the main tip under f3 and f4. The fixed point of f1 is (0, 0), the base of the stem.
The whole attractor lies in [-2.1820, 2.6558] x [0, 9.9983].

## Algorithm

The **chaos game** starts at (0, 0) and repeatedly applies one of the four maps, chosen at random with the
probabilities above, marking every point it visits. The maps and the choice are in [`fern.h`](fern.h):

```cpp
inline Point step(const Point& p, int r) {   // r is uniform in [0, 100)
    if (r < 1) return f1(p);
    if (r < 86) return f2(p);
    if (r < 93) return f3(p);
    return f4(p);
}
```

[`barnsley-fern.cpp`](barnsley-fern.cpp) scales the bounding box to the requested image height (one scale for
both axes, so the image is about 0.48 times as wide as it is high), plots the points dark green on black and
writes a binary PPM.

## Build and run

From the `Chaos_Patterns` folder (see the [index](../README.md)):

```sh
cmake -S . -B build -DCMAKE_BUILD_TYPE=Release && cmake --build build
./build/barnsley-fern                                   # 485 x 1000, 2 million points, fern.ppm
./build/barnsley-fern --size 10000 --iterations 500000000 --out fern-large.ppm   # 4840 x 10000, 145 MB
```

| Option | Meaning | Default |
| --- | --- | --- |
| `--size` | image height in pixels | 1000 |
| `--iterations` | number of chaos-game steps | 2000000 |
| `--seed` | seed of the random number generator | 1 |
| `--out` | output file | `fern.ppm` |

The default run takes a few hundredths of a second; the large one about a minute and 145 MB of disk.

## References

- [Barnsley, Michael F., Fractals Everywhere, Academic Press, 2014.](https://books.google.com/books/about/Fractals_Everywhere.html?id=-wTjBQAAQBAJ)
- [Weisstein, Eric W. "Barnsley's Fern." MathWorld.](https://mathworld.wolfram.com/BarnsleysFern.html)
