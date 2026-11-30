// Unit tests for the Buddhabrot renderer. Run from the project directory:
//   make test
#include "worker.h"

#include <cstdio>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <iterator>
#include <random>
#include <stdexcept>
#include <string>
#include <vector>

namespace fs = std::filesystem;

static int failures = 0;
static int checks = 0;

#define CHECK(cond)                                                                 \
    do {                                                                            \
        ++checks;                                                                   \
        if (!(cond)) {                                                              \
            ++failures;                                                             \
            std::cerr << __FILE__ << ":" << __LINE__ << ": CHECK failed: " #cond "\n"; \
        }                                                                           \
    } while (0)

static void test_complex()
{
    const Complex z = Complex{1, 2} * Complex{3, -1};   // (1+2i)(3-i) = 5+5i
    CHECK(z.r == 5.0 && z.i == 5.0);
    const Complex s = Complex{1, 2} + Complex{3, -1};
    CHECK(s.r == 4.0 && s.i == 1.0);
    CHECK(Complex(3, 4).magnitude2() == 25.0);
}

static void test_escaped()
{
    const Params saved = p;
    p.threshold = 5.0;
    CHECK(!escaped(Complex{3, 4}));            // |z| = 5 is not outside the radius
    CHECK(escaped(Complex{3, 4.000001}));
    p = saved;
}

static void test_iteration()
{
    const Params saved = p;
    p.formula = Formula::mandelbrot;
    p.threshold = 2.0;

    // c = 0 is a fixed point of z^2 + c.
    Complex z{0, 0};
    for (int k = 0; k < 1000; k++) recurse(z, Complex{0, 0});
    CHECK(!escaped(z));

    // c = 1: 0 -> 1 -> 2 -> 5, outside radius 2 after 3 iterations.
    z = Complex{0, 0};
    int n = 0;
    while (!escaped(z) && n < 10) { recurse(z, Complex{1, 0}); n++; }
    CHECK(n == 3);

    // The default formula is z^2 + z + c: one step from z = 1, c = 1 gives 3.
    p.formula = Formula::chesnut;
    z = Complex{1, 0};
    recurse(z, Complex{1, 0});
    CHECK(z.r == 3.0 && z.i == 0.0);

    // Rabbit: z^3 + 2 z^2 + c; from z = 1, c = 0 gives 3.
    p.formula = Formula::rabbit;
    z = Complex{1, 0};
    recurse(z, Complex{0, 0});
    CHECK(z.r == 3.0 && z.i == 0.0);
    p = saved;
}

static void test_pixel_mapping()
{
    const double pixel = p.x_range / p.dim;

    // Round trip: the pixel of get_x(i) is i, and x lies within one pixel of get_x(get_i(x)).
    for (int i : {0, 1, p.dim / 2, p.dim - 1})
        CHECK(get_i(get_x(i)) == i);
    for (double x : {-2.0, -1.234567, 0.0, 0.29})
        CHECK(get_x(get_i(x)) <= x && x - get_x(get_i(x)) < pixel);

    // Points just outside the view are rejected, not folded into row/column 0.
    CHECK(!in_bounds(get_i(-p.offset_x - 1e-6)));
    CHECK(!in_bounds(get_j(-p.offset_y - 1e-6)));
    CHECK(in_bounds(get_i(-p.offset_x)));
    CHECK(get_i(-p.offset_x) == 0);
    CHECK(!in_bounds(get_i(p.x_range - p.offset_x)));
    CHECK(!in_bounds(get_j(p.y_range - p.offset_y)));
    CHECK(get_i(1e300) == p.dim && get_i(-1e300) == -1);
}

static void test_histogram()
{
    CHECK(calculate_histogram_interval(std::vector<long>(255, 1)) == 1);
    CHECK(calculate_histogram_interval(std::vector<long>(10, 0)) == 0);

    std::vector<long> points;
    for (long k = 0; k < 10000; k++) points.push_back((k * 7919) % 1000);
    const auto bp = histogram_breakpoints(points);
    CHECK(!bp.empty());
    CHECK(bp.size() <= 256);
    bool monotonic = true;
    for (std::size_t k = 1; k < bp.size(); k++) monotonic = monotonic && bp[k - 1] <= bp[k];
    CHECK(monotonic);

    CHECK(histogram_level(0, bp) == 0);              // empty pixels stay white
    CHECK(histogram_level(999, bp) > 200);
    int previous = 0;
    bool non_decreasing = true;
    for (long v = 0; v < 1000; v++)
    {
        const int level = histogram_level(v, bp);
        non_decreasing = non_decreasing && level >= previous && level <= 255;
        previous = level;
    }
    CHECK(non_decreasing);

    // Fewer hits than grey levels: every pixel is its own breakpoint, level is clamped.
    std::vector<long> many(1000, 0);
    for (long k = 0; k < 300; k++) many[k] = k + 1;
    CHECK(histogram_level(1000000, histogram_breakpoints(many)) <= 255);
}

