# Perlin Noise

![Eight octaves of 2D Perlin noise, seed 12345](images/f8o8_12345.png)

A header-only C++17 library for gradient ("Perlin") noise in one, two and three dimensions, with
fractal sums of octaves (fBm), turbulence, reproducible seeding and a permutation state that can be
saved and restored. `example.cpp` renders 2D fractal noise into greyscale BMP images and `test.cpp`
checks the mathematical properties of the noise.

Gradient noise is a smooth, random-looking but completely deterministic function. It is the
standard building block of procedural terrain, clouds, marble and wood textures, and of anything
that should look organic rather than geometric.

| File | Contents |
|---|---|
| [`perlin_noise.hpp`](perlin_noise.hpp) | the library: `gnoise::Perlin<Real>` |
| [`noise_image.hpp`](noise_image.hpp) | renders a noise image and writes 24-bit BMP files |
| [`example.cpp`](example.cpp) | command-line image generator |
| [`test.cpp`](test.cpp) | property, reference and regression tests |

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
its zero set (the classic look of marble veins and flames). With $\ell = 2$ the lattice of every
octave contains the integers, so the fBm is also zero at integer points.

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
make sanitize         # the same tests with AddressSanitizer and UndefinedBehaviorSanitizer
make clean
```

## Run

```bash
./example 8 8 12345              # frequency 8, 8 octaves, seed 12345 -> f8o8_12345.bmp
./example 8 3 23456 noise.bmp    # explicit output file
./example                        # asks for frequency, octaves and seed on standard input
```

The image is 512 x 512 pixels. Pixel $(p_x, p_y)$ shows

$$
\text{grey} = \operatorname{round}\!\Big(255 \cdot \operatorname{clamp}\big(\tfrac12 + \tfrac12 \operatorname{fbm}(\mathbf q),\, 0,\, 1\big)\Big),
\qquad \mathbf q = \frac{f}{512}\,\big(p_x + \tfrac12,\; p_y + \tfrac12\big),
$$

so the frequency $f$ is the number of noise cells across the image. Frequencies outside
$[0.1, 64]$ and octave counts outside $[1, 16]$ are clamped (with a message); the seed must be an
integer in $[0, 4294967295]$. Malformed input or a failed write exits with status 1.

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
  which is pixel for pixel [`images/f8o8_12345.png`](images/f8o8_12345.png).

## Example output

| `./example 8 8 12345` | `./example 8 8 23456` | `./example 8 3 23456` |
|---|---|---|
| ![frequency 8, 8 octaves, seed 12345](images/f8o8_12345.png) | ![frequency 8, 8 octaves, seed 23456](images/f8o8_23456.png) | ![frequency 8, 3 octaves, seed 23456](images/f8o3_23456.png) |

With three octaves the smallest features are $2^2 = 4$ times smaller than a cell; with eight they
reach single pixels.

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

### API

`namespace gnoise`, with `Real` = `float` or `double` (`PerlinF`, `PerlinD`):

| Member | Meaning |
|---|---|
| `Perlin()` | the published reference permutation |
| `explicit Perlin(std::uint32_t seed)`, `set_seed(seed)` | permutation shuffled by `std::mt19937{seed}` |
| `explicit Perlin(URBG&& engine)`, `shuffle(engine)` | shuffled by any generator with 32 or more uniform bits starting at 0 |
| `noise(x)`, `noise(x, y)`, `noise(x, y, z)` | one octave; ranges in the table above |
| `fbm(..., Octaves{n, a, l})` | the fractal sum $\sum_k a^k \operatorname{noise}(\ell^k \mathbf p)$ |
| `fbm_normalized(..., octaves)` | `fbm / total_amplitude(octaves)` |
| `turbulence(..., octaves)` | $\sum_k a^k \lvert\operatorname{noise}(\ell^k \mathbf p)\rvert$ |
| `static total_amplitude(octaves)` | $\sum_{k<n} a^k$ |
| `static to_unit(v)` | $\operatorname{clamp}(\tfrac12 + \tfrac12 v, 0, 1)$ |
| `permutation()`, `set_permutation(p)` | read or replace the state (`set_permutation` returns `false` for a non-permutation) |
| `to_hex()`, `static from_hex(text)` | the state as 512 hex digits; `from_hex` returns `std::optional<Perlin>` |
| `==`, `!=` | compare states |

`Octaves` is `{int count = 4; double persistence = 0.5; double lacunarity = 2.0;}`.

## Related projects

* [LeaPHI](../LeaPHI) grows procedural leaves; noise like this is a natural way to perturb their shapes.
* Docs page: `docs/src/content/docs/math-chaos/perlin-noise.mdx`.
