// The window: pendulums that start almost alike, the distance between them, and the flip map to pick a start from.
#include "viewer.hpp"

#include "flipmap.hpp"

#include <raylib.h>

#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstdio>
#include <deque>
#include <memory>
#include <thread>
#include <utility>

using namespace pendulum;

namespace {

constexpr Color kBackground{15, 16, 19, 255}, kPanel{22, 23, 26, 235}, kInk{230, 232, 236, 255}, kMuted{160, 164, 172, 255}, kLine{74, 77, 86, 255};
constexpr Color kFirst{255, 140, 66, 255}, kLast{106, 166, 255, 255};
constexpr int kPanelWidth = 310, kMapSize = 600, kMostPendulums = 500;
constexpr double kMapSeconds = 20, kTrailSeconds = 5, kSample = 0.05, kChartSeconds = 20;

Color blend(Color a, Color b, float t) {
    const auto mix = [t](unsigned char p, unsigned char q) { return static_cast<unsigned char>(std::lround(static_cast<float>(p) + t * static_cast<float>(q - p))); };
    return {mix(a.r, b.r), mix(a.g, b.g), mix(a.b, b.b), 255};
}

/// A flip map computed in the background, coarse rows first, so that the picture is there at once and gets sharper.
class MapJob {
public:
    explicit MapJob(const System& system) : map_(system, kMapSize, kMapSeconds), done_(static_cast<std::size_t>(kMapSize)) {
        std::vector<bool> taken(static_cast<std::size_t>(kMapSize / 2));
        for (int stride = 32; stride > 0; stride /= 2)
            for (int row = 0; row < kMapSize / 2; row += stride)
                if (!taken[static_cast<std::size_t>(row)]) taken[static_cast<std::size_t>(row)] = true, order_.push_back(row);
        // One core stays free for the window.
        const unsigned threads = std::max(1U, std::thread::hardware_concurrency() - 1);
        for (unsigned i = 0; i < threads; ++i)
            pool_.emplace_back([this] {
                for (std::size_t k = next_++; k < order_.size() && !stop_; k = next_++) {
                    map_.compute(order_[k]);
                    done_[static_cast<std::size_t>(order_[k])] = true;
                    done_[static_cast<std::size_t>(kMapSize - 1 - order_[k])] = true;
                    ++rows_;
                }
            });
    }
    ~MapJob() {
        stop_ = true;
        for (std::thread& t : pool_) t.join();
    }
    MapJob(const MapJob&) = delete;
    MapJob& operator=(const MapJob&) = delete;

    std::size_t rows() const { return rows_; }
    float progress() const { return static_cast<float>(rows_) / static_cast<float>(order_.size()); }
    const FlipMap& map() const { return map_; }
    bool has(int row) const { return done_[static_cast<std::size_t>(row)]; }
    /// Colours from the top row down; a missing row repeats the nearest one towards the edge that is there.
    void paint(std::vector<Color>& pixels) const {
        const int half = kMapSize / 2;
        for (int row = 0; row < kMapSize; ++row) {
            int source = row;
            while (!done_[static_cast<std::size_t>(source)] && source > 0 && source < kMapSize - 1) source += row < half ? -1 : 1;
            for (int x = 0; x < kMapSize; ++x) {
                const Rgb c = done_[static_cast<std::size_t>(source)] ? flip_colour(map_.at(x, source), map_.limit()) : Rgb{15, 16, 19};
                pixels[static_cast<std::size_t>((kMapSize - 1 - row) * kMapSize + x)] = {c.r, c.g, c.b, 255};
            }
        }
    }

private:
    FlipMap map_;
    std::vector<int> order_;
    std::vector<std::atomic<bool>> done_;
    std::atomic<std::size_t> next_{0}, rows_{0};
    std::atomic<bool> stop_{false};
    std::vector<std::thread> pool_;
};

struct Run {
    System system;
    State start;
    std::vector<State> now;
    std::deque<Point> first, last;  ///< trails of the lower ends, newest at the back
    std::vector<double> gaps;       ///< distance between the first and last lower end, every kSample seconds
    double time = 0, energy = 0, flipped = -1;
    long steps = 0;

