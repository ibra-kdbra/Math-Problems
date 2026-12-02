// Tiled, multi-threaded and progressive rendering of the Mandelbrot set. No SFML: a Renderer
// hands back finished tiles of RGBA pixels that the caller puts on the screen.
//
// A picture is drawn in up to three passes: a coarse one (one sample per 8 x 8 block, a few
// milliseconds), the full-resolution one, and, when supersampling is on, a last one that averages
// samples x samples points per pixel. Each pass is cut into 32 x 32 pixel tiles that the worker
// threads take one at a time, starting at the centre of the window. Starting a new picture cancels
// the old one: tiles still waiting are dropped and tiles that finish late are ignored.
#pragma once

#include "colour.hpp"
#include "fractal.hpp"

#include <algorithm>
#include <atomic>
#include <chrono>
#include <condition_variable>
#include <cstddef>
#include <cstdint>
#include <memory>
#include <mutex>
#include <thread>
#include <vector>

namespace mandel {

inline constexpr unsigned tile_size = 32;
inline constexpr int coarse_block = 8;
inline constexpr int max_samples = 4;
inline constexpr unsigned coarse_min_pixels = 40000; // smaller windows skip the coarse pass

struct RenderSettings {
    View view{};
    int limit = 250;
    unsigned width = 600;
    unsigned height = 600;
    Colouring colouring = Colouring::smooth;
    int samples = 1; // supersampling: samples x samples points per pixel in the last pass
};

struct Pass {
    int block = 1;   // size of the square blocks that share one sample
    int samples = 1; // samples per pixel side
};

struct Tile {
    unsigned x = 0;
    unsigned y = 0;
    unsigned width = 0;
    unsigned height = 0;
};

// The passes of a picture, coarsest first.
inline std::vector<Pass> passes_for(const RenderSettings& settings)
{
    std::vector<Pass> passes;
    if (static_cast<std::uint64_t>(settings.width) * settings.height >= coarse_min_pixels)
        passes.push_back({ coarse_block, 1 });
    passes.push_back({ 1, 1 });
    if (settings.samples > 1)
        passes.push_back({ 1, std::min(settings.samples, max_samples) });
    return passes;
}

// All tiles of a width x height window, row by row.
inline std::vector<Tile> tiles_of(const unsigned width, const unsigned height)
{
    std::vector<Tile> tiles;
    for (unsigned y = 0; y < height; y += tile_size)
        for (unsigned x = 0; x < width; x += tile_size)
            tiles.push_back({ x, y, std::min(tile_size, width - x), std::min(tile_size, height - y) });
    return tiles;
}

// Colour of the pixel at window position (px, py), which may be fractional.
inline Rgb colour_at(const RenderSettings& settings, const double px, const double py)
{
    const Complex c = point_at(settings.view, px, py, settings.width, settings.height);
    return shade(settings.colouring, escape_sample(c, settings.limit, uses_smooth_count(settings.colouring)),
                 settings.limit);
}

// Draws one tile of a pass into `out` (tile.width * tile.height * 4 bytes, opaque RGBA).
inline void render_tile(const RenderSettings& settings, const Tile& tile, const Pass pass,
                        std::vector<std::uint8_t>& out)
{
    out.resize(static_cast<std::size_t>(tile.width) * tile.height * 4);
    std::uint8_t* pixel = out.data();
    const auto put = [&pixel](const Rgb colour) {
        pixel[0] = colour.r;
        pixel[1] = colour.g;
        pixel[2] = colour.b;
        pixel[3] = 255;
        pixel += 4;
    };
    if (pass.block > 1) {
        // blocks are aligned to the window, so tiles (a multiple of the block size) never split one
        const auto block = static_cast<unsigned>(pass.block);
        const unsigned columns = (tile.width + block - 1) / block;
        std::vector<Rgb> cells(columns);
        unsigned cached = ~0U; // block row whose colours are in `cells`
        for (unsigned row = 0; row < tile.height; ++row) {
            const unsigned block_row = (tile.y + row) / block;
            if (block_row != cached) {
                const double cy = static_cast<double>(block_row * block) + block / 2.0;
                for (unsigned i = 0; i < columns; ++i) {
                    const unsigned block_x = (tile.x / block + i) * block;
                    cells[i] = colour_at(settings, static_cast<double>(block_x) + block / 2.0, cy);
                }
                cached = block_row;
            }
            for (unsigned column = 0; column < tile.width; ++column)
                put(cells[column / block]);
        }
        return;
    }
    const int s = pass.samples;
    for (unsigned row = 0; row < tile.height; ++row)
        for (unsigned column = 0; column < tile.width; ++column) {
            if (s == 1) {
                put(colour_at(settings, tile.x + column + 0.5, tile.y + row + 0.5));
                continue;
            }
            // regular s x s grid inside the pixel, colours averaged
            int r = 0;
            int g = 0;
            int b = 0;
            for (int j = 0; j < s; ++j)
                for (int i = 0; i < s; ++i) {
                    const Rgb c = colour_at(settings, tile.x + column + (i + 0.5) / s, tile.y + row + (j + 0.5) / s);
                    r += c.r;
                    g += c.g;
                    b += c.b;
                }
            const int n = s * s;
            put({ static_cast<std::uint8_t>((r + n / 2) / n), static_cast<std::uint8_t>((g + n / 2) / n),
                  static_cast<std::uint8_t>((b + n / 2) / n) });
        }
}

// Draws the whole picture of one pass with `threads` threads (no progressive display): the image
// for saving, for tests and for the benchmark. Returns width * height * 4 RGBA bytes.
inline std::vector<std::uint8_t> render_image(const RenderSettings& settings, const Pass pass, const unsigned threads)
{
    std::vector<std::uint8_t> image(static_cast<std::size_t>(settings.width) * settings.height * 4);
    const auto tiles = tiles_of(settings.width, settings.height);
    std::atomic<std::size_t> next{ 0 };
    const auto work = [&] {
        std::vector<std::uint8_t> pixels;
        for (std::size_t i = next++; i < tiles.size(); i = next++) {
            const Tile& tile = tiles[i];
            render_tile(settings, tile, pass, pixels);
            for (unsigned row = 0; row < tile.height; ++row)
                std::copy_n(pixels.begin() + static_cast<std::ptrdiff_t>(row) * tile.width * 4,
                            static_cast<std::ptrdiff_t>(tile.width) * 4,
                            image.begin() + (static_cast<std::ptrdiff_t>(tile.y + row) * settings.width + tile.x) * 4);
        }
    };
    std::vector<std::thread> pool;
    for (unsigned t = 1; t < std::max(1U, threads); ++t)
        pool.emplace_back(work);
    work();
    for (auto& thread : pool)
        thread.join();
    return image;
}

struct TileResult {
    unsigned pass = 0; // index into the passes of the picture
    Tile tile{};
    std::vector<std::uint8_t> rgba;
};

// A pool of worker threads that draws one picture at a time, tile by tile.
class Renderer {
public:
    explicit Renderer(const unsigned threads)
    {
        const unsigned count = std::max(1U, threads);
        for (unsigned i = 0; i < count; ++i)
            workers_.emplace_back([this] { work(); });
    }

