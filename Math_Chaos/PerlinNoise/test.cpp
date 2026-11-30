// Tests for PerlinNoise.hpp. Independent of NDEBUG. Run with `make test`.
//
//   ./perlin_test              library tests
//   ./perlin_test image.bmp    also checks that image.bmp is the 512x512
//                              frequency 8, octaves 8, seed 12345 image
//                              (the committed images/f8o8_12345.png)
# include <cmath>
# include <cstdint>
# include <cstdio>
# include <fstream>
# include <iostream>
# include <iterator>
# include <random>
# include <string>
# include <vector>
# include "PerlinNoise.hpp"

namespace
{
	int failures = 0;
	int checks = 0;

	void Check(bool ok, const char* what, int line)
	{
		++checks;
		if (not ok)
		{
			++failures;
			std::cerr << "test.cpp:" << line << ": FAILED: " << what << '\n';
		}
	}

# define CHECK(cond) Check((cond), #cond, __LINE__)

	bool Near(double a, double b, double tol = 1e-12)
	{
		return std::fabs(a - b) <= tol;
	}

	// Same quantisation as Image::ToUint8 in example.cpp.
	std::uint8_t ToUint8(double x)
	{
		return (x <= 0.0) ? 0 : (1.0 <= x) ? 255 : static_cast<std::uint8_t>(x * 255.0 + 0.5);
	}

	// FNV-1a over the grey values of an image, rows top to bottom.
	std::uint64_t Fnv1a(const std::vector<std::uint8_t>& bytes)
	{
		std::uint64_t h = 1469598103934665603ull;
		for (const std::uint8_t b : bytes)
		{
			h ^= b;
			h *= 1099511628211ull;
		}
		return h;
	}

	// Grey values of the example image for (frequency 8, octaves 8, seed 12345).
	std::vector<std::uint8_t> ReferenceImage()
	{
		const siv::PerlinNoise perlin{ 12345u };
		const std::int32_t size = 512;
		const double f = 8.0 / size;
		std::vector<std::uint8_t> grey;
		grey.reserve(size * size);
		for (std::int32_t y = 0; y < size; ++y)
		{
			for (std::int32_t x = 0; x < size; ++x)
			{
				grey.push_back(ToUint8(perlin.octave2D_01(x * f, y * f, 8)));
			}
		}
		return grey;
	}

	// Hash of images/f8o8_12345.png converted to 8-bit grey
	// (checked with ImageMagick: `convert images/f8o8_12345.png -depth 8 gray:-`).
	constexpr std::uint64_t GoldenF8O8Seed12345 = 0x051f85901f6dce1bull;

	void TestLatticeZeros()
	{
		const siv::PerlinNoise perlin{ 12345u };
		// Improved Noise is zero at every integer lattice point in 3D.
		for (int i = -3; i <= 3; ++i)
		{
			for (int j = -2; j <= 2; ++j)
			{
				CHECK(perlin.noise3D(i, j, 7 - i) == 0.0);
			}
		}
		CHECK(perlin.noise3D(3, 5, 7) == 0.0);
		CHECK(perlin.noise3D(255, 256, 1000) == 0.0);
		// ...and not zero in between.
		CHECK(perlin.noise3D(0.5, 0.25, 0.75) != 0.0);
	}

	void TestRanges()
	{
		const siv::PerlinNoise perlin{ 2024u };
		std::mt19937 rng{ 7u };
		std::uniform_real_distribution<double> coord{ -100.0, 100.0 };

		bool n1 = true, n2 = true, n3 = true, z1 = true, z2 = true, z3 = true;
		bool o11 = true, o01 = true, norm = true, norm01 = true;
		double max_abs = 0.0;
		for (int k = 0; k < 100000; ++k)
		{
			const double x = coord(rng), y = coord(rng), z = coord(rng);
			const double a = perlin.noise1D(x), b = perlin.noise2D(x, y), c = perlin.noise3D(x, y, z);
			n1 = n1 && -1.0 <= a && a <= 1.0;
			n2 = n2 && -1.0 <= b && b <= 1.0;
			n3 = n3 && -1.0 <= c && c <= 1.0;
			max_abs = std::max(max_abs, std::fabs(c));
			const double a01 = perlin.noise1D_01(x), b01 = perlin.noise2D_01(x, y), c01 = perlin.noise3D_01(x, y, z);
			z1 = z1 && 0.0 <= a01 && a01 <= 1.0;
			z2 = z2 && 0.0 <= b01 && b01 <= 1.0;
			z3 = z3 && 0.0 <= c01 && c01 <= 1.0;
			const double d = perlin.octave3D_11(x, y, z, 6), e = perlin.octave3D_01(x, y, z, 6);
			o11 = o11 && -1.0 <= d && d <= 1.0;
			o01 = o01 && 0.0 <= e && e <= 1.0;
			const double f = perlin.normalizedOctave2D(x, y, 5), g = perlin.normalizedOctave2D_01(x, y, 5);
			norm = norm && -1.0 <= f && f <= 1.0;
			norm01 = norm01 && 0.0 <= g && g <= 1.0;
		}
		CHECK(n1);
		CHECK(n2);
		CHECK(n3);
		CHECK(z1);
		CHECK(z2);
		CHECK(z3);
		CHECK(o11);
		CHECK(o01);
		CHECK(norm);
		CHECK(norm01);
		CHECK(max_abs > 0.5);  // the noise actually uses its range
	}

