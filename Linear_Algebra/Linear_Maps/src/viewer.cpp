// The window: drag the tips of the two basis vectors and watch the grid, the ellipse and the eigenvectors follow.
#include "viewer.hpp"

#include "picture.hpp"

#include <raylib.h>

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <fstream>
#include <vector>

using namespace linmap;

namespace {

constexpr Color kBackground{15, 16, 19, 255}, kPanel{22, 23, 26, 235}, kInk{230, 232, 236, 255}, kMuted{160, 164, 172, 255};
constexpr Color kPlainGrid{52, 54, 60, 255}, kMappedGrid{58, 92, 150, 255}, kRing{106, 166, 255, 255};
constexpr Color kI{255, 140, 66, 255}, kJ{72, 208, 128, 255}, kKept{226, 122, 214, 255}, kIterate{255, 214, 64, 255};

struct PlaneView {
    float unit = 90;  ///< pixels per unit
    Vector2 origin{0, 0};
    Vector2 at(Vec2 p) const { return {origin.x + unit * static_cast<float>(p.x), origin.y - unit * static_cast<float>(p.y)}; }
    Vec2 world(Vector2 s) const { return {(s.x - origin.x) / unit, (origin.y - s.y) / unit}; }
};

void arrow(const PlaneView& view, Vec2 tip, Color colour, float width) {
    const Vector2 from = view.at({0, 0}), to = view.at(tip);
    const float dx = to.x - from.x, dy = to.y - from.y, length = std::hypot(dx, dy);
    if (length < 2) {
        DrawCircleV(to, width, colour);
        return;
    }
    const float head = std::min(16.0F, length / 2), ux = dx / length, uy = dy / length;
    const Vector2 base{to.x - head * ux, to.y - head * uy};
    DrawLineEx(from, base, width, colour);
    // raylib wants the corners of a triangle counter-clockwise on screen
    DrawTriangle(to, {base.x + 0.45F * head * uy, base.y - 0.45F * head * ux}, {base.x - 0.45F * head * uy, base.y + 0.45F * head * ux}, colour);
}

void grid(const PlaneView& view, const Mat2& m, Color colour, int reach, float width) {
    for (int k = -reach; k <= reach; ++k) {
        const double at = k, far = reach;
        const float w = k == 0 ? width + 1 : width;
        DrawLineEx(view.at(m * Vec2{at, -far}), view.at(m * Vec2{at, far}), w, colour);
        DrawLineEx(view.at(m * Vec2{-far, at}), view.at(m * Vec2{far, at}), w, colour);
    }
}

double tidy(double value) { return std::round(value * 100) / 100; }

}  // namespace