    void restart(int count, double difference) {
        now = fan(start, static_cast<std::size_t>(count), radians(difference));
        first.clear(), last.clear(), gaps.clear();
        time = 0, steps = 0, flipped = -1;
        energy = pendulum::energy(system, start);
        record();
    }
    double gap() const { return distance(tip(system, now.front()), tip(system, now.back())); }
    void record() {
        first.push_back(tip(system, now.front()));
        last.push_back(tip(system, now.back()));
        while (first.size() > static_cast<std::size_t>(kTrailSeconds * 100)) first.pop_front(), last.pop_front();
        if (steps % std::lround(kSample / kStep) == 0 && time <= kChartSeconds) gaps.push_back(gap());
    }
    void advance() {
        for (State& q : now) q = step(system, q, kStep);
        time = static_cast<double>(++steps) * kStep;
        if (flipped < 0 && (std::fabs(now.front().a1) > kPi || std::fabs(now.front().a2) > kPi)) flipped = time;
        if (steps % 10 == 0) record();
    }
};

/// Distance between the first and the last pendulum on a logarithmic scale.
void draw_chart(const Run& run, Rectangle box) {
    constexpr double lowest = -10, highest = 1;
    const auto y = [&](double metres) { return box.y + box.height * static_cast<float>((highest - std::clamp(std::log10(std::max(metres, 1e-20)), lowest, highest)) / (highest - lowest)); };
    for (const auto& [power, label] : {std::pair{0, "1 m"}, std::pair{-3, "1 mm"}, std::pair{-6, "1 um"}, std::pair{-9, "1 nm"}}) {
        const float at = y(std::pow(10.0, power));
        DrawLineEx({box.x, at}, {box.x + box.width, at}, 1, kLine);
        DrawText(label, static_cast<int>(box.x), static_cast<int>(at) + 2, 10, kMuted);
    }
    for (std::size_t i = 1; i < run.gaps.size(); ++i) {
        const auto x = [&](std::size_t k) { return box.x + box.width * static_cast<float>(static_cast<double>(k) * kSample / kChartSeconds); };
        DrawLineEx({x(i - 1), y(run.gaps[i - 1])}, {x(i), y(run.gaps[i])}, 2, kLast);
    }
}

}  // namespace

