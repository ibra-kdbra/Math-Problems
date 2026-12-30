// The window: choose a system, let it grow, turn it, and watch the turtle draw it.
#include "viewer.hpp"

#include "growth.hpp"

#include <raylib.h>

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <fstream>
#include <utility>

using namespace lsys;

namespace {

constexpr Color kBackground{kPaper.r, kPaper.g, kPaper.b, 255}, kPanel{22, 23, 26, 255}, kInk{230, 232, 236, 255}, kMuted{160, 164, 172, 255}, kLine{74, 77, 86, 255}, kAccent{106, 166, 255, 255}, kAlarm{255, 137, 80, 255};
constexpr int kPanelWidth = 320;
constexpr double kMostShown = 300000;  // parts, so that a picture takes a fraction of a second

float to_f(double x) { return static_cast<float>(x); }

/// Text in lines of at most `width` pixels, broken at spaces, and inside a word that is too long. Returns the height used.
int draw_wrapped(const std::string& s, int x, int y, int width, int size, Color colour) {
    std::string line;
    int used = 0;
    const auto flush = [&] {
        DrawText(line.c_str(), x, y + used, size, colour);
        used += size + 4, line.clear();
    };
    for (std::size_t from = 0; from < s.size();) {
        const std::size_t space = std::min(s.find(' ', from), s.size());
        std::string word = s.substr(from, space - from);
        if (!line.empty() && MeasureText((line + " " + word).c_str(), size) > width && MeasureText(word.c_str(), size) <= width) flush();
        if (!line.empty()) line += ' ';
        for (const char c : word) {
            if (MeasureText((line + c).c_str(), size) > width) flush();
            line += c;
        }
        from = space + 1;
    }
    flush();
    return used + 5;
}

/// The most steps that still give a picture at once.
int most_steps(const Growth& growth) {
    int n = 0;
    while (n < kMostSteps && growth.length(n + 1) < 3e6 && growth.count(n + 1, "FG@") + 6 * growth.count(n + 1, "%") < kMostShown) ++n;
    return n;
}

/// One system with everything that is shown about it.
struct Grown {
    System system;
    Growth growth;
    int most, steps;
    double rate, symbols = 0;
    std::optional<int> degree;
    std::optional<double> scale, dimension;
    Drawing drawing;

    Grown(const System& s, int wanted, std::uint32_t seed) : system(s), growth(s), most(most_steps(growth)), steps(std::clamp(wanted, 0, most)), rate(growth.rate()), degree(growth.degree()), scale(growth.scale()), dimension(growth.dimension()) { draw_again(seed); }
    void draw_again(std::uint32_t seed) {
        symbols = 0;
        expand(system, steps, seed, [&](const Symbol&) { return ++symbols, true; });
        drawing = draw(system, steps, seed);
    }
};

void draw_shapes(const std::vector<Shape>& all) {
    for (const Shape& shape : all) {
        const Color c{shape.colour.r, shape.colour.g, shape.colour.b, 255};
        const auto corner = [&](int k) { return Vector2{to_f(shape.at[static_cast<std::size_t>(2 * k)]), to_f(shape.at[static_cast<std::size_t>(2 * k + 1)])}; };
        if (shape.corners == 2) {
            const Vector2 a = corner(0), b = corner(1);
            const float r = to_f(shape.width / 2);
            DrawLineEx(a, b, 2 * r, c);
            if (r > 1.2F) DrawPoly(a, 12, r, 0, c), DrawPoly(b, 12, r, 0, c);
            continue;
        }
        const Vector2 a = corner(0);
        for (int k = 1; k + 1 < shape.corners; ++k) {
            const Vector2 p = corner(k), q = corner(k + 1);
            if ((p.x - a.x) * (q.y - a.y) - (p.y - a.y) * (q.x - a.x) < 0) DrawTriangle(a, p, q, c);
            else DrawTriangle(a, q, p, c);
        }
    }
}

/// A number for the panel: 1023, 12.5 thousand, 3.1 million.
std::string large(double x) {
    if (x < 100000) return TextFormat("%.0f", x);
    if (x < 1e6) return TextFormat("%.0f thousand", x / 1e3);
    return TextFormat("%.1f million", x / 1e6);
}

}  // namespace