	void TestSeedsAndSerialization()
	{
		siv::PerlinNoise a{ std::mt19937{ 67890u } };
		siv::PerlinNoise b;
		CHECK(a.serialize() != b.serialize());
		b.deserialize(a.serialize());
		CHECK(a.serialize() == b.serialize());
		CHECK(a.octave3D(0.1, 0.2, 0.3, 4) == b.octave3D(0.1, 0.2, 0.3, 4));

		a.reseed(12345u);
		b.reseed(12345u);
		CHECK(a.octave3D(0.1, 0.2, 0.3, 4) == b.octave3D(0.1, 0.2, 0.3, 4));

		const siv::PerlinNoise c{ 12346u };
		CHECK(a.noise3D(0.1, 0.2, 0.3) != c.noise3D(0.1, 0.2, 0.3));

		// The permutation is a permutation of 0..255.
		std::vector<int> seen(256, 0);
		for (const std::uint8_t v : a.serialize())
		{
			++seen[v];
		}
		bool all_once = true;
		for (const int n : seen)
		{
			all_once = all_once && n == 1;
		}
		CHECK(all_once);
	}

	void TestGoldenValues()
	{
		// Ken Perlin's reference permutation (default constructor).
		const siv::PerlinNoise reference;
		CHECK(Near(reference.noise3D(3.14, 42.0, 7.0), 0.13691995878400012));
		CHECK(Near(reference.noise3D(0.5, 0.5, 0.5), -0.25));

		// Seeded: the permutation comes from std::mt19937 and the library's own shuffle,
		// so these values are the same on every platform.
		const siv::PerlinNoise seeded{ 12345u };
		const auto& perm = seeded.serialize();
		CHECK(perm[0] == 92 && perm[1] == 65 && perm[2] == 117 && perm[255] == 103);
		CHECK(Near(seeded.noise3D(0.1, 0.2, 0.3), -0.11166217855928318));
		CHECK(Near(seeded.noise3D(1.5, 2.25, -3.75), 0.38258171081542969));
		CHECK(Near(seeded.noise2D(10.3, -4.7), 0.000124047184598991));
		CHECK(Near(seeded.octave2D_01(1.23, 4.56, 8), 0.52311115668808894));
	}

	std::vector<std::uint8_t> ReadBmpGrey(const std::string& path, bool& ok)
	{
		ok = false;
		std::ifstream in{ path, std::ios::binary };
		std::vector<char> data{ std::istreambuf_iterator<char>(in), std::istreambuf_iterator<char>() };
		if (data.size() < 54 || data[0] != 'B' || data[1] != 'M')
		{
			return {};
		}
		auto u32 = [&](std::size_t o) {
			return static_cast<std::uint32_t>(static_cast<unsigned char>(data[o]))
				| static_cast<std::uint32_t>(static_cast<unsigned char>(data[o + 1])) << 8
				| static_cast<std::uint32_t>(static_cast<unsigned char>(data[o + 2])) << 16
				| static_cast<std::uint32_t>(static_cast<unsigned char>(data[o + 3])) << 24;
		};
		const std::uint32_t offset = u32(10), width = u32(18), height = u32(22);
		const std::uint32_t row = (width * 3 + 3) & ~3u;
		if (width != 512 || height != 512 || data.size() < offset + std::size_t(row) * height)
		{
			return {};
		}
		std::vector<std::uint8_t> grey;
		grey.reserve(std::size_t(width) * height);
		for (std::uint32_t y = 0; y < height; ++y)
		{
			const std::size_t base = offset + std::size_t(height - 1 - y) * row;   // bottom-up rows
			for (std::uint32_t x = 0; x < width; ++x)
			{
				const auto b = static_cast<std::uint8_t>(data[base + 3 * x]);
				const auto g = static_cast<std::uint8_t>(data[base + 3 * x + 1]);
				const auto r = static_cast<std::uint8_t>(data[base + 3 * x + 2]);
				if (b != g || g != r)
				{
					return {};
				}
				grey.push_back(b);
			}
		}
		ok = true;
		return grey;
	}
}

int main(int argc, char* argv[])
{
	TestLatticeZeros();
	TestRanges();
	TestSeedsAndSerialization();
	TestGoldenValues();

	const std::uint64_t hash = Fnv1a(ReferenceImage());
	std::printf("reference image hash: 0x%016llx\n", static_cast<unsigned long long>(hash));
	CHECK(hash == GoldenF8O8Seed12345);

	if (argc > 1)
	{
		bool ok = false;
		const std::vector<std::uint8_t> grey = ReadBmpGrey(argv[1], ok);
		CHECK(ok);
		CHECK(Fnv1a(grey) == GoldenF8O8Seed12345);
	}

	if (failures)
	{
		std::cerr << failures << " of " << checks << " checks failed\n";
		return 1;
	}
	std::cout << "All " << checks << " checks passed\n";
	return 0;
}