int run_viewer(const ViewerOptions& options) {
    SetTraceLogLevel(LOG_WARNING);
    SetConfigFlags(FLAG_WINDOW_RESIZABLE | FLAG_MSAA_4X_HINT);
    InitWindow(1120, 760, "Double Pendulum");
    if (!IsWindowReady()) {
        std::fprintf(stderr, "double-pendulum: no window could be opened (try --report or --map)\n");
        return 1;
    }
    SetWindowMinSize(640, 480);
    SetTargetFPS(60);

    Run run{options.system, options.start, {}, {}, {}, {}, 0, 0, -1, 0};
    std::string name = options.name, note;
    int count = options.pendulums;
    double difference = options.difference, speed = 1, owed = 0, rate = 0, note_until = 0;
    bool paused = false, trails = true, show_panel = true, map_view = options.map;
    int held = 0;  // 1: the upper mass is being dragged, 2: the lower one
    std::unique_ptr<MapJob> job;
    std::size_t painted = 0;
    std::vector<Color> pixels(static_cast<std::size_t>(kMapSize) * kMapSize, kBackground);
    const Image blank = GenImageColor(kMapSize, kMapSize, kBackground);
    const Texture2D texture = LoadTextureFromImage(blank);
    UnloadImage(blank);
    SetTextureFilter(texture, TEXTURE_FILTER_BILINEAR);

    const auto say = [&](std::string text) {
        note = std::move(text);
        note_until = GetTime() + 3;
    };
    const auto restart = [&] { run.restart(count, difference), owed = 0; };
    const auto begin = [&](const State& q, std::string label) {
        run.start = q;
        name = std::move(label);
        rate = lyapunov(run.system, q);
        restart();
    };
    begin(options.start, options.name);

    bool written = true;
    for (int frame = 0; !WindowShouldClose() && (options.frames == 0 || frame < options.frames); ++frame) {
        const float width = static_cast<float>(GetScreenWidth()), height = static_cast<float>(GetScreenHeight());
        const float left = show_panel ? static_cast<float>(kPanelWidth) : 0;
        const float reach = static_cast<float>(run.system.l1 + run.system.l2), unit = std::min(width - left, height) / (2.15F * reach);
        const Vector2 pivot{left + (width - left) / 2, height / 2};
        const auto at = [&](Point p) { return Vector2{pivot.x + unit * static_cast<float>(p.x), pivot.y - unit * static_cast<float>(p.y)}; };
        const float side = std::min(width - left - 90, height - 90);
        const Rectangle square{pivot.x - side / 2 + 15, pivot.y - side / 2 - 12, side, side};

        // ---- keys
        const auto& list = presets();
        for (std::size_t k = 0; k < list.size() && k < 9; ++k)
            if (IsKeyPressed(KEY_ONE + static_cast<int>(k))) {
                run.system = list[k].system;
                job.reset();
                begin({radians(list[k].a1), radians(list[k].a2), 0, 0}, list[k].name);
                say(list[k].note);
            }
        const auto pressed = [](int key) { return IsKeyPressed(key) || IsKeyPressedRepeat(key); };
        if (pressed(KEY_UP)) count = std::min(kMostPendulums, count < 10 ? count + 1 : count * 5 / 4), restart();
        if (pressed(KEY_DOWN)) count = std::max(1, count <= 10 ? count - 1 : count * 4 / 5), restart();
        if (pressed(KEY_PAGE_UP)) difference = std::min(10.0, difference * 10), restart();
        if (pressed(KEY_PAGE_DOWN)) difference = std::max(1e-9, difference / 10), restart();
        if (pressed(KEY_RIGHT)) speed = std::min(4.0, speed * 2);
        if (pressed(KEY_LEFT)) speed = std::max(0.125, speed / 2);
        if (IsKeyPressed(KEY_SPACE)) paused = !paused;
        if (IsKeyPressed(KEY_R)) restart();
        if (IsKeyPressed(KEY_T)) trails = !trails;
        if (IsKeyPressed(KEY_H)) show_panel = !show_panel;
        if (IsKeyPressed(KEY_M)) map_view = !map_view;

        // ---- mouse
        const Vector2 mouse = GetMousePosition();
        const bool on_map = map_view && CheckCollisionPointRec(mouse, square);
        const double pick1 = kPi * (2.0 * (mouse.x - square.x) / side - 1), pick2 = kPi * (1 - 2.0 * (mouse.y - square.y) / side);
        const auto label = [](double a1, double a2) { return std::string(TextFormat("%.1f, %.1f degrees", degrees(a1), degrees(a2))); };
        if (on_map && IsMouseButtonPressed(MOUSE_BUTTON_LEFT)) {
            begin({pick1, pick2, 0, 0}, label(pick1, pick2));
            map_view = false, paused = false;
        } else if (!map_view && IsMouseButtonPressed(MOUSE_BUTTON_LEFT) && mouse.x > left) {
            const State& q = run.now.front();
            const auto from = [&](Point p) { return std::hypot(at(p).x - mouse.x, at(p).y - mouse.y); };
            const float upper = from(elbow(run.system, q)), lower = from(tip(run.system, q));
            if (std::min(upper, lower) < 40) held = upper < lower ? 1 : 2, run.start = {std::remainder(q.a1, 2 * kPi), std::remainder(q.a2, 2 * kPi), 0, 0};
        }
        if (held) {
            const Vector2 from = held == 1 ? pivot : at(elbow(run.system, run.start));
            (held == 1 ? run.start.a1 : run.start.a2) = std::atan2(mouse.x - from.x, mouse.y - from.y);
            restart();
            if (IsMouseButtonReleased(MOUSE_BUTTON_LEFT)) {
                held = 0;
                begin(run.start, label(run.start.a1, run.start.a2));
            }
        }

        // ---- time
        if (!paused && !held && !map_view) {
            owed += std::min(0.05F, options.frames ? 1.0F / 60 : GetFrameTime()) * speed;
            for (; owed >= kStep; owed -= kStep) run.advance();
        }
        if (map_view && !job) job = std::make_unique<MapJob>(run.system), painted = 0;

        // ---- picture
        BeginDrawing();
        ClearBackground(kBackground);
        if (map_view) {
            if (job->rows() != painted) {
                painted = job->rows();
                job->paint(pixels);
                UpdateTexture(texture, pixels.data());
            }
            DrawTexturePro(texture, {0, 0, kMapSize, kMapSize}, square, {0, 0}, 0, WHITE);
            DrawRectangleLinesEx(square, 1, kLine);
            for (const int degree : {-180, -90, 0, 90, 180}) {
                const float f = static_cast<float>(degree + 180) / 360;
                const char* text = TextFormat("%d", degree);
                DrawText(text, static_cast<int>(square.x + f * side) - MeasureText(text, 16) / 2, static_cast<int>(square.y + side) + 6, 16, kMuted);
                DrawText(text, static_cast<int>(square.x) - 8 - MeasureText(text, 16), static_cast<int>(square.y + (1 - f) * side) - 8, 16, kMuted);
            }
            const char* title = "upper angle across, lower angle up; click to start there";
            DrawText(title, static_cast<int>(square.x + side / 2) - MeasureText(title, 16) / 2, static_cast<int>(square.y + side) + 28, 16, kMuted);
            const Vector2 here{square.x + side * static_cast<float>((std::remainder(run.start.a1, 2 * kPi) / kPi + 1) / 2), square.y + side * static_cast<float>((1 - std::remainder(run.start.a2, 2 * kPi) / kPi) / 2)};
            DrawRing(here, 6, 9, 0, 360, 24, BLACK);
            DrawRing(here, 6.5F, 8.5F, 0, 360, 24, WHITE);
        } else {
            DrawRing(pivot, unit * reach - 0.75F, unit * reach + 0.75F, 0, 360, 180, Fade(kLine, 0.6F));
            if (trails)
                for (const auto& [trail, colour] : {std::pair{&run.last, kLast}, std::pair{&run.first, kFirst}})
                    for (std::size_t i = 1; i < trail->size(); ++i)
                        DrawLineEx(at((*trail)[i - 1]), at((*trail)[i]), 2.5F, Fade(colour, 0.75F * static_cast<float>(i) / static_cast<float>(trail->size())));
            const std::size_t n = run.now.size();
            const float strong = n <= 10 ? 1.0F : 0.55F;
            for (std::size_t i = n; i-- > 0;) {  // the first one on top
                const Color colour = n == 1 ? kFirst : blend(kFirst, kLast, static_cast<float>(i) / static_cast<float>(n - 1));
                const Vector2 e = at(elbow(run.system, run.now[i])), t = at(tip(run.system, run.now[i]));
                DrawLineEx(pivot, e, n <= 10 ? 4.0F : 1.5F, Fade(n <= 10 ? kInk : colour, strong * 0.8F));
                DrawLineEx(e, t, n <= 10 ? 4.0F : 1.5F, Fade(n <= 10 ? kInk : colour, strong * 0.8F));
                if (n > 10 && i > 0) continue;
                const double heavy = std::max(run.system.m1, run.system.m2);
                DrawCircleV(e, 7 + 9 * static_cast<float>(std::cbrt(run.system.m1 / heavy)), colour);
                DrawCircleV(t, 7 + 9 * static_cast<float>(std::cbrt(run.system.m2 / heavy)), colour);
            }
            DrawCircleV(pivot, 6, kMuted);
        }

        // ---- text
        if (show_panel) {
            DrawRectangle(0, 0, kPanelWidth, static_cast<int>(height), kPanel);
            int y = 20;
            const auto text = [&](const char* s, int size, Color colour) {
                DrawText(s, 20, y, size, colour);
                y += size + 9;
            };
            text(map_view ? "Flip map" : "Double pendulum", 26, kInk);
            text(name.c_str(), 20, kFirst);
            y += 4;
            if (map_view) {
                for (const char* line : {"How long until an arm first", "swings over the top?"}) text(line, 16, kInk);
                y += 4;
                for (const double t : {0.5, 2.0, 5.0, 10.0, 19.0, kNoFlip, kNeverFlips}) {
                    const Rgb c = flip_colour(t, kMapSeconds);
                    DrawRectangle(20, y, 26, 16, {c.r, c.g, c.b, 255});
                    DrawRectangleLines(20, y, 26, 16, kLine);
                    DrawText(t == kNeverFlips ? "never: too little energy" : t < 0 ? TextFormat("not within %.0f s", kMapSeconds) : TextFormat("%.1f s", t), 56, y, 16, kMuted);
                    y += 24;
                }
                y += 6;
                if (job->progress() < 1) text(TextFormat("computing: %d %%", static_cast<int>(100 * job->progress())), 16, kLast);
                if (on_map) {
                    text(label(pick1, pick2).c_str(), 16, kInk);
                    const int column = std::clamp(static_cast<int>((mouse.x - square.x) / side * kMapSize), 0, kMapSize - 1), row = std::clamp(static_cast<int>((1 - (mouse.y - square.y) / side) * kMapSize), 0, kMapSize - 1);
                    const double t = job->has(row) ? job->map().at(column, row) : 0;
                    if (t != 0) text(t == kNeverFlips ? "never flips" : t < 0 ? TextFormat("no flip within %.0f s", kMapSeconds) : TextFormat("flips after %.2f s", t), 16, kInk);
                }
            } else {
                text(TextFormat("%d pendulum%s", count, count == 1 ? "" : "s"), 20, kLast);
                if (count > 1) text(TextFormat("starts differ by %g degrees", difference), 16, kInk);
                text(TextFormat("time  %.1f s   (speed %gx)", run.time, speed), 16, kInk);
                text(rate > 0.1 ? TextFormat("chaos: tenfold apart every %.1f s", std::log(10.0) / rate) : "regular: starts stay together", 16, kInk);
                text(run.flipped < 0 ? (can_flip(run.system, run.start) ? "no flip yet" : "too little energy to flip") : TextFormat("first flip at %.2f s", run.flipped), 16, kInk);
                text(TextFormat("energy error  %.0e", std::fabs(energy(run.system, run.now.front()) - run.energy) / (std::fabs(potential(run.system, {})))), 16, kMuted);
                if (count > 1) {
                    y += 4;
                    text(TextFormat("distance, over %.0f seconds", kChartSeconds), 16, kMuted);
                    draw_chart(run, {20, static_cast<float>(y), kPanelWidth - 40, 130});
                }
            }
            y = std::max(y, static_cast<int>(height) - 236);
            for (const char* line : {"drag a mass to set the start", "1-8  starts     M  flip map", "Up, Down  more, fewer", "PgUp, PgDn  difference", "Left, Right  speed", "Space  pause     R  restart",
                                     "T  trails     H  hide this"})
                DrawText(line, 20, y, 16, kMuted), y += 31;
        }
        if (GetTime() < note_until) {
            const int size = 20, w = MeasureText(note.c_str(), size), x = std::max(10, static_cast<int>(pivot.x) - w / 2);
            DrawRectangle(x - 12, static_cast<int>(height) - 52, w + 24, 36, kPanel);
            DrawText(note.c_str(), x, static_cast<int>(height) - 44, size, kInk);
        }
        EndDrawing();
        if (options.frames && frame + 1 == options.frames && !options.screenshot.empty()) {
            const Image image = LoadImageFromScreen();
            written = ExportImage(image, options.screenshot.c_str());
            UnloadImage(image);
        }
    }
    job.reset();
    UnloadTexture(texture);
    CloseWindow();
    if (!written) std::fprintf(stderr, "double-pendulum: cannot write %s\n", options.screenshot.c_str());
    return written ? 0 : 1;
}
