# siv::PerlinNoise

![noise](images/top.png)

**siv::PerlinNoise** is a header-only Perlin noise library for modern C++ (C++17/20).
The implementation is based on Ken Perlin's [Improved Noise](https://cs.nyu.edu/~perlin/noise/).

It is part of the Math_Chaos collection as the reference for *gradient noise*: a smooth, random-looking
but fully deterministic function, the building block of procedural terrain, clouds and organic textures.
`example.cpp` turns it into greyscale images, and `test.cpp` checks its mathematical properties.

## Origin and licence

`PerlinNoise.hpp` is [siv::PerlinNoise](https://github.com/Reputeless/PerlinNoise) v3.0.0 by Ryo Suzuki,
included unchanged under the MIT licence in [`LICENSE`](LICENSE). `example.cpp` is adapted from the
upstream example (command-line arguments and input checking added); `test.cpp` and the `Makefile` were
written for this repository.

## Features

* 1D / 2D / 3D noise
* octave noise
* initial seed
* produce the same output on any platform (except for floating point errors)

## The math

**Gradient lattice.** Space is divided into unit cubes. Each integer lattice point gets a pseudo-random
gradient: its coordinates are hashed through a permutation of 0..255 (shuffled from the seed), and the
hash picks one of 12 directions to the edges of a cube, such as (1, 1, 0) or (0, -1, 1). For a point `p`
inside a cube, each of the 8 corners contributes the dot product of its gradient with the offset `p - corner`.
At a lattice point every offset that matters is zero, so **the noise is 0 at every integer point** and the
variation happens in between.

**Fade curve.** The 8 contributions are blended with trilinear interpolation, but the interpolation weight
is not the raw fractional coordinate `t`. It is

    fade(t) = 6t^5 - 15t^4 + 10t^3

which goes from 0 to 1 with zero first *and* second derivatives at both ends, so the noise has no visible
creases at the cube faces (Perlin's 2002 improvement over the original `3t^2 - 2t^3`).

**Octaves (fractal Brownian motion).** One noise layer is smooth and blobby. `octave*D` sums layers of
doubling frequency and shrinking amplitude:

    octave(x) = sum over i = 0 .. octaves-1 of  persistence^i * noise(2^i * x)

With the default persistence 0.5 each octave adds detail at half the amplitude of the previous one. The
`_11` and `_01` variants clamp the sum to [-1, 1] or [0, 1]; the `normalizedOctave*` variants divide by the
maximum amplitude `sum persistence^i` instead.

`noise1D(x)` and `noise2D(x, y)` are `noise3D` evaluated at fixed offsets in the unused coordinates, so
unlike `noise3D` they are not zero at integer points.

## Build

Needs a C++17 compiler and make.

```bash
make                  # builds ./example with $(CXX) -std=c++17 -O2 -Wall -Wextra -Wpedantic
make CXX=clang++      # any compiler works
make test             # builds ./perlin_test and runs all tests
make clean
```

## Run

```bash
./example 8 8 12345              # frequency 8, 8 octaves, seed 12345 -> f8o8_12345.bmp
./example 8 3 23456 noise.bmp    # explicit output file
./example                        # interactive: asks for frequency, octaves and seed, then "continue? [y/n]"
```

The image is 512 x 512 pixels and shows `octave2D_01(x * frequency / 512, y * frequency / 512, octaves)`
as grey levels. The frequency is clamped to [0.1, 64] and the octaves to [1, 16]; the seed must be in
[0, 4294967295]. Invalid input or a failed write exits with status 1.

## Tests

`make test` runs `perlin_test`, which checks that `noise3D` is zero on integer lattice points, that 100 000
random samples of every noise variant stay in their documented range, that serialization and reseeding
reproduce the same noise, a few golden values (including Ken Perlin's reference value
`noise(3.14, 42, 7) = 0.136919958784`), and that the example image for `8 8 12345` is pixel for pixel
the committed `images/f8o8_12345.png`. Changing the permutation table or the fade curve makes it fail.

## Example output

```txt
frequency = 8.0
octaves = 8
seed = 12345
```

![noise](images/f8o8_12345.png)

---

```txt
frequency = 8.0
octaves = 8
seed = 23456
```

![noise](images/f8o8_23456.png)

---

```txt
frequency = 8.0
octaves = 3
seed = 23456
```

![noise](images/f8o3_23456.png)

## Usage in your own code

```cpp
# include <iostream>
# include "PerlinNoise.hpp"

int main()
{
	const siv::PerlinNoise::seed_type seed = 123456u;

	const siv::PerlinNoise perlin{ seed };

	for (int y = 0; y < 5; ++y)
	{
		for (int x = 0; x < 5; ++x)
		{
			const double noise = perlin.octave2D_01((x * 0.01), (y * 0.01), 4);

			std::cout << noise << '\t';
		}

		std::cout << '\n';
	}
}
```

## API summary

From the upstream README; see [siv::PerlinNoise](https://github.com/Reputeless/PerlinNoise) for the full documentation.

### `template <class Float> class BasicPerlinNoise`

* Typedefs
  * `using PerlinNoise = BasicPerlinNoise<double>;`
  * `using state_type = std::array<std::uint8_t, 256>;`
  * `using value_type = Float;`
  * `using default_random_engine = std::mt19937;`
  * `using seed_type = typename default_random_engine::result_type;`
* Constructors
  * `constexpr BasicPerlinNoise();`
  * `BasicPerlinNoise(seed_type seed);`
  * `BasicPerlinNoise(URBG&& urbg);`
* Reseed
  * `void reseed(seed_type seed);`
  * `void reseed(URBG&& urbg);`
* Serialization
  * `constexpr const state_type& serialize() const noexcept;`
  * `constexpr void deserialize(const state_type& state) noexcept;`
* Noise (The result is **in the range [-1, 1]**)
  * `value_type noise1D(value_type x) const noexcept;`
  * `value_type noise2D(value_type x, value_type y) const noexcept;`
  * `value_type noise3D(value_type x, value_type y, value_type z) const noexcept;`
* Noise (The result is **remapped to the range [0, 1]**)
  * `value_type noise1D_01(value_type x) const noexcept;`
  * `value_type noise2D_01(value_type x, value_type y) const noexcept;`
  * `value_type noise3D_01(value_type x, value_type y, value_type z) const noexcept;`
* Octave noise (The result **can be out of the range [-1, 1]**)
  * `value_type octave1D(value_type x, std::int32_t octaves, value_type persistence = value_type(0.5)) const noexcept;`
  * `value_type octave2D(value_type x, value_type y, std::int32_t octaves, value_type persistence = value_type(0.5)) const noexcept;`
  * `value_type octave3D(value_type x, value_type y, value_type z, std::int32_t octaves, value_type persistence = value_type(0.5)) const noexcept;`
* Octave noise (The result is **clamped to the range [-1, 1]**)
  * `value_type octave1D_11(value_type x, std::int32_t octaves, value_type persistence = value_type(0.5)) const noexcept;`
  * `value_type octave2D_11(value_type x, value_type y, std::int32_t octaves, value_type persistence = value_type(0.5)) const noexcept;`
  * `value_type octave3D_11(value_type x, value_type y, value_type z, std::int32_t octaves, value_type persistence = value_type(0.5)) const noexcept;`
* Octave noise (The result is **clamped and remapped to the range [0, 1]**)
  * `value_type octave1D_01(value_type x, std::int32_t octaves, value_type persistence = value_type(0.5)) const noexcept;`
  * `value_type octave2D_01(value_type x, value_type y, std::int32_t octaves, value_type persistence = value_type(0.5)) const noexcept;`
  * `value_type octave3D_01(value_type x, value_type y, value_type z, std::int32_t octaves, value_type persistence = value_type(0.5)) const noexcept;`
* Octave noise (The result is **normalized to the range [-1, 1]**)
  * `value_type normalizedOctave1D(value_type x, std::int32_t octaves, value_type persistence = value_type(0.5)) const noexcept;`
  * `value_type normalizedOctave2D(value_type x, value_type y, std::int32_t octaves, value_type persistence = value_type(0.5)) const noexcept;`
  * `value_type normalizedOctave3D(value_type x, value_type y, value_type z, std::int32_t octaves, value_type persistence = value_type(0.5)) const noexcept;`
* Octave noise (The result is **normalized and remapped to the range [0, 1]**)
  * `value_type normalizedOctave1D_01(value_type x, std::int32_t octaves, value_type persistence = value_type(0.5)) const noexcept;`
  * `value_type normalizedOctave2D_01(value_type x, value_type y, std::int32_t octaves, value_type persistence = value_type(0.5)) const noexcept;`
  * `value_type normalizedOctave3D_01(value_type x, value_type y, value_type z, std::int32_t octaves, value_type persistence = value_type(0.5)) const noexcept;`

## Related projects

* [LeaPHI](../LeaPHI) grows procedural leaves; noise like this is a natural way to perturb its shapes.
* Docs page: [Perlin Noise](https://github.com/ibra-kdbra/Math-Problems/blob/main/docs/src/content/docs/math-chaos/perlin-noise.mdx).
