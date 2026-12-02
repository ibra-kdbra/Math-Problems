# Multithreaded Buddhabrot Computation

Rendering fractals with the [Buddhabrot technique](https://en.wikipedia.org/wiki/Buddhabrot) discovered by [Melinda Green](http://superliminal.com/fractals/).

A C++17 command-line program: it runs without a window, uses all CPU cores and writes a greyscale BMP image.

## The math

For a starting point `c` in the complex plane, iterate `z -> f(z) + c` from `z = 0`. Points whose orbit
leaves the disc of radius `threshold` are *escaping* points. A Mandelbrot image colours `c` by how fast it
escapes; a Buddhabrot instead draws the *orbits*: every escaping `c` adds one hit to each pixel that its
orbit `z1, z2, ...` passes through. The image is the density of those hits.

Three maps are built in (`--formula`); each has a matching hint file in `data/`:

| `--formula`         | map                  | hint file                  |
|---------------------|----------------------|----------------------------|
| `chesnut` (default) | `z^2 + z + c`        | `data/chesnut_hints.bin`   |
| `mandelbrot`        | `z^2 + c`            | `data/mandelbrot_hints.bin`|
| `rabbit`            | `z^3 + 2 z^2 + c`    | `data/rabbit_hints.bin`    |

Only orbits that escape after more than `min_depth` and fewer than `depth` iterations are drawn (10 000
and 100 000 by default), which keeps the long, slowly escaping orbits that give the fine structure.

### Hints

Such points are rare, so an optimization is implemented to find "hint" points, i.e. points that are likely
to produce viable samples. The hint pass iterates the starting point of every pixel until it escapes or
reaches the maximum depth and keeps the ones that escape between the minimum and maximum depth. The
sampling threads then repeatedly pick a random hint, move it by a random "fuzz" amount (up to 1e-5) in
the real and imaginary directions, and iterate it as a candidate point.

One hint file can be reused for many renders. It does not have to match the image parameters exactly,
especially the resolution: it just needs to provide good candidate points. The hint pass over 1024 x 1024
pixels at depth 100 000 iterates a million starting points (about 30 s with 4 threads at -O2), so the program loads the shipped hint file by default and
only runs the hint pass with `--recompute-hints` or when the file cannot be read. Hint files are raw
arrays of `(re, im)` pairs of little-endian 64-bit doubles.

### Colouring

The hit counts are turned into grey levels by histogram equalisation weighted by hits: the pixels are
sorted by hit count and cut into 255 groups that each hold about 1/255 of all hits. A pixel's level is
the number of cuts below its count (0 to 255), and the image uses `255 - level`, so pixels with no hits
are **white** and the most visited pixels are black.

## Build

Needs make and a C++17 compiler with `<filesystem>` (g++ 9 or newer, clang++ 9 or newer).

```bash
make            # builds bin/buddhabrotter with -O2 -Wall -Wextra
make test       # builds and runs the unit tests
make clean      # removes bin/
```

## Run

From this directory:

```bash
./bin/buddhabrotter                       # default: chesnut formula, all cores but one
./bin/buddhabrotter --threads 4
./bin/buddhabrotter --samples 2000        # quick preview (a few seconds)
./bin/buddhabrotter --formula mandelbrot --out images/mandelbrot.bmp
make run                                  # same as ./bin/buddhabrotter
```

| option              | meaning                                                                  |
|---------------------|--------------------------------------------------------------------------|
| `--threads N`       | number of threads (default: hardware threads - 1, at least 1)            |
| `--formula NAME`    | `chesnut`, `mandelbrot` or `rabbit` (see the table above)                 |
| `--hints PATH`      | hint file to load (default `data/<formula>_hints.bin`)                    |
| `--recompute-hints` | run the hint pass instead of loading the hint file                       |
| `--hints-out PATH`  | save the hints found by the hint pass to `PATH`                           |
| `--samples N`       | starting points sampled per thread (default 100 000)                     |
| `--out PATH`        | output image (default `images/<formula>.bmp`; directories are created)   |

The program prints its progress and exits with status 1 on a usage error, when no hints are available,
or when the image cannot be written. The files in `data/` are never modified unless `--hints-out` names
one of them. Each thread is seeded with its index, so the same options always give the same image.

**Runtime.** With the default parameters each thread samples 100 000 starting points; with 4 threads
the render took about 1.5 minutes on a 4-core machine. `--samples 2000` gives a noisy preview in seconds. A full hint pass
(`--recompute-hints`) adds about 30 s on 4 threads; it reproduces `data/chesnut_hints.bin` exactly.

**Parameters.** Image size (`dim`, 1024), iteration depths, escape radius, fuzz and the view rectangle
(Re z in [-2.2, 0.3), Im z in [-1.25, 1.25)) are set in `params.h`. The image is drawn with the real axis
running down the picture, which turns the figure upright.

## Sample output

![Sample output 0](../../docs/src/assets/imgs/buddhabrot_computation/sample_0.jpg)
![Sample output 1](../../docs/src/assets/imgs/buddhabrot_computation/sample_1.jpg)
![Sample output 2](../../docs/src/assets/imgs/buddhabrot_computation/sample_2.jpg)
![Sample output 3](../../docs/src/assets/imgs/buddhabrot_computation/sample_3.jpg)

## Credits

The Buddhabrot technique is due to Melinda Green. The BMP output is written by the small `bmp_writer.h`
in this directory.
