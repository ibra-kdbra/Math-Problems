# Perlin Noise

![Eight octaves of 2D Perlin noise, seed 12345](images/f8o8_12345.png)

A header-only C++17 library for gradient ("Perlin") noise in one, two and three dimensions, with
fractal sums of octaves (fBm), turbulence, ridged noise, seamlessly tiling noise, reproducible seeding
and a permutation state that can be saved and loaded back. Every noise function is `constexpr`. The
library offers two sets of names for the same generator: the native `noise` / `fbm` / `to_hex`
family, and the classic `noise2D_01` / `octave2D` / `normalizedOctave2D` / `reseed` /
`serialize` family (header `PerlinNoise.hpp`).

`example.cpp` renders fractal noise into BMP or PNG images (greyscale or coloured: turbulence,
ridged noise, marble, terrain, hill shading, tileable textures, 3D slices and frame sequences) and
`test.cpp` checks the mathematical properties of the noise.

![Terrain: fBm with the terrain palette and hill shading](images/terrain.png)

Gradient noise is a smooth, random-looking but completely deterministic function. It is the
standard building block of procedural terrain, clouds, marble and wood textures, and of anything
that should look organic rather than geometric.

| File | Contents |
|---|---|
| [`perlin_noise.hpp`](perlin_noise.hpp) | the library: `gnoise::Perlin<Real>` |
| [`PerlinNoise.hpp`](PerlinNoise.hpp) | forwarding header: `gnoise::PerlinNoise`, `gnoise::BasicPerlinNoise<Float>` |
| [`noise_image.hpp`](noise_image.hpp) | renders noise images (modes, palettes, shading, tiling) and writes BMP and PNG files |
| [`example.cpp`](example.cpp) | command-line image generator |
| [`test.cpp`](test.cpp) | property, reference and regression tests |
| [`bench.cpp`](bench.cpp) | nanoseconds per sample of every noise function |

## The mathematics

### Lattice and hash

Space is cut into unit cells by the integer lattice. Every lattice point gets a pseudo-random
gradient, chosen by hashing its coordinates with a permutation $P$ of $0,\dots,255$:

$$
h(i) = P[i], \qquad h(i, j) = P[(h(i) + j) \bmod 256], \qquad h(i, j, k) = P[(h(i, j) + k) \bmod 256].
$$

Only $i \bmod 256$ matters, so the noise repeats every 256 cells along each axis. The permutation
is the whole state of a generator.

### Gradients and the noise value

Inside a cell, a point $\mathbf p$ has offset $\mathbf p - \mathbf c$ from each corner $\mathbf c$.
Each corner contributes the linear function $\mathbf g_{\mathbf c} \cdot (\mathbf p - \mathbf c)$,
where $\mathbf g_{\mathbf c}$ is the corner's gradient:

* **1D**: one of 16 slopes evenly spaced in $[-2, 2]$, $g = (2(h \bmod 16) - 15)/7.5$.
* **2D**: one of 8 directions 45° apart, all of length $\sqrt 2$: $(\pm1, \pm1)$, $(\pm\sqrt2, 0)$,
  $(0, \pm\sqrt2)$.
* **3D**: one of the 12 vectors from a cube's centre to the midpoints of its edges, such as
  $(1, 1, 0)$ or $(0, -1, 1)$, picked with $h \bmod 16$ (four of them appear twice). This is the
  gradient set of Ken Perlin's 2002 *Improved Noise*.

The $2^n$ contributions are blended with multilinear interpolation, but with weights
$s(t_x), s(t_y), s(t_z)$ instead of the raw fractional coordinates, where $s$ is the quintic fade
curve

$$
s(t) = 6t^5 - 15t^4 + 10t^3, \qquad s(0) = 0,\; s(1) = 1,\; s'(0) = s'(1) = s''(0) = s''(1) = 0.
$$