int run_viewer(const ViewerOptions& options) {
    SetTraceLogLevel(LOG_WARNING);
    SetConfigFlags(FLAG_WINDOW_RESIZABLE | FLAG_MSAA_4X_HINT);
    InitWindow(1120, 760, "Linear Maps");
    if (!IsWindowReady()) {
        std::fprintf(stderr, "linear-maps: no window could be opened (try --report or --svg)\n");
        return 1;
    }
    SetWindowMinSize(640, 480);
    SetTargetFPS(60);

    Mat2 m = options.matrix;
    PlaneView view;
    double t = 1;  // position between the identity (0) and the map (1)
    bool playing = false, show_kept = true, show_ring = true, show_plain = true, show_panel = true;
    int held = 0;  // 1: dragging i, 2: dragging j
    std::vector<PowerStep> iterates;
    std::string note;
    double note_until = 0;
    const auto say = [&](std::string text) {
        note = std::move(text);
        note_until = GetTime() + 3;
    };
    const auto change = [&](const Mat2& next) {
        m = next;
        iterates.clear();
    };

    bool written = true;
    for (int frame = 0; !WindowShouldClose() && (options.frames == 0 || frame < options.frames); ++frame) {
        const float width = static_cast<float>(GetScreenWidth()), height = static_cast<float>(GetScreenHeight());
        view.origin = {width / 2 + (show_panel && width > 900 ? 150.0F : 0.0F), height / 2};
        view.unit = std::clamp(view.unit * std::pow(1.1F, GetMouseWheelMove()), 20.0F, 400.0F);

        // ---- input
        const Vector2 mouse = GetMousePosition();
        if (IsMouseButtonPressed(MOUSE_BUTTON_LEFT)) {
            const Mat2 now = between(m, t);
            const Vector2 i = view.at({now.a, now.c}), j = view.at({now.b, now.d});
            const float di = std::hypot(mouse.x - i.x, mouse.y - i.y), dj = std::hypot(mouse.x - j.x, mouse.y - j.y);
            if (std::min(di, dj) < 24) held = di <= dj ? 1 : 2;
        }
        if (IsMouseButtonReleased(MOUSE_BUTTON_LEFT)) held = 0;
        if (held) {
            Vec2 p = view.world(mouse);
            const double snap = IsKeyDown(KEY_LEFT_SHIFT) || IsKeyDown(KEY_RIGHT_SHIFT) ? 0.5 : 0.05;
            p = {tidy(std::round(p.x / snap) * snap), tidy(std::round(p.y / snap) * snap)};
            Mat2 next = m;
            (held == 1 ? next.a : next.b) = p.x;
            (held == 1 ? next.c : next.d) = p.y;
            change(next);
            t = 1;
            playing = false;
        }
        const auto& list = presets();
        for (std::size_t k = 0; k < list.size() && k < 9; ++k)
            if (IsKeyPressed(KEY_ONE + static_cast<int>(k))) {
                change(list[k].matrix);
                t = 0;
                playing = true;
                say(std::string(list[k].name) + ": " + list[k].note);
            }
        if (IsKeyPressed(KEY_SPACE)) {
            if (!playing && t >= 1) t = 0;
            playing = !playing;
        }
        if (IsKeyPressed(KEY_E)) show_kept = !show_kept;
        if (IsKeyPressed(KEY_C)) show_ring = !show_ring;
        if (IsKeyPressed(KEY_G)) show_plain = !show_plain;
        if (IsKeyPressed(KEY_H)) show_panel = !show_panel;
        if (IsKeyPressed(KEY_I)) {
            if (const auto inv = inverse(m)) change(*inv), say("replaced by the inverse");
            else say("this map has no inverse");
        }
        if (IsKeyPressed(KEY_T)) change(transpose(m)), say("transposed");
        if (IsKeyPressed(KEY_R)) change(Mat2{}), t = 1, playing = false;
        if (IsKeyPressed(KEY_P)) {
            iterates = power_iteration(m, iterates.empty() ? Vec2{1, 0.3} : iterates.front().v, static_cast<int>(iterates.size()));
            if (iterates.empty()) iterates = power_iteration(m, {1, 0.3}, 0);
        }
        if (IsKeyPressed(KEY_S)) {
            std::ofstream out("linear-map.svg", std::ios::binary);
            out << svg(m);
            out.close();
            say(out ? "wrote linear-map.svg" : "could not write linear-map.svg");
        }
        if (playing) {
            t += GetFrameTime() / 1.6;
            if (t >= 1) t = 1, playing = false;
        }

        // ---- picture
        const double eased = t * t * (3 - 2 * t);
        const Mat2 now = between(m, eased);
        BeginDrawing();
        ClearBackground(kBackground);
        const int reach = static_cast<int>(std::ceil(std::max(width, height) / view.unit)) + 1;
        if (show_plain) grid(view, Mat2{}, kPlainGrid, reach, 1);
        grid(view, now, kMappedGrid, std::min(4 * reach, 80), 1.5F);
        const Eigen kept = eigen(m);
        if (show_kept && kept.kind != EigenKind::Scalar) {
            for (int k = 0; k < kept.vectors; ++k)
                DrawLineEx(view.at(-2.0 * reach * kept.vector[k]), view.at(2.0 * reach * kept.vector[k]), 2.5F, Fade(kKept, 0.8F));
        }
        if (show_ring) {
            Vector2 last = view.at(now * Vec2{1, 0});
            for (int k = 1; k <= 96; ++k) {
                const Vector2 next = view.at(now * Vec2{std::cos(2 * kPi * k / 96), std::sin(2 * kPi * k / 96)});
                DrawLineEx(last, next, 3, kRing);
                last = next;
            }
        }
        for (std::size_t k = 0; k < iterates.size(); ++k)
            arrow(view, iterates[k].v, Fade(kIterate, 0.25F + 0.75F * static_cast<float>(k + 1) / static_cast<float>(iterates.size())), 3);
        arrow(view, {now.a, now.c}, kI, 5);
        arrow(view, {now.b, now.d}, kJ, 5);

        // ---- text
        if (show_panel) {
            DrawRectangle(0, 0, 330, static_cast<int>(height), kPanel);
            int y = 20;
            const auto text = [&](const std::string& s, int size, Color colour) {
                DrawText(s.c_str(), 20, y, size, colour);
                y += size + 9;
            };
            const auto wrapped = [&](const std::string& s, int size, Color colour) {
                std::string line;
                std::size_t at = 0;
                while (at < s.size()) {
                    std::size_t end = std::min(s.find(' ', at), s.size());
                    const std::string word = s.substr(at, end - at);
                    if (!line.empty() && MeasureText((line + " " + word).c_str(), size) > 290) text(line, size, colour), line.clear();
                    line += (line.empty() ? "" : " ") + word;
                    at = end + 1;
                }
                if (!line.empty()) text(line, size, colour);
            };
            text("Linear map", 26, kInk);
            text(TextFormat("i  ->  (%s, %s)", number(m.a).c_str(), number(m.c).c_str()), 20, kI);
            text(TextFormat("j  ->  (%s, %s)", number(m.b).c_str(), number(m.d).c_str()), 20, kJ);
            y += 6;
            wrapped(describe(m), 18, kInk);
            y += 6;
            text("determinant  " + number(determinant(now)), 18, kMuted);
            if (kept.kind == EigenKind::Complex)
                text("eigenvalues  " + number(kept.value[0]) + " +- " + number(kept.imaginary) + " i", 18, kMuted);
            else
                text("eigenvalues  " + number(kept.value[0]) + ", " + number(kept.value[1]), 18, kKept);
            const Svd d = svd(m);
            text("ellipse axes  " + number(d.s[0]) + ", " + number(d.s[1]), 18, kRing);
            if (!iterates.empty()) {
                text(TextFormat("power iteration, step %d", static_cast<int>(iterates.size()) - 1), 18, kIterate);
                text("estimate  " + number(iterates.back().rayleigh, 8), 18, kIterate);
            }
            y = std::max(y + 10, static_cast<int>(height) - 262);
            for (const char* line : {"drag the arrows (Shift: half steps)", "1-8  named maps", "Space  play from the identity", "P  power iteration step", "I  inverse    T  transpose",
                                     "E eigenvectors  C circle  G grid", "S  save an SVG    R  reset", "wheel  zoom    H  hide this"})
                DrawText(line, 20, y, 16, kMuted), y += 26;
        }
        if (GetTime() < note_until) {
            const int size = 20, w = MeasureText(note.c_str(), size);
            const int x = std::max(10, static_cast<int>(view.origin.x) - w / 2);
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
    CloseWindow();
    if (!written) std::fprintf(stderr, "linear-maps: cannot write %s\n", options.screenshot.c_str());
    return written ? 0 : 1;
}