int run_viewer(const ViewerOptions& options) {
    SetTraceLogLevel(LOG_WARNING);
    SetConfigFlags(FLAG_WINDOW_RESIZABLE);
    InitWindow(1160, 760, "L-systems");
    if (!IsWindowReady()) {
        std::fprintf(stderr, "l-systems: no window could be opened (try --image, --report or --list)\n");
        return 1;
    }
    SetWindowMinSize(760, 600);
    SetTargetFPS(60);

    std::vector<Item> items = options.items;
    std::size_t at = options.item;
    std::uint32_t seed = options.seed;
    View view = options.view;
    Grown grown(items[at].system, options.steps.value_or(items[at].system.steps), seed);
    double share = 1, note_until = 0, looked = 0;
    long changed = options.file.empty() ? 0 : GetFileModTime(options.file.c_str());
    bool drawing = false, spinning = false, panel = true, stale = true, written = true;
    int saved = 0;
    std::string note, mistake;
    RenderTexture2D canvas{};

    const auto say = [&](std::string s) { note = std::move(s), note_until = GetTime() + 3; };
    const auto show = [&](std::size_t which) { at = which, grown = Grown(items[at].system, items[at].system.steps, seed), view = options.view, share = 1, drawing = false, stale = true; };

    for (int frame = 0; !WindowShouldClose() && (options.frames == 0 || frame < options.frames); ++frame) {
        const double now = GetTime(), passed = options.frames ? 1.0 / 60 : std::min(0.05, static_cast<double>(GetFrameTime()));
        const int left = panel ? kPanelWidth : 0, width = std::max(16, GetScreenWidth() - left), height = std::max(16, GetScreenHeight());
        const auto pressed = [](int key) { return IsKeyPressed(key) || IsKeyPressedRepeat(key); };
        const bool flat = grown.drawing.planar;

        // ---- the file, whenever it has changed
        if (!options.file.empty() && now - looked > 0.3) {
            looked = now;
            const long time = GetFileModTime(options.file.c_str());
            if (time != changed) {
                changed = time;
                try {
                    items[0].system = parse_system(read_file(options.file));
                    mistake.clear();
                    show(0);
                    say("read " + options.file + " again");
                } catch (const std::exception& e) {
                    mistake = e.what();
                }
            }
        }

        // ---- keys
        if (pressed(KEY_RIGHT)) show((at + 1) % items.size());
        if (pressed(KEY_LEFT)) show((at + items.size() - 1) % items.size());
        const int more = (pressed(KEY_UP) ? 1 : 0) - (pressed(KEY_DOWN) ? 1 : 0);
        if (more) {
            if (grown.steps + more > grown.most) say("more steps would be too much to draw");
            const int steps = std::clamp(grown.steps + more, 0, grown.most);
            if (steps != grown.steps) grown.steps = steps, grown.draw_again(seed), share = 1, drawing = false, stale = true;
        }
        const int wider = (pressed(KEY_EQUAL) || pressed(KEY_KP_ADD) ? 1 : 0) - (pressed(KEY_MINUS) || pressed(KEY_KP_SUBTRACT) ? 1 : 0);
        if (wider) {
            System system = grown.system;
            system.angle = std::clamp(system.angle + wider * (IsKeyDown(KEY_LEFT_SHIFT) || IsKeyDown(KEY_RIGHT_SHIFT) ? 0.1 : 1.0), -180.0, 180.0);
            grown = Grown(system, grown.steps, seed), stale = true;
        }
        if (IsKeyPressed(KEY_R)) {
            if (grown.system.random()) ++seed, grown.draw_again(seed), stale = true;
            else say("no chance in these rules: it always looks like this");
        }
        if (IsKeyPressed(KEY_SPACE)) {
            drawing = !drawing;
            if (drawing && share >= 1) share = 0;
        }
        if (IsKeyPressed(KEY_T)) {
            if (flat) say("this one is flat");
            else spinning = !spinning;
        }
        if (IsKeyPressed(KEY_ZERO)) view = options.view, stale = true;
        if (IsKeyPressed(KEY_H)) panel = !panel, stale = true;

        // ---- mouse
        const Vector2 mouse = GetMousePosition(), moved = GetMouseDelta();
        if (const float wheel = GetMouseWheelMove(); wheel != 0 && mouse.x > static_cast<float>(left)) {
            // What is under the pointer stays there.
            const double before = view.zoom, px = (mouse.x - left - width / 2.0) / height, py = (mouse.y - height / 2.0) / height;
            view.zoom = std::clamp(before * std::pow(1.15, static_cast<double>(wheel)), 0.2, 400.0);
            const double k = view.zoom / before;
            view.x = px - k * (px - view.x), view.y = py - k * (py - view.y), stale = true;
        }
        const bool turns = IsMouseButtonDown(MOUSE_BUTTON_LEFT) && !flat, shifts = IsMouseButtonDown(MOUSE_BUTTON_RIGHT) || (IsMouseButtonDown(MOUSE_BUTTON_LEFT) && flat);
        if ((turns || shifts) && mouse.x > static_cast<float>(left) && (moved.x != 0 || moved.y != 0)) {
            if (turns) view.yaw += 0.008 * static_cast<double>(moved.x), view.pitch = std::clamp(view.pitch + 0.008 * static_cast<double>(moved.y), -kPi / 2, kPi / 2);
            else view.x += static_cast<double>(moved.x) / height, view.y += static_cast<double>(moved.y) / height;
            stale = true;
        }

        // ---- time
        if (drawing) {
            share = std::min(1.0, share + passed / 8), stale = true;
            if (share >= 1) drawing = false;
        }
        if (spinning && !flat && !turns) view.yaw += 0.35 * passed, stale = true;

        // ---- picture, with four points per pixel. It is kept until something changes.
        if (canvas.texture.width != 2 * width || canvas.texture.height != 2 * height) {
            if (canvas.id) UnloadRenderTexture(canvas);
            canvas = LoadRenderTexture(2 * width, 2 * height);
            SetTextureFilter(canvas.texture, TEXTURE_FILTER_BILINEAR);
            stale = true;
        }
        if (stale) {
            std::vector<Shape> all = shapes(grown.system, grown.drawing, view, width, height, share);
            for (Shape& shape : all) {
                for (double& x : shape.at) x *= 2;
                shape.width *= 2;
            }
            BeginTextureMode(canvas);
            ClearBackground(kBackground);
            draw_shapes(all);
            EndTextureMode();
            stale = false;
        }
        BeginDrawing();
        ClearBackground(kBackground);
        DrawTexturePro(canvas.texture, {0, 0, to_f(2 * width), to_f(-2 * height)}, {to_f(left), 0, to_f(width), to_f(height)}, {0, 0}, 0, WHITE);

        // ---- text
        if (panel) {
            DrawRectangle(0, 0, kPanelWidth, height, kPanel);
            int y = 20;
            const auto line = [&](const std::string& s, int size, Color colour) { y += draw_wrapped(s, 20, y, kPanelWidth - 36, size, colour); };
            const auto fact = [&](const char* what, const std::string& value) {
                DrawText(what, 20, y, 16, kMuted);
                DrawText(value.c_str(), kPanelWidth - 16 - MeasureText(value.c_str(), 16), y, 16, kInk);
                y += 25;
            };
            const std::vector<const char*> help{"Left, Right  another system", "Up, Down  steps    +, -  angle", flat ? "Drag  move    Wheel  zoom" : "Drag  turn    Wheel  zoom    T  spin", "Space  watch the turtle draw", grown.system.random() ? "R  another plant    0  reset view" : "0  reset view", "H  hide this    S  PNG    V  SVG"};
            const int bottom = height - 24 * static_cast<int>(help.size()) - 12;
            line(items[at].name, 26, kInk);
            line(items[at].note, 16, kMuted);
            y += 6;
            fact("Steps", TextFormat("%d", grown.steps));
            fact("Angle", TextFormat("%g\u00b0", std::round(grown.system.angle * 10) / 10));
            fact("Symbols", large(grown.symbols));
            fact("Lines", large(static_cast<double>(grown.drawing.lines)));
            y += 8;
            if (grown.degree) fact("Lines grow", *grown.degree ? TextFormat("like steps^%d", *grown.degree) : "no more");
            else fact("Lines, every step", TextFormat("\u00d7 %.4g", grown.rate));
            if (grown.scale && *grown.scale > 1 + 1e-6) fact("Size, every step", TextFormat("\u00d7 %.4g", *grown.scale));
            if (grown.dimension) fact("Dimension", TextFormat("%.4f", *grown.dimension));
            y += 8;
            if (!mistake.empty() && at == 0) line(mistake, 16, kAlarm);
            // The rules, as many as there is room for.
            const std::string text = system_text(grown.system);
            for (std::size_t from = 0; from < text.size();) {
                const std::size_t end = text.find('\n', from);
                const std::string rule = text.substr(from, end - from);
                from = end + 1;
                if (rule.rfind("angle", 0) == 0 || rule.rfind("steps", 0) == 0 || rule.rfind("heading", 0) == 0 || rule.rfind("width", 0) == 0 || rule.rfind("look", 0) == 0) continue;
                const int needed = 19 * (MeasureText(rule.c_str(), 15) / (kPanelWidth - 36) + 1);
                if (y + needed + 20 > bottom) {
                    DrawText("...", 20, y, 15, kMuted);
                    break;
                }
                line(rule, 15, kAccent);
            }
            for (std::size_t i = 0; i < help.size(); ++i) DrawText(help[i], 20, bottom + 24 * static_cast<int>(i), 16, kMuted);
            DrawLine(kPanelWidth, 0, kPanelWidth, height, kLine);
        }
        if (now < note_until) {
            const int w = MeasureText(note.c_str(), 20), x = left + width / 2 - w / 2;
            DrawRectangle(x - 12, 16, w + 24, 36, Fade(kPanel, 0.92F));
            DrawText(note.c_str(), x, 24, 20, kInk);
        }
        EndDrawing();
        const auto save = [](const std::string& file) {
            const Image image = LoadImageFromScreen();
            const bool ok = ExportImage(image, file.c_str());
            UnloadImage(image);
            return ok;
        };
        if (IsKeyPressed(KEY_S)) {
            const std::string file = "l-systems-" + std::to_string(++saved) + ".png";
            say(save(file) ? "saved " + file : "cannot write " + file);
        }
        if (IsKeyPressed(KEY_V)) {
            const std::string file = "l-systems-" + std::to_string(++saved) + ".svg";
            std::ofstream out(file, std::ios::binary);
            if (out) write_svg(out, shapes(grown.system, grown.drawing, view, width, height, share), width, height);
            out.close();
            say(out ? "saved " + file : "cannot write " + file);
        }
        if (options.frames && frame + 1 == options.frames && !options.screenshot.empty()) written = save(options.screenshot);
    }
    if (canvas.id) UnloadRenderTexture(canvas);
    CloseWindow();
    if (!written) std::fprintf(stderr, "l-systems: cannot write %s\n", options.screenshot.c_str());
    return written ? 0 : 1;
}
