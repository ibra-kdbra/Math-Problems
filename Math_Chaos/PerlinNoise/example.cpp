// Demo for siv::PerlinNoise: writes a 512x512 greyscale octave-noise image as a BMP.
// Adapted from the example of siv::PerlinNoise v3.0.0 (MIT, Copyright (C) 2013-2021 Ryo Suzuki).
//
//   ./example                                       interactive prompts
//   ./example <frequency> <octaves> <seed> [out.bmp]
# include <algorithm>
# include <cerrno>
# include <cstdlib>
# include <iostream>
# include <fstream>
# include <sstream>
# include <string>
# include <vector>
# include "PerlinNoise.hpp"

# pragma pack (push, 1)
struct BMPHeader
{
	std::uint16_t bfType;
	std::uint32_t bfSize;
	std::uint16_t bfReserved1;
	std::uint16_t bfReserved2;
	std::uint32_t bfOffBits;
	std::uint32_t biSize;
	std::int32_t  biWidth;
	std::int32_t  biHeight;
	std::uint16_t biPlanes;
	std::uint16_t biBitCount;
	std::uint32_t biCompression;
	std::uint32_t biSizeImage;
	std::int32_t  biXPelsPerMeter;
	std::int32_t  biYPelsPerMeter;
	std::uint32_t biClrUsed;
	std::uint32_t biClrImportant;
};
static_assert(sizeof(BMPHeader) == 54);
# pragma pack (pop)

struct RGB
{
	double r = 0.0;
	double g = 0.0;
	double b = 0.0;
	constexpr RGB() = default;
	explicit constexpr RGB(double _rgb) noexcept
		: r{ _rgb }, g{ _rgb }, b{ _rgb } {}
	constexpr RGB(double _r, double _g, double _b) noexcept
		: r{ _r }, g{ _g }, b{ _b } {}
};

class Image
{
public:

	Image() = default;

	Image(std::size_t width, std::size_t height)
		: m_data(width* height)
		, m_width{ static_cast<std::int32_t>(width) }
		, m_height{ static_cast<std::int32_t>(height) } {}

	void set(std::int32_t x, std::int32_t y, const RGB& color)
	{
		if (not inBounds(y, x))
		{
			return;
		}

		m_data[static_cast<std::size_t>(y) * m_width + x] = color;
	}

	std::int32_t width() const noexcept { return m_width; }

	std::int32_t height() const noexcept { return m_height; }

	bool saveBMP(const std::string& path)
	{
		const std::int32_t  rowSize = m_width * 3 + m_width % 4;
		const std::uint32_t bmpsize = rowSize * m_height;
		const BMPHeader header =
		{
			0x4d42,
			static_cast<std::uint32_t>(bmpsize + sizeof(BMPHeader)),
			0, 0, sizeof(BMPHeader), 40,
			m_width, m_height, 1, 24,
			0, bmpsize, 0, 0, 0, 0
		};

		if (std::ofstream ofs{ path, std::ios_base::binary })
		{
			ofs.write(reinterpret_cast<const char*>(&header), sizeof(header));

			std::vector<std::uint8_t> line(rowSize);

			for (std::int32_t y = m_height - 1; -1 < y; --y)
			{
				size_t pos = 0;

				for (std::int32_t x = 0; x < m_width; ++x)
				{
					const RGB& col = m_data[static_cast<std::size_t>(y) * m_width + x];
					line[pos++] = ToUint8(col.b);
					line[pos++] = ToUint8(col.g);
					line[pos++] = ToUint8(col.r);
				}

				ofs.write(reinterpret_cast<const char*>(line.data()), line.size());
			}

			ofs.close();
			return not ofs.fail();
		}
		else
		{
			return false;
		}
	}

private:

	std::vector<RGB> m_data;

	std::int32_t m_width = 0, m_height = 0;

	bool inBounds(std::int32_t y, std::int32_t x) const noexcept
	{
		return (0 <= y) && (y < m_height) && (0 <= x) && (x < m_width);
	}

	static constexpr std::uint8_t ToUint8(double x) noexcept
	{
		return (x <= 0.0) ? 0 : (1.0 <= x) ? 255 : static_cast<std::uint8_t>(x * 255.0 + 0.5);
	}
};

namespace
{
	void PrintUsage(std::ostream& os)
	{
		os << "Usage: example                                      (interactive)\n"
			  "       example <frequency> <octaves> <seed> [out.bmp]\n"
			  "  frequency  0.1 .. 64   (8 is a good start)\n"
			  "  octaves    1 .. 16\n"
			  "  seed       0 .. 4294967295\n"
			  "Default output file: f<frequency>o<octaves>_<seed>.bmp\n";
	}