static fs::path temp_dir()
{
    const fs::path dir = fs::temp_directory_path() / ("buddhabrot_test_" + std::to_string(std::random_device{}()));
    fs::create_directories(dir);
    return dir;
}

static void test_hint_files(const fs::path& dir)
{
    Worker w;
    CHECK(w.read_hints_from_file("data/chesnut_hints.bin"));
    CHECK(w.get_hints().size() == 36);              // 576 bytes / 16
    CHECK(w.read_hints_from_file("data/mandelbrot_hints.bin"));
    CHECK(w.get_hints().size() == 2530);

    Worker missing;
    CHECK(!missing.read_hints_from_file((dir / "does_not_exist.bin").string()));
    CHECK(missing.get_hints().empty());

    const fs::path empty = dir / "empty.bin";
    std::ofstream(empty, std::ios::binary).close();
    CHECK(!missing.read_hints_from_file(empty.string()));

    const fs::path truncated = dir / "truncated.bin";
    std::ofstream(truncated, std::ios::binary).write("0123456789abcdefXYZ", 19);
    CHECK(!missing.read_hints_from_file(truncated.string()));

    // A failed read keeps the hints that were loaded before.
    CHECK(!w.read_hints_from_file(truncated.string()));
    CHECK(w.get_hints().size() == 2530);

    // Save and load round trip.
    const fs::path copy = dir / "copy.bin";
    CHECK(w.save_hints_to_file(copy.string()));
    CHECK(fs::file_size(copy) == 2530 * 16);
    Worker reloaded;
    CHECK(reloaded.read_hints_from_file(copy.string()));
    CHECK(reloaded.get_hints().size() == 2530);
    CHECK(reloaded.get_hints()[7].r == w.get_hints()[7].r && reloaded.get_hints()[7].i == w.get_hints()[7].i);
}

static void test_empty_hints()
{
    Worker w;
    CHECK(!w.computation(2));                        // error message, no crash, no thread started
    bool threw = false;
    const std::vector<Complex> none;
    try { WorkerThread t(0, none); } catch (const std::invalid_argument&) { threw = true; }
    CHECK(threw);
}

// Small render: dim 64, depth 200, z^2 + c.
static std::vector<long> small_render(const fs::path& image)
{
    Worker w;
    CHECK(w.calculate_hints(2) > 0);
    CHECK(w.computation(2));
    CHECK(w.save_image(image.string()));
    return w.get_points();
}

static void test_end_to_end(const fs::path& dir)
{
    const Params saved = p;
    p.dim = 64;
    p.min_depth = 20;
    p.depth = 200;
    p.samples = 3000;
    p.formula = Formula::mandelbrot;

    const fs::path image = dir / "nested" / "out" / "small.bmp";   // directories are created
    const auto first = small_render(image);
    const auto second = small_render(dir / "small2.bmp");
    CHECK(first == second);                          // deterministic per-thread seeds

    long hit_pixels = 0;
    for (long v : first) hit_pixels += v > 0;
    CHECK(hit_pixels > 64 * 64 / 10);                // not an all-white image

    CHECK(fs::exists(image));
    CHECK(fs::file_size(image) == 54 + 64 * 64 * 3);
    std::ifstream a(image, std::ios::binary), b(dir / "small2.bmp", std::ios::binary);
    const std::string bytes_a((std::istreambuf_iterator<char>(a)), {});
    const std::string bytes_b((std::istreambuf_iterator<char>(b)), {});
    CHECK(bytes_a == bytes_b);
    CHECK(bytes_a.compare(0, 2, "BM") == 0);

    // Writing to an unwritable location fails loudly.
    Worker w;
    CHECK(!w.save_image("/proc/buddhabrot_test/x.bmp"));
    if (fs::exists("/dev/full"))
        CHECK(!w.save_image("/dev/full"));

    p = saved;
}

int main()
{
    const fs::path dir = temp_dir();

    test_complex();
    test_escaped();
    test_iteration();
    test_pixel_mapping();
    test_histogram();
    test_hint_files(dir);
    test_empty_hints();
    test_end_to_end(dir);

    fs::remove_all(dir);

    if (failures)
    {
        std::cerr << failures << " of " << checks << " checks failed\n";
        return 1;
    }
    std::cout << "All " << checks << " checks passed\n";
    return 0;
}