    Renderer(const Renderer&) = delete;
    Renderer& operator=(const Renderer&) = delete;

    ~Renderer()
    {
        {
            const std::lock_guard lock(mutex_);
            quit_ = true;
            ++generation_;
            jobs_.clear();
        }
        wake_.notify_all();
        for (auto& worker : workers_)
            worker.join();
    }

    [[nodiscard]] unsigned threads() const { return static_cast<unsigned>(workers_.size()); }

    // Draws a new picture; the one in progress is abandoned.
    void start(const RenderSettings& settings)
    {
        auto shared = std::make_shared<const RenderSettings>(settings);
        const auto passes = passes_for(settings);
        const auto tiles = tiles_of(settings.width, settings.height);
        const double mid_x = settings.width / 2.0;
        const double mid_y = settings.height / 2.0;
        std::vector<Tile> by_distance = tiles;
        std::sort(by_distance.begin(), by_distance.end(), [&](const Tile& a, const Tile& b) {
            const auto distance = [&](const Tile& t) {
                const double dx = t.x + t.width / 2.0 - mid_x;
                const double dy = t.y + t.height / 2.0 - mid_y;
                return dx * dx + dy * dy;
            };
            return distance(a) < distance(b);
        });
        {
            const std::lock_guard lock(mutex_);
            ++generation_;
            settings_ = std::move(shared);
            passes_ = passes;
            jobs_.clear();
            for (unsigned pass = 0; pass < passes.size(); ++pass)
                for (const Tile& tile : by_distance)
                    jobs_.push_back({ pass, tile });
            next_ = 0;
            pending_ = jobs_.size();
            pass_pending_.assign(passes.size(), by_distance.size());
            pass_done_ms_.assign(passes.size(), 0.0);
            done_.clear();
            started_ = std::chrono::steady_clock::now();
        }
        wake_.notify_all();
    }