	bool ParseFrequency(const std::string& s, double& value)
	{
		char* end = nullptr;
		errno = 0;
		const double v = std::strtod(s.c_str(), &end);
		if (s.empty() || *end != '\0' || errno != 0 || not (v == v))
		{
			return false;
		}
		value = std::clamp(v, 0.1, 64.0);
		return true;
	}

	bool ParseOctaves(const std::string& s, std::int32_t& value)
	{
		char* end = nullptr;
		errno = 0;
		const long v = std::strtol(s.c_str(), &end, 10);
		if (s.empty() || *end != '\0' || errno != 0)
		{
			return false;
		}
		value = static_cast<std::int32_t>(std::clamp(v, 1L, 16L));
		return true;
	}

	bool ParseSeed(const std::string& s, std::uint32_t& value)
	{
		char* end = nullptr;
		errno = 0;
		const long long v = std::strtoll(s.c_str(), &end, 10);
		if (s.empty() || *end != '\0' || errno != 0 || v < 0 || v > 4294967295LL)
		{
			return false;
		}
		value = static_cast<std::uint32_t>(v);
		return true;
	}

	std::string DefaultFileName(double frequency, std::int32_t octaves, std::uint32_t seed)
	{
		std::stringstream ss;
		ss << 'f' << frequency << 'o' << octaves << '_' << seed << ".bmp";
		return ss.str();
	}

	bool Render(Image& image, double frequency, std::int32_t octaves, std::uint32_t seed, const std::string& path)
	{
		const siv::PerlinNoise perlin{ seed };
		const double fx = (frequency / image.width());
		const double fy = (frequency / image.height());

		for (std::int32_t y = 0; y < image.height(); ++y)
		{
			for (std::int32_t x = 0; x < image.width(); ++x)
			{
				const RGB color(perlin.octave2D_01((x * fx), (y * fy), octaves));
				image.set(x, y, color);
			}
		}

		if (image.saveBMP(path))
		{
			std::cout << "...saved \"" << path << "\"\n";
			return true;
		}
		std::cerr << "...failed to write \"" << path << "\"\n";
		return false;
	}

	// Reads one whitespace-separated token; false on end of input.
	bool Prompt(const char* label, std::string& token)
	{
		std::cout << label << std::flush;
		return static_cast<bool>(std::cin >> token);
	}
}

int main(int argc, char* argv[])
{
	Image image{ 512, 512 };

	if (argc > 1)
	{
		const std::string first = argv[1];
		if (first == "-h" || first == "--help")
		{
			PrintUsage(std::cout);
			return 0;
		}

		double frequency = 0;
		std::int32_t octaves = 0;
		std::uint32_t seed = 0;
		if ((argc != 4 && argc != 5)
			|| not ParseFrequency(argv[1], frequency)
			|| not ParseOctaves(argv[2], octaves)
			|| not ParseSeed(argv[3], seed))
		{
			PrintUsage(std::cerr);
			return 1;
		}

		const std::string path = (argc == 5) ? argv[4] : DefaultFileName(frequency, octaves, seed);
		return Render(image, frequency, octaves, seed, path) ? 0 : 1;
	}

	std::cout << "---------------------------------\n";
	std::cout << "* frequency [0.1 .. 8.0 .. 64.0] \n";
	std::cout << "* octaves   [1 .. 8 .. 16]       \n";
	std::cout << "* seed      [0 .. 2^32-1]        \n";
	std::cout << "---------------------------------\n";

	for (;;)
	{
		std::string token;
		double frequency = 0;
		std::int32_t octaves = 0;
		std::uint32_t seed = 0;

		if (not Prompt("double frequency = ", token) || not ParseFrequency(token, frequency))
		{
			std::cerr << "\nerror: expected a number for the frequency\n";
			return 1;
		}

		if (not Prompt("int32 octaves    = ", token) || not ParseOctaves(token, octaves))
		{
			std::cerr << "\nerror: expected an integer for the octaves\n";
			return 1;
		}

		if (not Prompt("uint32 seed      = ", token) || not ParseSeed(token, seed))
		{
			std::cerr << "\nerror: expected an integer in [0, 4294967295] for the seed\n";
			return 1;
		}

		if (not Render(image, frequency, octaves, seed, DefaultFileName(frequency, octaves, seed)))
		{
			return 1;
		}

		std::string answer;
		if (not Prompt("continue? [y/n] >", answer) || answer != "y")
		{
			std::cout << '\n';
			break;
		}
		std::cout << '\n';
	}
	return 0;
}