Because the first and second derivatives of $s$ vanish at the cell faces, the noise is twice
continuously differentiable everywhere; a lattice point's gradient is the noise's gradient there.

At a lattice point every offset that receives weight is zero, so **the noise is 0 at every
integer point** and all variation happens in between.

### Ranges

The largest value is reached when every gradient points at the evaluation point. For the gradient
sets above (checked by numerical maximisation over the cell and all gradient choices):

| Function | Range |
|---|---|
| `noise(x)`, `noise(x, y)` | exactly $[-1, 1]$ (the bound is reached at cell centres) |
| `noise(x, y, z)` | $[-1.0364, 1.0364]$; values beyond $\pm 1$ fill a tiny fraction of space |

### Octaves: fractal Brownian motion

One layer of noise has a single dominant feature size. Summing layers of increasing frequency and
decreasing amplitude adds detail at every scale:

$$
\operatorname{fbm}(\mathbf p) = \sum_{k=0}^{n-1} a^k \,\operatorname{noise}(\ell^k \mathbf p),
$$

with $n$ octaves, persistence $a$ (default $1/2$) and lacunarity $\ell$ (default 2). The total
amplitude $A = \sum_k a^k$ bounds $|\operatorname{fbm}|$; `fbm_normalized` divides by it.
`turbulence` sums $a^k |\operatorname{noise}(\ell^k \mathbf p)|$ instead, which creases the noise at
its zero set (the classic look of marble veins and flames), and `ridged` sums
$a^k\,(1 - |\operatorname{noise}(\ell^k \mathbf p)|)^2$, which turns those creases into sharp
crests (mountain ridges, lightning). With $\ell = 2$ the lattice of every octave contains the
integers, so the fBm is also zero at integer points.

### Seamless tiling

Hashing the cell index modulo a period $T$ makes the noise repeat exactly every $T$ cells:
$\operatorname{noise\_tiled}(x + T, \dots) = \operatorname{noise\_tiled}(x, \dots)$, because the cell
after $T - 1$ is cell 0 and every gradient depends on the cell index only. For fractal sums the
frequency factor must be an integer $L$ (the lacunarity is rounded) and octave $k$ uses the period
$T L^k$, so every octave repeats with the period $T$ of the image. `fbm_tiled`, `turbulence_tiled`
and `ridged_tiled` do this in 2D; `noise_tiled` also exists in 1D and 3D.

### Classic API

The classic names are thin wrappers over the same state:

| Classic call | Meaning |
|---|---|
| `noise1D(x)`, `noise2D(x, y)`, `noise3D(x, y, z)` | `noise(...)`; the 3D value is clamped to $[-1, 1]$ |
| `noise1D_01`, `noise2D_01`, `noise3D_01` | $\tfrac12 + \tfrac12 \operatorname{noise}$, in $[0, 1]$ |
| `octave1D/2D/3D(..., n, a = 0.5)` | fBm with $n$ octaves, persistence $a$ and lacunarity 2; may leave $[-1, 1]$ |
| `octave*_11(...)` | the same clamped to $[-1, 1]$ |
| `octave*_01(...)` | clamped, then remapped to $[0, 1]$ |
| `normalizedOctave*(...)` | `octave` divided by $\sum_{k<n} a^k$, within $[-1, 1]$ |
| `normalizedOctave*_01(...)` | normalised, then remapped to $[0, 1]$ |
| `reseed(seed)`, `reseed(engine)` | `set_seed`, `shuffle` |
| `serialize()`, `deserialize(state)` | `permutation()`, `set_permutation(state)` (returns `false` for a non-permutation) |
| `seed_type`, `state_type`, `value_type`, `default_random_engine` | `std::mt19937::result_type`, `std::array<std::uint8_t, 256>`, `Real`, `std::mt19937` |

The 1D and 2D noise are native low-dimensional noise with their own gradient sets, so they are
exactly in $[-1, 1]$ and are $0$ on the integer lattice.

