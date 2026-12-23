// The window: draw a closed curve with the mouse and watch the largest circles of its Fourier series redraw it.
#include "viewer.hpp"

#include "picture.hpp"
#include "shapes.hpp"

#include <raylib.h>

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <fstream>

using namespace epicycles;

namespace {

constexpr Color kBackground{15, 16, 19, 255}, kPanel{22, 23, 26, 235}, kInk{230, 232, 236, 255}, kMuted{160, 164, 172, 255};
constexpr Color kOriginal{74, 77, 86, 255}, kCircle{106, 166, 255, 255}, kTrace{255, 140, 66, 255};
constexpr int kPanelWidth = 310;

struct PlaneView {
    float unit = 1;
    Vector2 origin{0, 0};
    Vector2 at(Point p) const { return {origin.x + unit * static_cast<float>(p.real()), origin.y - unit * static_cast<float>(p.imag())}; }
    Point world(Vector2 s) const { return {(s.x - origin.x) / unit, (origin.y - s.y) / unit}; }
};

}  // namespace

int run_viewer(const ViewerOptions& options) {
    SetTraceLogLevel(LOG_WARNING);
    SetConfigFlags(FLAG_WINDOW_RESIZABLE | FLAG_MSAA_4X_HINT);
    InitWindow(1120, 760, "Fourier Epicycles");
    if (!IsWindowReady()) {
        std::fprintf(stderr, "fourier-epicycles: no window could be opened (try --report or --svg)\n");
        return 1;
    }
    SetWindowMinSize(640, 480);
    SetTargetFPS(60);

    std::string name = options.name;
    std::size_t circles = options.circles;
    Curve samples, drawn, stroke;
    Series series;
    double t = 0, seconds = 12;
    bool paused = false, show_circles = true, show_original = true, show_panel = true, drawing = false;
    std::string note;
    double note_until = 0;
    const auto say = [&](std::string text) {
        note = std::move(text);
        note_until = GetTime() + 3;
    };
    const auto use = [&](const Curve& curve, const std::string& label) {
        samples = resample(curve);
        series = analyse(samples);
        drawn = synthesise(series, circles);
        name = label;
        t = 0;
    };
    const auto keep = [&](std::size_t count) {
        circles = std::clamp<std::size_t>(count, 1, kSamples - 1);
        drawn = synthesise(series, circles);
    };
    use(normalise(options.points), options.name);

    bool written = true;
    for (int frame = 0; !WindowShouldClose() && (options.frames == 0 || frame < options.frames); ++frame) {
        const float width = static_cast<float>(GetScreenWidth()), height = static_cast<float>(GetScreenHeight());
        const float left = show_panel ? static_cast<float>(kPanelWidth) : 0;
        PlaneView view;
        view.origin = {left + (width - left) / 2, height / 2};
        view.unit = std::min(width - left, height) / 3.0F;

        // ---- input
        const Vector2 mouse = GetMousePosition();
        if (IsMouseButtonPressed(MOUSE_BUTTON_LEFT) && mouse.x > left) {
            drawing = true;
            stroke.clear();
        }
        if (drawing) {
            const Point p = view.world(mouse);
            if (stroke.empty() || std::abs(p - stroke.back()) > 2 / view.unit) stroke.push_back(p);
            if (IsMouseButtonReleased(MOUSE_BUTTON_LEFT)) {
                drawing = false;
                if (stroke.size() >= 3 && perimeter(stroke) > 0.2) use(stroke, "your drawing");
                else say("draw a larger shape: hold the button and move");
            }
        }
        const auto& list = shapes();
        for (std::size_t k = 0; k < list.size() && k < 9; ++k)
            if (IsKeyPressed(KEY_ONE + static_cast<int>(k))) use(normalise(list[k].points()), list[k].name), say(list[k].note);
        const auto pressed = [](int key) { return IsKeyPressed(key) || IsKeyPressedRepeat(key); };
        const float wheel = GetMouseWheelMove();
        if (pressed(KEY_UP) || wheel > 0) keep(circles + 1);
        if ((pressed(KEY_DOWN) || wheel < 0) && circles > 1) keep(circles - 1);
        if (IsKeyPressed(KEY_PAGE_UP)) keep(circles * 2);
        if (IsKeyPressed(KEY_PAGE_DOWN)) keep(std::max<std::size_t>(1, circles / 2));
        if (pressed(KEY_RIGHT)) seconds = std::max(2.0, seconds / 1.25);
        if (pressed(KEY_LEFT)) seconds = std::min(120.0, seconds * 1.25);
        if (IsKeyPressed(KEY_SPACE)) paused = !paused;
        if (IsKeyPressed(KEY_C)) show_circles = !show_circles;
        if (IsKeyPressed(KEY_O)) show_original = !show_original;
        if (IsKeyPressed(KEY_H)) show_panel = !show_panel;
        if (IsKeyPressed(KEY_S)) {
            std::ofstream out("epicycles.svg", std::ios::binary);
            out << svg(series, circles, samples, seconds);
            out.close();
            say(out ? "wrote epicycles.svg: open it in a browser" : "could not write epicycles.svg");
        }
        if (!paused && !drawing) t += GetFrameTime() / seconds;
        t -= std::floor(t);

        // ---- picture
        BeginDrawing();
        ClearBackground(kBackground);
        if (drawing) {
            for (std::size_t i = 1; i < stroke.size(); ++i) DrawLineEx(view.at(stroke[i - 1]), view.at(stroke[i]), 3, kInk);
            if (stroke.size() > 1) DrawLineEx(view.at(stroke.back()), view.at(stroke.front()), 1.5F, Fade(kInk, 0.35F));
        } else {
            if (show_original)
                for (std::size_t i = 0; i < samples.size(); ++i) DrawLineEx(view.at(samples[i]), view.at(samples[(i + 1) % samples.size()]), 2, kOriginal);
            // The trace fades with age, over one whole turn.
            const std::size_t n = drawn.size();
            const std::size_t now = static_cast<std::size_t>(t * static_cast<double>(n)) % n;
            for (std::size_t age = 0; age + 1 < n; ++age) {
                const std::size_t i = (now + n - age) % n;
                DrawLineEx(view.at(drawn[i]), view.at(drawn[(i + n - 1) % n]), 3.5F, Fade(kTrace, 1.0F - 0.85F * static_cast<float>(age) / static_cast<float>(n)));
            }
            Point pen = series.centre;
            for (std::size_t i = 0; i < std::min(circles, series.terms.size()); ++i) {
                const Term& term = series.terms[i];
                const Point next = pen + term.c * turn(term.turns * t);
                const float radius = view.unit * static_cast<float>(term.radius());
                if (show_circles && radius > 0.7F) {
                    const Vector2 c = view.at(pen);
                    DrawRing(c, std::max(0.0F, radius - 0.75F), radius + 0.75F, 0, 360, std::clamp(static_cast<int>(radius), 16, 96), Fade(kCircle, 0.45F));
                    DrawLineEx(c, view.at(next), 1.5F, Fade(kInk, 0.8F));
                }
                pen = next;
            }
            DrawCircleV(view.at(pen), 5, kTrace);
        }

        // ---- text
        if (show_panel) {
            DrawRectangle(0, 0, kPanelWidth, static_cast<int>(height), kPanel);
            int y = 20;
            const auto text = [&](const char* s, int size, Color colour) {
                DrawText(s, 20, y, size, colour);
                y += size + 9;
            };
            text("Fourier epicycles", 26, kInk);
            text(name.c_str(), 20, kTrace);
            y += 6;
            text(TextFormat("%d circle%s", static_cast<int>(circles), circles == 1 ? "" : "s"), 20, kCircle);
            text(TextFormat("typical error  %.2f %%", 100 * rms_error(series, circles)), 18, kInk);
            y += 6;
            text("turns    radius", 16, kMuted);
            for (std::size_t i = 0; i < std::min<std::size_t>({circles, series.terms.size(), 8}); ++i)
                text(TextFormat("%+5d    %.4f", series.terms[i].turns, series.terms[i].radius()), 16, kInk);
            y = std::max(y + 10, static_cast<int>(height) - 236);
            for (const char* line : {"draw with the mouse", "1-8  built-in shapes", "Up, Down, wheel  circles", "PgUp, PgDn  double, halve", "Left, Right  speed", "Space  pause",
                                     "C circles   O original", "S  save an animated SVG", "H  hide this"})
                DrawText(line, 20, y, 16, kMuted), y += 24;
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
    if (!written) std::fprintf(stderr, "fourier-epicycles: cannot write %s\n", options.screenshot.c_str());
    return written ? 0 : 1;
}