    void cancel()
    {
        const std::lock_guard lock(mutex_);
        ++generation_;
        jobs_.clear();
        next_ = 0;
        pending_ = 0;
        done_.clear();
    }

    // The tiles that have been finished since the last call.
    std::vector<TileResult> take()
    {
        const std::lock_guard lock(mutex_);
        std::vector<TileResult> out;
        out.swap(done_);
        return out;
    }

    // Whether tiles of the current picture are still to be drawn.
    [[nodiscard]] bool busy() const
    {
        const std::lock_guard lock(mutex_);
        return pending_ > 0;
    }

    // Milliseconds from the start until each pass was complete (0 for a pass not yet complete).
    [[nodiscard]] std::vector<double> pass_times_ms() const
    {
        const std::lock_guard lock(mutex_);
        return pass_done_ms_;
    }

private:
    struct Job {
        unsigned pass;
        Tile tile;
    };

    void work()
    {
        std::vector<std::uint8_t> pixels;
        for (;;) {
            Job job{};
            std::shared_ptr<const RenderSettings> settings;
            Pass pass;
            std::uint64_t generation = 0;
            {
                std::unique_lock lock(mutex_);
                wake_.wait(lock, [this] { return quit_ || next_ < jobs_.size(); });
                if (quit_)
                    return;
                job = jobs_[next_++];
                settings = settings_;
                pass = passes_[job.pass];
                generation = generation_;
            }
            render_tile(*settings, job.tile, pass, pixels);
            {
                const std::lock_guard lock(mutex_);
                if (generation != generation_)
                    continue; // abandoned while it was being drawn
                done_.push_back({ job.pass, job.tile, pixels });
                --pending_;
                if (--pass_pending_[job.pass] == 0)
                    pass_done_ms_[job.pass] =
                        std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - started_).count();
            }
        }
    }

    mutable std::mutex mutex_;
    std::condition_variable wake_;
    std::vector<std::thread> workers_;
    bool quit_ = false;
    std::uint64_t generation_ = 0;
    std::shared_ptr<const RenderSettings> settings_;
    std::vector<Pass> passes_;
    std::vector<Job> jobs_;
    std::size_t next_ = 0;
    std::size_t pending_ = 0;
    std::vector<std::size_t> pass_pending_;
    std::vector<double> pass_done_ms_;
    std::vector<TileResult> done_;
    std::chrono::steady_clock::time_point started_;
};

// Moves a picture to a new view: every pixel of the new window takes the colour of the pixel of the
// old picture that shows the same point (black where the old picture did not reach), so zooming
// and dragging show something sensible while the real picture is drawn. `frame` is width * height
// RGBA bytes of the old view and is replaced.
inline void resample_frame(std::vector<std::uint8_t>& frame, const unsigned width, const unsigned height,
                           const View& old_view, const View& new_view)
{
    std::vector<std::uint8_t> out(frame.size(), 0);
    const Real old_step = pixel_step(old_view, width, height);
    const Real new_step = pixel_step(new_view, width, height);
    const double scale = static_cast<double>(new_step / old_step);
    const Complex shift = (new_view.centre - old_view.centre) / old_step;
    // old pixel = half + (new pixel - half) * scale + (shift.real, -shift.imag)
    const double half_x = width / 2.0;
    const double half_y = height / 2.0;
    const double offset_x = half_x + static_cast<double>(shift.real());
    const double offset_y = half_y - static_cast<double>(shift.imag());
    for (unsigned y = 0; y < height; ++y) {
        const auto source_y = static_cast<long>(std::floor(offset_y + (y + 0.5 - half_y) * scale));
        for (unsigned x = 0; x < width; ++x) {
            std::uint8_t* dst = out.data() + (static_cast<std::size_t>(y) * width + x) * 4;
            const auto source_x = static_cast<long>(std::floor(offset_x + (x + 0.5 - half_x) * scale));
            if (source_x >= 0 && source_x < static_cast<long>(width) && source_y >= 0 &&
                source_y < static_cast<long>(height)) {
                const std::uint8_t* src =
                    frame.data() +
                    (static_cast<std::size_t>(source_y) * width + static_cast<std::size_t>(source_x)) * 4;
                std::copy(src, src + 4, dst);
            } else {
                dst[3] = 255;
            }
        }
    }
    frame = std::move(out);
}

} // namespace mandel
