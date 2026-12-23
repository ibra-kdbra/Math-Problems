// The window: basins whose roots can be dragged, the function in colours, and the map of all cubics to pick one from.
#include "viewer.hpp"

#include "text.hpp"

#include <raylib.h>

#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstdio>
#include <fstream>
#include <memory>
#include <optional>
#include <thread>
#include <utility>

using namespace newton;

namespace {

constexpr Color kBackground{15, 16, 19, 255}, kPanel{22, 23, 26, 255}, kInk{230, 232, 236, 255}, kMuted{160, 164, 172, 255}, kLine{74, 77, 86, 255}, kAccent{106, 166, 255, 255};
constexpr int kPanelWidth = 320;
constexpr float kReach = 16;       ///< pixels from which a root can be taken
constexpr double kSettle = 0.12;   ///< seconds without a change before the sharp picture is computed
constexpr double kSmallest = 1e-11, kLargest = 1000;

Color screen(Rgb c) { return {c.r, c.g, c.b, 255}; }

/// The sharp picture, computed in the background: first one point per pixel, then nine.
class Job {
public:
    Job(const Scene& scene, const View& view, int width, int height) : quick_(scene, view, width, height), smooth_(quick_), done_(static_cast<std::size_t>(height)) {
        // One core stays free for the window.
        const unsigned threads = std::max(1U, std::thread::hardware_concurrency() - 1);
        for (unsigned i = 0; i < threads; ++i)
            pool_.emplace_back([this, height] {
                for (int k = next_++; k < 2 * height && !stop_; k = next_++) {
                    const int y = k % height, pass = 1 + k / height;
                    (pass == 1 ? quick_ : smooth_).compute(y, pass == 1 ? 1 : 3);
                    std::atomic<int>& mark = done_[static_cast<std::size_t>(y)];
                    for (int old = mark; old < pass && !mark.compare_exchange_weak(old, pass);) {}
                    ++rows_;
                }
            });
    }
    ~Job() {
        stop_ = true;
        for (std::thread& t : pool_) t.join();
    }
    Job(const Job&) = delete;
    Job& operator=(const Job&) = delete;

    int rows() const { return rows_; }
    bool finished() const { return rows_ == 2 * quick_.height(); }
    /// The best row there is, or null.
    const Rgb* row(int y) const {
        const int pass = done_[static_cast<std::size_t>(y)];
        return pass == 0 ? nullptr : (pass == 1 ? quick_ : smooth_).row(y);
    }

private:
    Picture quick_, smooth_;
    std::vector<std::atomic<int>> done_;
    std::atomic<int> next_{0}, rows_{0};
    std::atomic<bool> stop_{false};
    std::vector<std::thread> pool_;
};

/// Text in lines of at most `width` pixels, broken at spaces; returns the height used.
int draw_wrapped(const std::string& s, int x, int y, int width, int size, Color colour) {
    std::string line;
    int used = 0;
    for (std::size_t from = 0; from < s.size();) {
        const std::size_t space = std::min(s.find(' ', from), s.size());
        const std::string word = s.substr(from, space - from), longer = line.empty() ? word : line + " " + word;
        if (!line.empty() && MeasureText(longer.c_str(), size) > width) {
            DrawText(line.c_str(), x, y + used, size, colour);
            used += size + 5, line = word;
        } else {
            line = longer;
        }
        from = space + 1;
    }
    DrawText(line.c_str(), x, y + used, size, colour);
    return used + size + 9;
}

std::string count(std::size_t n, const std::string& what) { return std::to_string(n) + " " + what + (n == 1 ? "" : "s"); }

}  // namespace