### Seeding

A seed $s$ initialises `std::mt19937` (whose output sequence is fixed by the C++ standard), and
$P$ is the identity permutation shuffled by Fisher-Yates. Bounded random integers are drawn by
rejection (32-bit words below $2^{32} \bmod m$ are discarded before taking the remainder
mod $m$), so every permutation is equally likely and a seed gives the same noise on every
platform and compiler. A default-constructed generator uses the permutation published with
Improved Noise, which reproduces its reference value
$\operatorname{noise}(3.14, 42, 7) = 0.136919958784$.

## Build

Needs a C++17 compiler and make.

```bash
make                  # builds ./example
make CXX=clang++      # any C++17 compiler works
make test             # builds ./perlin_test, renders the reference image and runs all checks
make bench            # builds and runs ./perlin_bench: nanoseconds per sample
make sanitize         # the same tests with AddressSanitizer and UndefinedBehaviorSanitizer
make clean
```

## Run

```bash
./example 8 8 12345                       # frequency 8, 8 octaves, seed 12345 -> f8o8_12345.bmp
./example 8 3 23456 noise.bmp             # explicit output file
./example                                 # asks for frequency, octaves and seed on standard input
./example 6 8 2024 --mode terrain --shade terrain.png
./example 4 7 7 --mode turbulence flame.png
./example 5 6 11 --tile --palette ocean water.png        # seamless texture
./example 5 6 11 --frames 60 --z-step 0.03 slice.png     # 3D slices: slice_0000.png ... slice_0059.png
```

Options (before or after the positional arguments, `--name value` or `--name=value`):

| Option | Meaning |
|---|---|
| `--mode fbm\|turbulence\|ridged\|marble\|terrain` | what a pixel shows (default `fbm`) |
| `--palette grey\|fire\|ocean\|terrain\|sunset\|ice\|marble` | colour map; default `grey` for `fbm`, otherwise the one that goes with the mode |
| `--size N` | image side in pixels, 16 to 4096 (default 512) |
| `--format bmp\|png` | file format; an explicit `.png` / `.bmp` extension in the name wins when `--format` is absent |
| `--shade` | hill shading computed from the values, lit from the upper left |
| `--tile` | seamless image: the frequency is rounded to a whole number of cells |
| `--z Z` | sample a slice of the 3D noise at depth $Z$ |
| `--frames N`, `--z-step S` | write $N$ images, the depth advancing by $S$ (default 0.05) each; names get a `_NNNN` suffix |
| `--help` | usage |

The default image is 512 x 512 pixels. Pixel $(p_x, p_y)$ shows

$$
\text{grey} = \operatorname{round}\!\Big(255 \cdot \operatorname{clamp}\big(\tfrac12 + \tfrac12 \operatorname{fbm}(\mathbf q),\, 0,\, 1\big)\Big),
\qquad \mathbf q = \frac{f}{512}\,\big(p_x + \tfrac12,\; p_y + \tfrac12\big),
$$

so the frequency $f$ is the number of noise cells across the image. The other modes map
$\operatorname{turbulence}$, $\operatorname{ridged}$ (both divided by the total amplitude) or
$\tfrac12 + \tfrac12\sin\!\big(2\pi \cdot 3 p_x/512 + 7\,\operatorname{turbulence}/A\big)$ (marble) to $[0, 1]$ and
colour the value with the palette. PNG files are written without compression; any PNG optimiser
makes them smaller. Frequencies outside $[0.1, 64]$ and octave counts outside $[1, 16]$ are clamped
(with a message); the seed must be an integer in $[0, 4294967295]$. Malformed input or a failed
write exits with status 1.

## Tests

`make test` runs `perlin_test`, which checks:

* the published reference values of Improved Noise, and agreement (to $10^{-12}$) with an
  independent plain transcription of the 2002 algorithm for 20 random permutations;
