// Tests of the tiled renderer: tiles, passes, supersampling, cancelling and view changes.

#include "check.hpp"
#include "controls.hpp"
#include "renderer.hpp"

#include <chrono>
#include <cmath>
#include <cstdint>
#include <map>
#include <string>
#include <thread>
#include <utility>
#include <vector>

namespace {

using mandel::Complex;
using test::check;

mandel::RenderSettings small_settings(const unsigned width = 70, const unsigned height = 45)
{
    mandel::RenderSettings s;
    s.view = { Complex(-0.7436L, 0.1318L), 0.05L };
    s.limit = 300;
    s.width = width;
    s.height = height;
    return s;
}

// Pixel by pixel, straight from the maths.
std::vector<std::uint8_t> reference(const mandel::RenderSettings& s)
{
    std::vector<std::uint8_t> image;
    for (unsigned row = 0; row < s.height; ++row)
        for (unsigned column = 0; column < s.width; ++column) {
            const auto c = mandel::colour_at(s, column + 0.5, row + 0.5);
            image.insert(image.end(), { c.r, c.g, c.b, 255 });
        }
    return image;
}

void test_tiles_cover_the_window()
{
    for (const auto& [w, h] : { std::pair{ 1U, 1U }, std::pair{ 32U, 32U }, std::pair{ 33U, 65U },
                                std::pair{ 600U, 600U }, std::pair{ 801U, 333U } }) {
        std::vector<int> covered(static_cast<std::size_t>(w) * h, 0);
        for (const auto& tile : mandel::tiles_of(w, h)) {
            check(tile.width >= 1 && tile.width <= mandel::tile_size && tile.height >= 1 &&
                      tile.height <= mandel::tile_size,
                  "tile size");
            for (unsigned y = tile.y; y < tile.y + tile.height; ++y)
                for (unsigned x = tile.x; x < tile.x + tile.width; ++x)
                    ++covered[static_cast<std::size_t>(y) * w + x];
        }
        bool once = true;
        for (const int n : covered)
            once = once && n == 1;
        check(once,
              "every pixel is in exactly one tile of a " + std::to_string(w) + "x" + std::to_string(h) + " window");
    }
}

void test_passes()
{
    auto s = small_settings(600, 600);
    auto passes = mandel::passes_for(s);
    check(passes.size() == 2 && passes[0].block == 8 && passes[1].block == 1 && passes[1].samples == 1,
          "coarse pass, then full resolution");
    s.samples = 3;
    passes = mandel::passes_for(s);
    check(passes.size() == 3 && passes[2].samples == 3, "supersampling adds a last pass");
    s.samples = 99;
    check(mandel::passes_for(s).back().samples == mandel::max_samples, "supersampling is capped");
    passes = mandel::passes_for(small_settings(100, 100));
    check(passes.size() == 1, "a small window is drawn in one pass");
}

void test_render_image_matches_reference()
{
    const auto s = small_settings();
    const auto expected = reference(s);
    for (const unsigned threads : { 1U, 3U, 8U })
        check(mandel::render_image(s, { 1, 1 }, threads) == expected,
              "render_image with " + std::to_string(threads) + " threads equals the pixel loop");
    // the other colour schemes and the plain-count mode too
    for (const auto colouring : mandel::all_colourings) {
        auto t = s;
        t.colouring = colouring;
        check(mandel::render_image(t, { 1, 1 }, 2) == reference(t),
              "colouring " + std::string(mandel::name_of(colouring)));
    }
}

void test_coarse_pass_blocks()
{
    const auto s = small_settings(70, 45);
    const auto image = mandel::render_image(s, { 8, 1 }, 2);
    bool same_in_blocks = true;
    bool centres = true;
    for (unsigned y = 0; y < s.height; ++y)
        for (unsigned x = 0; x < s.width; ++x) {
            const auto* p = &image[(static_cast<std::size_t>(y) * s.width + x) * 4];
            const auto* origin =
                &image[(static_cast<std::size_t>(y / 8 * 8) * s.width + static_cast<std::size_t>(x / 8 * 8)) * 4];
            same_in_blocks = same_in_blocks && p[0] == origin[0] && p[1] == origin[1] && p[2] == origin[2];
            if (x % 8 == 4 && y % 8 == 4) {
                const unsigned block_x = x / 8 * 8;
                const unsigned block_y = y / 8 * 8;
                const auto c =
                    mandel::colour_at(s, static_cast<double>(block_x) + 4.0, static_cast<double>(block_y) + 4.0);
                centres = centres && p[0] == c.r && p[1] == c.g && p[2] == c.b;
            }
        }
    check(same_in_blocks, "all pixels of an 8 x 8 block have one colour");
    check(centres, "the colour of a block is the colour at its centre");
}

void test_supersampling()
{
    auto s = small_settings(40, 30);
    s.samples = 2;
    const auto image = mandel::render_image(s, { 1, 2 }, 2);
    bool average = true;
    for (unsigned y = 0; y < s.height; y += 7)
        for (unsigned x = 0; x < s.width; x += 5) {
            int r = 0;
            int g = 0;
            int b = 0;
            for (int j = 0; j < 2; ++j)
                for (int i = 0; i < 2; ++i) {
                    const auto c = mandel::colour_at(s, x + (i + 0.5) / 2, y + (j + 0.5) / 2);
                    r += c.r;
                    g += c.g;
                    b += c.b;
                }
            const auto* p = &image[(static_cast<std::size_t>(y) * s.width + x) * 4];
            average = average && p[0] == (r + 2) / 4 && p[1] == (g + 2) / 4 && p[2] == (b + 2) / 4;
        }
    check(average, "a supersampled pixel is the mean of its 2 x 2 samples");
    check(image != mandel::render_image(s, { 1, 1 }, 2), "and differs from the single-sample picture");
}

// Runs a render to the end and collects what a viewer would show: the last pass of every tile.
std::vector<std::uint8_t> run_viewer(mandel::Renderer& renderer, const mandel::RenderSettings& s,
                                     std::map<unsigned, int>* tiles_per_pass = nullptr)
{
    std::vector<std::uint8_t> frame(static_cast<std::size_t>(s.width) * s.height * 4, 0);
    const auto columns = (s.width + mandel::tile_size - 1) / mandel::tile_size;
    std::vector<int> best(static_cast<std::size_t>(columns) * ((s.height + mandel::tile_size - 1) / mandel::tile_size),
                          -1);
    const auto deadline = std::chrono::steady_clock::now() + std::chrono::seconds(60);
    while (std::chrono::steady_clock::now() < deadline) {
        const bool busy = renderer.busy();
        for (auto& result : renderer.take()) {
            if (tiles_per_pass != nullptr)
                ++(*tiles_per_pass)[result.pass];
            auto& slot = best[static_cast<std::size_t>(result.tile.y / mandel::tile_size) * columns +
                              result.tile.x / mandel::tile_size];
            if (static_cast<int>(result.pass) < slot)
                continue;
            slot = static_cast<int>(result.pass);
            for (unsigned row = 0; row < result.tile.height; ++row)
                std::copy_n(result.rgba.begin() + static_cast<std::ptrdiff_t>(row) * result.tile.width * 4,
                            static_cast<std::ptrdiff_t>(result.tile.width) * 4,
                            frame.begin() +
                                (static_cast<std::ptrdiff_t>(result.tile.y + row) * s.width + result.tile.x) * 4);
        }
        if (!busy) {
            // one more take: tiles may have arrived between busy() and take()
            for (auto& result : renderer.take())
                check(false, "a tile arrived after the renderer was idle (pass " + std::to_string(result.pass) + ")");
            return frame;
        }
        std::this_thread::sleep_for(std::chrono::milliseconds(1));
    }
    check(false, "the render finished within 60 s");
    return frame;
}

void test_progressive_renderer()
{
    auto s = small_settings(240, 180);
    s.samples = 2;
    for (const unsigned threads : { 1U, 4U }) {
        mandel::Renderer renderer(threads);
        check(renderer.threads() == threads, "the pool has the requested threads");
        renderer.start(s);
        std::map<unsigned, int> per_pass;
        const auto frame = run_viewer(renderer, s, &per_pass);
        check(frame == mandel::render_image(s, { 1, 2 }, 2),
              "the tiles of the last pass make the supersampled picture");
        const int tiles = static_cast<int>(mandel::tiles_of(s.width, s.height).size());
        check(per_pass[0] == tiles && per_pass[1] == tiles && per_pass[2] == tiles,
              "every tile is drawn once per pass");
        const auto times = renderer.pass_times_ms();
        check(times.size() == 3 && times[0] > 0 && times[0] <= times[2] && times[1] <= times[2],
              "pass times are recorded and ordered");
        check(!renderer.busy(), "idle afterwards");
    }
}

void test_cancel_and_restart()
{
    mandel::Renderer renderer(3);
    auto slow = small_settings(600, 600);
    slow.limit = 20000;
    slow.view = { Complex(-0.1L, 0.0L),
                  0.3L }; // mostly inside the set, but the cardioid test makes it quick: use the boundary
    slow.view = { Complex(-0.7436L, 0.1318L), 0.001L };
    renderer.start(slow);
    std::this_thread::sleep_for(std::chrono::milliseconds(5));
    const auto quick = small_settings(96, 64);
    renderer.start(quick); // abandons the slow picture
    const auto frame = run_viewer(renderer, quick);
    check(frame == mandel::render_image(quick, { 1, 1 }, 2), "after a restart only the newest picture arrives");

    renderer.start(slow);
    renderer.cancel();
    std::this_thread::sleep_for(std::chrono::milliseconds(50));
    check(!renderer.busy(), "cancel() leaves the renderer idle");
    check(renderer.take().empty(), "and no tiles of the cancelled picture are delivered");
    // the destructor with work in flight must not hang: leave the scope with a running picture
    renderer.start(slow);
}

void test_resample_frame()
{
    const unsigned w = 90;
    const unsigned h = 60;
    mandel::RenderSettings s;
    s.width = w;
    s.height = h;
    s.limit = 120;
    s.colouring = mandel::Colouring::bands;
    const auto base = mandel::render_image(s, { 1, 1 }, 2);

    auto same = base;
    mandel::resample_frame(same, w, h, s.view, s.view);
    check(same == base, "the same view leaves the picture alone");

    // moving the view right by 10 pixels shifts the picture left by 10 pixels
    mandel::View moved = s.view;
    moved.centre += Complex(10 * mandel::pixel_step(s.view, w, h), 0);
    auto shifted = base;
    mandel::resample_frame(shifted, w, h, s.view, moved);
    bool ok = true;
    for (unsigned y = 0; y < h; ++y)
        for (unsigned x = 0; x + 10 < w; ++x)
            for (unsigned k = 0; k < 4; ++k)
                ok = ok && shifted[(static_cast<std::size_t>(y) * w + x) * 4 + k] ==
                               base[(static_cast<std::size_t>(y) * w + x + 10) * 4 + k];
    check(ok, "a drag shifts the picture");
    bool black_edge = true;
    for (unsigned y = 0; y < h; ++y)
        for (unsigned x = w - 10; x < w; ++x)
            black_edge = black_edge && shifted[(static_cast<std::size_t>(y) * w + x) * 4] == 0 &&
                         shifted[(static_cast<std::size_t>(y) * w + x) * 4 + 3] == 255;
    check(black_edge, "the part that was not visible is opaque black");

    // zooming in by 2 about the centre: every second pixel of the new picture comes from the middle of the old
    mandel::View zoomed = s.view;
    zoomed.span /= 2;
    auto bigger = base;
    mandel::resample_frame(bigger, w, h, s.view, zoomed);
    bool doubled = true;
    for (unsigned y = 0; y < h; y += 2)
        for (unsigned x = 0; x < w; x += 2) {
            // the new pixel centre x + 0.5 lies at w/2 + (x + 0.5 - w/2) / 2 in the old picture
            const int sx = static_cast<int>(std::floor(w / 2.0 + (x + 0.5 - w / 2.0) / 2));
            const int sy = static_cast<int>(std::floor(h / 2.0 + (y + 0.5 - h / 2.0) / 2));
            for (unsigned k = 0; k < 3; ++k)
                doubled =
                    doubled && bigger[(static_cast<std::size_t>(y) * w + x) * 4 + k] ==
                                   base[(static_cast<std::size_t>(sy) * w + static_cast<std::size_t>(sx)) * 4 + k];
        }
    check(doubled, "zooming in enlarges the middle of the picture");
}

} // namespace

int main()
{
    test_tiles_cover_the_window();
    test_passes();
    test_render_image_matches_reference();
    test_coarse_pass_blocks();
    test_supersampling();
    test_progressive_renderer();
    test_cancel_and_restart();
    test_resample_frame();
    return test::finish();
}