int run_viewer(const ViewerOptions& options) {
    SetTraceLogLevel(LOG_WARNING);
    SetConfigFlags(FLAG_WINDOW_RESIZABLE | FLAG_MSAA_4X_HINT);
    InitWindow(1160, 760, "Newton Fractals");
    if (!IsWindowReady()) {
        std::fprintf(stderr, "newton-fractals: no window could be opened (try --report or --image)\n");
        return 1;
    }
    SetWindowMinSize(700, 560);
    SetTargetFPS(60);

    Scene scene = options.scene;
    const bool started_on_cubics = scene.show == Show::Cubics;
    View plane = started_on_cubics ? fit(scene.function) : options.view, map = started_on_cubics ? options.view : View{};
    int plane_limit = started_on_cubics && !options.limit_given ? 60 : scene.limit, map_limit = started_on_cubics || options.limit_given ? scene.limit : 200;
    std::string name = options.name, note;
    double note_until = 0, changed_at = -1, next_growth = 0;
    bool show_panel = true, changed = true, growing = false, grown = false, moved = false, written = true;
    int held = -1, block = 3, painted = 0, saved = 0;  // held: index of a root, or of a pole after the roots
    std::optional<Complex> path_from;
    Vector2 pressed_at{0, 0};
    std::unique_ptr<Job> job;
    std::vector<Color> pixels;
    Texture2D texture{};

    const auto say = [&](std::string s) { note = std::move(s), note_until = GetTime() + 3; };
    const auto is_map = [&] { return scene.show == Show::Cubics; };
    const auto edited = [&] { name = "your function", changed = true; };
    const auto points = [&] { return scene.function.roots.size() + scene.function.poles.size(); };
    const auto point = [&](int k) -> Complex& {
        const std::size_t i = static_cast<std::size_t>(k), roots = scene.function.roots.size();
        return i < roots ? scene.function.roots[i] : scene.function.poles[i - roots];
    };

    for (int frame = 0; !WindowShouldClose() && (options.frames == 0 || frame < options.frames); ++frame) {
        const double now = GetTime();
        const int left = show_panel ? kPanelWidth : 0, width = std::max(16, GetScreenWidth() - left), height = std::max(16, GetScreenHeight());
        const Vector2 mouse = GetMousePosition();
        const bool over = mouse.x >= static_cast<float>(left);
        View& view = is_map() ? map : plane;
        const auto unit = [&] { return 2 * view.radius / std::min(width, height); };
        const auto to_plane = [&](Vector2 p) { return view.centre + unit() * Complex(p.x - left - 0.5 * width, 0.5 * height - p.y); };
        const auto to_screen = [&](Complex z) {
            const Complex d = (z - view.centre) / unit();
            return Vector2{static_cast<float>(std::clamp(left + 0.5 * width + d.real(), -1e5, 1e5)), static_cast<float>(std::clamp(0.5 * height - d.imag(), -1e5, 1e5))};
        };
        const auto nearest = [&](Vector2 p) {
            int best = -1;
            float least = kReach;
            for (int k = 0; !is_map() && k < static_cast<int>(points()); ++k) {
                const Vector2 q = to_screen(point(k));
                if (const float d = std::hypot(q.x - p.x, q.y - p.y); d < least) least = d, best = k;
            }
            return best;
        };

        // ---- keys
        const auto pressed = [](int key) { return IsKeyPressed(key) || IsKeyPressedRepeat(key); };
        const auto& list = presets();
        for (std::size_t k = 0; k < list.size() && k < 9; ++k)
            if (IsKeyPressed(KEY_ONE + static_cast<int>(k))) {
                scene.function = list[k].function, name = list[k].name, plane = fit(scene.function), path_from.reset(), changed = true;
                if (is_map()) scene.show = Show::Basins;
                say(list[k].note);
            }
        if (IsKeyPressed(KEY_TAB)) scene.show = scene.show == Show::Basins ? Show::Function : is_map() ? Show::Basins : Show::Cubics, growing = false, scene.after = -1, changed = true;
        if (IsKeyPressed(KEY_M) && !is_map()) scene.method.rule = scene.method.rule == Rule::Newton ? Rule::Halley : Rule::Newton, changed = true;
        if (!is_map())
            for (const auto& [key, by] : {std::pair{KEY_RIGHT, 0.05}, std::pair{KEY_LEFT, -0.05}})
                if (pressed(key)) scene.method.factor = std::clamp(std::round((scene.method.factor + by) * 20) / 20, 0.2, 1.8), changed = true;
        int& limit = is_map() ? map_limit : plane_limit;
        if (pressed(KEY_UP)) limit = std::min(5000, limit * 5 / 4), changed = true;
        if (pressed(KEY_DOWN)) limit = std::max(10, limit * 4 / 5), changed = true;
        if (IsKeyPressed(KEY_HOME) || IsKeyPressed(KEY_R)) view = is_map() ? View{} : fit(scene.function), changed = true;
        if (IsKeyPressed(KEY_H)) show_panel = !show_panel, changed = true;
        if (IsKeyPressed(KEY_C)) path_from.reset();
        for (const auto& [key, to] : {std::pair{KEY_A, &scene.function.roots}, std::pair{KEY_P, &scene.function.poles}})
            if (IsKeyPressed(key) && !is_map() && over && held < 0) {
                if (points() < kMostPoints) to->push_back(to_plane(mouse)), edited();
                else say("no more than eight roots and poles");
            }
        if ((IsKeyPressed(KEY_DELETE) || IsKeyPressed(KEY_BACKSPACE) || IsKeyPressed(KEY_X)) && held < 0)
            if (const int k = nearest(mouse); k >= 0) {
                const int roots = static_cast<int>(scene.function.roots.size());
                if (k < roots && roots == 1) say("one root has to stay");
                else if (k < roots) scene.function.roots.erase(scene.function.roots.begin() + k), edited();
                else scene.function.poles.erase(scene.function.poles.begin() + (k - roots)), edited();
            }
        if (IsKeyPressed(KEY_SPACE) && scene.show == Show::Basins) growing = !growing, scene.after = growing ? 0 : -1, next_growth = now + 0.8, changed = true;
        if (growing && now >= next_growth) {
            ++scene.after, grown = true;
            next_growth = now + std::max(0.15, 0.8 * std::pow(0.85, scene.after));
            if (scene.after >= std::min(limit, 40)) growing = false, scene.after = -1;
        }
        if (IsKeyPressed(KEY_S)) {
            Picture picture(scene, view, 2 * width, 2 * height);
            picture.compute_all(2);
            const std::string file = "newton-fractal-" + std::to_string(++saved) + ".bmp";
            std::ofstream out(file, std::ios::binary);
            write_bmp(out, picture);
            out.close();
            say(out ? "saved " + file : "cannot write " + file);
        }

        // ---- mouse
        if (const float wheel = GetMouseWheelMove(); wheel != 0 && over) {
            const Complex fixed = to_plane(mouse);
            view.radius = std::clamp(view.radius * std::pow(0.85, static_cast<double>(wheel)), kSmallest, kLargest);
            view.centre += fixed - to_plane(mouse), changed = true;
        }
        if (IsMouseButtonPressed(MOUSE_BUTTON_LEFT) && over) held = nearest(mouse), pressed_at = mouse, moved = false;
        if (IsMouseButtonDown(MOUSE_BUTTON_LEFT) && pressed_at.x > 0) {
            if (std::hypot(mouse.x - pressed_at.x, mouse.y - pressed_at.y) > 4) moved = true;
            const Vector2 by = GetMouseDelta();
            if (moved && (by.x != 0 || by.y != 0)) {
                if (held >= 0) point(held) = to_plane(mouse), edited();
                else view.centre += unit() * Complex(-by.x, by.y), changed = true;
            }
        }
        if (IsMouseButtonReleased(MOUSE_BUTTON_LEFT) && pressed_at.x > 0) {
            if (held >= 0 && moved) {  // dropped on another root: exactly there, a double root
                const int roots = static_cast<int>(scene.function.roots.size());
                for (int k = 0; held < roots && k < roots; ++k) {
                    const Vector2 q = to_screen(point(k));
                    if (k != held && std::hypot(q.x - mouse.x, q.y - mouse.y) < kReach / 2) point(held) = point(k), say("a double root"), edited();
                }
            } else if (!moved && is_map()) {
                scene.function = cubic(to_plane(mouse)), name = "a cubic from the map", plane = fit(scene.function), path_from = middle(to_plane(mouse));
                scene.show = Show::Basins, scene.method = {}, changed = true;
            } else if (!moved && held < 0) {
                path_from = to_plane(mouse);
            }
            held = -1, pressed_at = {0, 0};
        }

        // ---- picture: a coarse one at once, the sharp one when nothing has changed for a moment
        if (texture.width != width || texture.height != height) {
            if (texture.id) UnloadTexture(texture);
            const Image blank = GenImageColor(width, height, kBackground);
            texture = LoadTextureFromImage(blank);
            UnloadImage(blank);
            pixels.assign(static_cast<std::size_t>(width) * static_cast<std::size_t>(height), kBackground);
            changed = true;
        }
        scene.limit = is_map() ? map_limit : plane_limit;
        const View& shown = is_map() ? map : plane;
        if (changed) {
            changed = false, changed_at = now, painted = 0;
            job.reset();
            Picture coarse(scene, shown, (width + block - 1) / block, (height + block - 1) / block);
            const double before = GetTime();
            coarse.compute_all(1);
            const double took = GetTime() - before;
            for (int y = 0; y < height; ++y)
                for (int x = 0; x < width; ++x) pixels[static_cast<std::size_t>(y) * static_cast<std::size_t>(width) + static_cast<std::size_t>(x)] = screen(coarse.row(y / block)[x / block]);
            UpdateTexture(texture, pixels.data());
            // Aim at pictures that take about 10 ms while something moves.
            if (took > 0.016 && block < 10) ++block;
            if (took < 0.005 && block > 2) --block;
        } else if (grown || (!job && painted == 0 && now - changed_at > kSettle)) {
            job.reset();  // stops the old one first
            job = std::make_unique<Job>(scene, shown, width, height), painted = 0;
        }
        grown = false;
        if (job && job->rows() != painted) {
            painted = job->rows();
            for (int y = 0; y < height; ++y)
                if (const Rgb* row = job->row(y)) std::transform(row, row + width, pixels.begin() + static_cast<std::ptrdiff_t>(y) * width, screen);
            UpdateTexture(texture, pixels.data());
        }

        BeginDrawing();
        ClearBackground(kBackground);
        DrawTexture(texture, left, 0, WHITE);
        const auto ring = [](Vector2 at, float r, Color inside) {
            DrawCircleV(at, r + 2.5F, BLACK);
            DrawCircleV(at, r + 1, WHITE);
            DrawCircleV(at, r - 1, inside);
        };
        if (is_map()) {
            ring(to_screen(-1), 6, screen(kRootColours[0]));
            ring(to_screen(1), 6, screen(kRootColours[1]));
        } else {
            if (path_from) {
                Complex z = *path_from;
                std::vector<Vector2> path{to_screen(z)};
                for (int n = 0; n < 80 && std::norm(z) < 1e12; ++n) path.push_back(to_screen(z = step(scene.function, scene.method, z)));
                for (const auto& [thick, colour] : {std::pair{4.0F, Fade(BLACK, 0.6F)}, std::pair{1.8F, WHITE}})
                    for (std::size_t i = 1; i < path.size(); ++i) DrawLineEx(path[i - 1], path[i], thick, colour);
                for (std::size_t i = 0; i < path.size(); ++i) DrawCircleV(path[i], i == 0 ? 6.0F : 3.5F, BLACK), DrawCircleV(path[i], i == 0 ? 4.5F : 2.2F, WHITE);
            }
            for (int k = static_cast<int>(points()); k-- > 0;) {
                const Vector2 at = to_screen(point(k));
                if (k < static_cast<int>(scene.function.roots.size())) {
                    ring(at, k == held ? 10.0F : 7.5F, screen(kRootColours[static_cast<std::size_t>(k)]));
                } else {
                    DrawRectangleRec({at.x - 9, at.y - 9, 18, 18}, BLACK);
                    DrawRectangleRec({at.x - 7.5F, at.y - 7.5F, 15, 15}, WHITE);
                    DrawText("P", static_cast<int>(at.x) - 3, static_cast<int>(at.y) - 5, 10, BLACK);
                }
            }
        }

        // ---- text
        if (show_panel) {
            DrawRectangle(0, 0, kPanelWidth, height, kPanel);
            int y = 20;
            const auto say_line = [&](const std::string& s, int size, Color colour) { y += draw_wrapped(s, 20, y, kPanelWidth - 36, size, colour); };
            say_line(is_map() ? "All cubics" : scene.show == Show::Function ? "The function" : "Newton's method", 26, kInk);
            const Complex here = to_plane(mouse);
            const auto digits = [&] { return std::clamp(static_cast<int>(std::ceil(-std::log10(unit()))) + 1, 3, 15); };
            const auto outcome = [&](const Journey& j, const char* what) -> std::string {
                if (j.root < 0) return "runs off to infinity";
                if (!j.arrived) return TextFormat("no root within %d steps", scene.limit);
                return TextFormat("%s %d after %d steps", what, j.root + 1, static_cast<int>(std::ceil(j.steps)));
            };
            if (is_map()) {
                say_line("Two roots stay at -1 and 1. Every point is a place for the third one.", 16, kInk);
                say_line("The colour is the root found from the middle of the three. Black: Newton's method gets stuck. Click to see that cubic.", 16, kMuted);
                if (over) say_line(text(here, digits()), 16, kInk), say_line(outcome(follow(cubic(here), {}, middle(here), scene.limit), "root"), 16, kInk);
            } else {
                say_line(name, 20, kAccent);
                if (const std::string s = text(scene.function, 3); s.size() < 70) say_line(s, 16, kInk);
                else say_line(count(scene.function.roots.size(), "root") + ", " + count(scene.function.poles.size(), "pole"), 16, kInk);
                if (scene.show == Show::Basins) say_line(TextFormat("%s, step factor %.2f", scene.method.rule == Rule::Newton ? "Newton" : "Halley", scene.method.factor), 16, kInk);
                y += 4;
                for (std::size_t k = 0; k < scene.function.roots.size(); ++k, y += 23) {
                    DrawCircle(28, y + 8, 7, screen(kRootColours[k]));
                    DrawText(text(scene.function.roots[k], 4).c_str(), 44, y, 16, kMuted);
                }
                for (const Complex p : scene.function.poles) DrawRectangle(22, y + 2, 12, 12, WHITE), DrawText((text(p, 4) + "  (pole)").c_str(), 44, y, 16, kMuted), y += 23;
                y += 8;
                if (over && scene.show == Show::Function) {
                    const Complex v = value(scene.function, here);
                    say_line("z = " + text(here, digits()), 16, kInk);
                    say_line(TextFormat("size %.3g, angle %d degrees", std::abs(v), static_cast<int>(std::lround(std::arg(v) * 180 / kPi))), 16, kInk);
                } else if (over) {
                    say_line(text(here, digits()), 16, kInk);
                    say_line(scene.after >= 0 ? TextFormat("picture after %d steps", scene.after) : outcome(follow(scene.function, scene.method, here, scene.limit), "root"), 16, kInk);
                }
            }
            if (scene.show != Show::Function) say_line(TextFormat("at most %d steps", scene.limit), 16, kMuted);
            static constexpr const char* help[] = {"Tab  basins, function, all cubics", "1-8  functions    H  hide this", "Drag  a root, or the plane", "Wheel  zoom    R  reset view", "Click  path of a point    C  clear",
                                                   "A, P, X  add root, pole; remove", "M  Newton or Halley", "Left, Right  step factor", "Up, Down  most steps", "Space  grow    S  save picture"};
            const int lines = static_cast<int>(std::size(help)), at = std::max(y + 6, height - 24 * lines - 12);
            for (int i = 0; i < lines; ++i) DrawText(help[i], 20, at + 24 * i, 16, kMuted);
            DrawLine(kPanelWidth, 0, kPanelWidth, height, kLine);
        }
        if (now < note_until) {
            const int w = MeasureText(note.c_str(), 20), x = std::max(10, left + width / 2 - w / 2);
            DrawRectangle(x - 12, height - 52, w + 24, 36, Fade(kPanel, 0.92F));
            DrawText(note.c_str(), x, height - 44, 20, kInk);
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
    if (!written) std::fprintf(stderr, "newton-fractals: cannot write %s\n", options.screenshot.c_str());
    return written ? 0 : 1;
}