* zeros at lattice points in 1D, 2D and 3D, and of the fBm;
* the ranges above on 100 000 random samples, and that the 1D bound 1 is attained;
* smoothness: the derivative at a 1D lattice point equals its slope, and one-sided difference
  quotients agree across cell faces;
* the 256-cell period, and safe handling of huge and NaN coordinates;
* seeding, `shuffle`, state round trips through `to_hex` / `from_hex`, rejection of invalid states,
  and a chi-square test that the shuffle is unbiased;
* golden values for seed 12345 and the hash of the 512 x 512 image of `./example 8 8 12345`,
  which is pixel for pixel [`images/f8o8_12345.png`](images/f8o8_12345.png);
* every classic function: ranges, the $[0, 1]$ and clamped mappings, equality with the native fBm,
  normalisation, the reference value $0.136919958784$ through `noise3D`, golden values for seed
  123456 that an independent Python model of the algorithm reproduces, `reseed`,
  `serialize` / `deserialize` round trips and rejection of non-permutations, float instantiation;
* compile-time evaluation (`static_assert` on `constexpr` noise values);
* tiling: exact periodicity in 1D, 2D and 3D and for fBm, turbulence and ridged noise, equality
  with the plain noise for period 256, seam-free images;
* `fbm_grid` is bit-identical to the scalar `fbm` (partial tiles, floats, degenerate sizes);
* the PNG writer against its checksums (CRC-32 and Adler-32 check values), a stored-block decoder
  and the BMP layout; palettes, modes, hill shading and 3D slices.

## Example output

| `./example 8 8 12345` | `./example 8 8 23456` | `./example 8 3 23456` |
|---|---|---|
| ![frequency 8, 8 octaves, seed 12345](images/f8o8_12345.png) | ![frequency 8, 8 octaves, seed 23456](images/f8o8_23456.png) | ![frequency 8, 3 octaves, seed 23456](images/f8o3_23456.png) |

With three octaves the smallest features are $2^2 = 4$ times smaller than a cell; with eight they
reach single pixels.

| `--mode turbulence` | `--mode marble` | `--mode ridged` |
|---|---|---|
| ![turbulence with the fire palette](images/turbulence.png) | ![marble](images/marble.png) | ![ridged noise with the ice palette](images/ridged.png) |

| `--tile` (2 x 2 copies of one image) | `--frames 3 --z-step 0.6` (3D slices) |
|---|---|
| ![a tileable texture repeated two by two](images/tiled-2x2.png) | ![three slices of the 3D noise at increasing depth](images/slices.png) |

## Using the library

Copy `perlin_noise.hpp` into your project; it needs only the standard library.

```cpp
#include <cstdio>
#include "perlin_noise.hpp"

int main() {
    const gnoise::PerlinD perlin{2024u};               // seeded generator (double precision)
    const gnoise::Octaves terrain{6, 0.5, 2.0};        // octaves, persistence, lacunarity

    for (int row = 0; row < 4; ++row) {
        for (int col = 0; col < 6; ++col) {
            const double height = perlin.fbm(col * 0.15, row * 0.15, terrain);
            std::printf("%6.3f ", gnoise::PerlinD::to_unit(height));
        }
        std::printf("\n");
    }
}
```

The classic names work the same way:

```cpp
#include <iostream>
#include "PerlinNoise.hpp"

int main() {
    const gnoise::PerlinNoise::seed_type seed = 123456u;
    const gnoise::PerlinNoise perlin{seed};
    for (int y = 0; y < 5; ++y) {
        for (int x = 0; x < 5; ++x) {
            std::cout << perlin.octave2D_01(x * 0.01, y * 0.01, 4) << '\t';
        }
        std::cout << '\n';
    }
}
```

Tileable noise and batches:

```cpp
const gnoise::PerlinD perlin{7u};
double t = perlin.fbm_tiled(x, y, 4, 4, {6});                     // repeats every 4 cells in x and y
std::vector<double> grid(512 * 512);
perlin.fbm_grid(grid.data(), 512, 512, 0.0, 0.0, 0.02, 0.02, {8}); // row-major, same values as fbm()
constexpr double v = gnoise::PerlinD{}.noise(3.14, 42.0, 7.0);    // evaluated by the compiler
```

### API

`namespace gnoise`, with `Real` = `float` or `double` (`PerlinF`, `PerlinD`; `PerlinNoise` is
`Perlin<double>` and `BasicPerlinNoise<Float>` is `Perlin<Float>`):

| Member | Meaning |
|---|---|
| `Perlin()` | the published reference permutation |
| `explicit Perlin(std::uint32_t seed)`, `set_seed(seed)` | permutation shuffled by `std::mt19937{seed}` |
| `explicit Perlin(URBG&& engine)`, `shuffle(engine)` | shuffled by any generator with 32 or more uniform bits starting at 0 |
| `noise(x)`, `noise(x, y)`, `noise(x, y, z)` | one octave; ranges in the table above |
| `fbm(..., Octaves{n, a, l})` | the fractal sum $\sum_k a^k \operatorname{noise}(\ell^k \mathbf p)$ |
| `fbm_normalized(..., octaves)` | `fbm / total_amplitude(octaves)` |
| `turbulence(..., octaves)` | $\sum_k a^k \lvert\operatorname{noise}(\ell^k \mathbf p)\rvert$ |
| `ridged(..., octaves)` | $\sum_k a^k (1 - \lvert\operatorname{noise}(\ell^k \mathbf p)\rvert)^2$ |
| `noise_tiled(x[, y[, z]], periods...)`, `fbm_tiled`, `turbulence_tiled`, `ridged_tiled` | noise that repeats every `period` cells |
| `fbm_grid(out, w, h, x0, y0, dx, dy, octaves)` | fills a row-major grid, bit for bit the scalar `fbm`, faster |
| `static total_amplitude(octaves)` | $\sum_{k<n} a^k$ |
| `static to_unit(v)` | $\operatorname{clamp}(\tfrac12 + \tfrac12 v, 0, 1)$ |
| `permutation()`, `set_permutation(p)` | read or replace the state (`set_permutation` returns `false` for a non-permutation) |
| `to_hex()`, `static from_hex(text)` | the state as 512 hex digits; `from_hex` returns `std::optional<Perlin>` |
| `==`, `!=` | compare states |

`Octaves` is `{int count = 4; double persistence = 0.5; double lacunarity = 2.0;}`.

## Performance

`make bench` measures process CPU time per sample (best of 9 runs of 2^20 samples, `-O2`, one
core of a shared machine, so treat the absolute numbers as rough):

| ns per sample | noise 1D | noise 2D | noise 3D | fBm 2D, 8 octaves | `fbm_grid`, 8 octaves |
|---|---|---|---|---|---|
| `double`, before the optimisations | 11.5 | 20.5 | 52 | 415 | not available |
| `double`, now | 5.3 | 11.0 | 31 | 81 | 60 |
| `float`, now | 5.3 | 13.5 | 31 | 103 | 78 |

The gains come from a 32-bit integer fast path for splitting a coordinate into cell and offset
(instead of two floating-point floors and a division), from sharing the table look-ups of corners
with a common prefix (14 instead of 24 look-ups in 3D), and from table-driven 2D gradients
instead of a branch. `fbm_grid` additionally hoists the row work out of the column loop and runs
three flat passes over cache-sized tiles (cells, look-ups, arithmetic), which the compiler can
unroll and vectorise; the gather-bound look-ups limit what SIMD can add.

## Related projects

* [LeaPHI](../LeaPHI) grows procedural leaves; noise like this is a natural way to perturb their shapes.
* Docs page: `docs/src/content/docs/math-chaos/perlin-noise.mdx`.
