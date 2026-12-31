// The window: the spiral, the plane, and the staircase of the primes.
#include "viewer.hpp"

#include "picture.hpp"
#include "rebuilt.hpp"

#include <raylib.h>

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <optional>
#include <string>
#include <utility>
#include <vector>

using namespace primes;

namespace {

constexpr Color kBackground{15, 16, 19, 255}, kPanel{22, 23, 27, 255}, kLine{52, 54, 60, 255}, kInk{236, 237, 240, 255}, kMuted{150, 153, 162, 255}, kAccent{110, 168, 254, 255}, kCurve{250, 150, 70, 255}, kGood{120, 210, 140, 255};
constexpr int kPanelWidth = 320, kReach = 1100, kPlaces = 1200;
constexpr std::size_t kMarked = 10;
/// Squared lengths of the jumps. Between two primes other jumps are useless, and longer ones lead out of the picture.
constexpr std::array<int, 5> kGaussJumps{1, 2, 4, 8, 10};
constexpr std::array<int, 4> kEisensteinJumps{1, 3, 4, 7};

float to_f(double x) { return static_cast<float>(x); }
Color to_colour(const Rgb& c, unsigned char alpha = 255) { return {c.r, c.g, c.b, alpha}; }
std::string grouped(u64 n) {
    std::string s = std::to_string(n);
    for (std::size_t i = s.size(); i > 3; i -= 3) s.insert(i - 3, ",");
    return s;
}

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

/// A picture that is computed on the processor and shown as a texture. While something moves it is coarse.
class Canvas {
public:
    template <class Paint> void show(int x, int width, int height, bool moving, const Paint& paint) {
        if (moving) fine_ = false;
        if (stale_ || width != width_ || height != height_ || (!moving && !fine_)) {
            const Picture picture = paint(width, height, moving ? 1 : 2);
            if (texture_.id) UnloadTexture(texture_);
            const Image image{const_cast<Rgb*>(picture.pixels.data()), width, height, 1, PIXELFORMAT_UNCOMPRESSED_R8G8B8};
            texture_ = LoadTextureFromImage(image);
            width_ = width, height_ = height, stale_ = false, fine_ = !moving;
        }
        DrawTexture(texture_, x, 0, WHITE);
    }
    void renew() { stale_ = true; }
    void close() {
        if (texture_.id) UnloadTexture(texture_);
        texture_ = {};
    }

private:
    Texture2D texture_{};
    int width_ = 0, height_ = 0;
    bool stale_ = true, fine_ = false;
};

struct Area {
    int x, width, height;
};

/// The staircase, the smooth curve, the rebuilt one, and below it the wave that came last.
void draw_steps(const Rebuilt& curve, const Area& a, std::optional<int> pointed) {
    const float left = to_f(a.x + 58), right = to_f(a.x + a.width - 24), top = 36, wave_height = 0.2F * to_f(a.height), bottom = to_f(a.height) - wave_height - 66, middle = to_f(a.height) - 34 - wave_height / 2;
    const double end = curve.end(), most = 1.06 * curve.count(end);
    const auto x = [&](double v) { return to_f(left + (right - left) * v / end); };
    const auto y = [&](double v) { return to_f(bottom - (bottom - top) * std::max(v, -0.03 * most) / most); };
    const auto ticks = [](double range) {
        const double step = std::pow(10, std::floor(std::log10(range / 3)));
        return range / step > 12 ? 5 * step : range / step > 6 ? 2 * step : step;
    };
    for (double v = 0; v <= most; v += ticks(most)) {
        DrawLineEx({left, y(v)}, {right, y(v)}, 1, Fade(kLine, 0.7F));
        const char* label = TextFormat("%g", v);
        DrawText(label, static_cast<int>(left) - 10 - MeasureText(label, 10), static_cast<int>(y(v)) - 5, 10, kMuted);
    }
    for (double v = 0; v <= end; v += ticks(end)) {
        const char* label = TextFormat("%g", v);
        DrawText(label, static_cast<int>(x(v)) - MeasureText(label, 10) / 2, static_cast<int>(bottom) + 8, 10, kMuted);
    }
    const int places = curve.places();
    for (int i = 1; i < places; ++i) DrawLineEx({x(curve.x(i - 1)), y(curve.smooth(i - 1))}, {x(curve.x(i)), y(curve.smooth(i))}, 1.5F, Fade(kMuted, 0.7F));
    for (int n = 0; n < curve.end(); ++n) {
        const float level = y(curve.count(n));
        DrawLineEx({x(n), level}, {x(n + 1), level}, 2, kInk);
        if (curve.count(n + 1) > curve.count(n)) DrawLineEx({x(n + 1), level + 1}, {x(n + 1), y(curve.count(n + 1)) - 1}, 2, kInk);
    }
    if (curve.zeros() > 0)
        for (int i = 1; i < places; ++i) DrawLineEx({x(curve.x(i - 1)), y(curve.value(i - 1))}, {x(curve.x(i)), y(curve.value(i))}, 2.5F, kCurve);

    DrawLineEx({left, middle}, {right, middle}, 1, kLine);
    double largest = 1e-9;
    for (int i = 0; i < places; ++i) largest = std::max(largest, std::abs(curve.last_wave(i)));
    const auto swing = [&](int i) { return to_f(middle - wave_height / 2 * curve.last_wave(i) / largest); };
    if (curve.zeros() > 0)
        for (int i = 1; i < places; ++i) DrawLineEx({x(curve.x(i - 1)), swing(i - 1)}, {x(curve.x(i)), swing(i)}, 1.5F, kAccent);
    DrawText(curve.zeros() == 0 ? "no wave yet" : TextFormat("wave of zero %d, at most %.3f high", curve.zeros(), largest), static_cast<int>(left), a.height - 20, 10, kMuted);
    if (pointed) {
        const float at = x(curve.x(*pointed));
        DrawLineEx({at, top}, {at, bottom}, 1, kAccent);
        DrawCircleV({at, y(curve.value(*pointed))}, 4, curve.zeros() ? kCurve : kMuted);
    }
}

}  // namespace

int run_viewer(const ViewerOptions& options) {
    SetTraceLogLevel(LOG_WARNING);
    SetConfigFlags(FLAG_WINDOW_RESIZABLE | FLAG_MSAA_4X_HINT);
    InitWindow(1160, 760, "Prime Patterns");
    if (!IsWindowReady()) {
        std::fprintf(stderr, "prime-patterns: no window could be opened (try --report, --count or --image)\n");
        return 1;
    }
    SetWindowMinSize(860, 640);
    SetTargetFPS(60);

    Show show = options.show;
    const std::vector<std::uint32_t> small_primes = primes_up_to(20000);
    const std::vector<double> heights = zeros(kMostZeros);
    Canvas canvas;
    // The spiral
    Spiral spiral(options.start, options.rings);
    std::vector<Arm> best;
    int on_best = 0;
    double predicted_on_best = 0;
    const auto choose_best = [&] {
        best = spiral.richest(kMarked), on_best = 0, predicted_on_best = 0;
        for (const Arm& arm : best) {
            const Spiral::Tally t = spiral.tally(arm, small_primes);
            on_best += t.primes, predicted_on_best += t.expected();
        }
    };
    choose_best();
    std::optional<Arm> chosen;
    bool divisors = options.divisors, lines = options.lines;
    View spiral_view{0, 0, options.across > 0 ? options.across : 161};
    // The plane
    Lattice lattice = options.lattice;
    int jump = options.jump;
    Plane plane(lattice, kReach);
    Plane::Walk walk = plane.walk(jump);
    const auto fitting = [&] { return View{0, 0, std::clamp(2.25 * std::sqrt(static_cast<double>(plane.numbers().norm(walk.farthest))), 14.0, 2.05 * kReach)}; };
    View plane_view = fitting();
    if (options.across > 0) plane_view.across = options.across;
    // The staircase
    std::size_t range = static_cast<std::size_t>(std::find(kEnds.begin(), kEnds.end(), options.up_to) - kEnds.begin()) % kEnds.size();
    Rebuilt curve(kEnds[range], kPlaces);
    int wanted = options.zeros;
    bool playing = options.zeros == 0;
    double speed = 1, owed = 0;

    bool panel = true, written = true;
    int saved = 0;
    double note_until = 0, moved_at = -1;
    std::string note;

    for (int frame = 0; !WindowShouldClose() && (options.frames == 0 || frame < options.frames); ++frame) {
        const double now = GetTime(), passed = options.frames ? 1.0 / 60 : std::min(0.05, static_cast<double>(GetFrameTime()));
        const int left = panel ? kPanelWidth : 0;
        const Area area{left, std::max(16, GetScreenWidth() - left), std::max(16, GetScreenHeight())};
        const auto pressed = [](int key) { return IsKeyPressed(key) || IsKeyPressedRepeat(key); };
        const Vector2 mouse = GetMousePosition();
        const bool inside = IsCursorOnScreen() && options.frames == 0 && mouse.x > to_f(area.x);
        const int sideways = (pressed(KEY_RIGHT) ? 1 : 0) - (pressed(KEY_LEFT) ? 1 : 0), upwards = (pressed(KEY_UP) ? 1 : 0) - (pressed(KEY_DOWN) ? 1 : 0);
        const int plus = (pressed(KEY_EQUAL) || pressed(KEY_KP_ADD) ? 1 : 0) - (pressed(KEY_MINUS) || pressed(KEY_KP_SUBTRACT) ? 1 : 0);
        const auto say = [&](std::string s) { note = std::move(s), note_until = now + 3; };

        // ---- keys
        if (IsKeyPressed(KEY_TAB)) show = show == Show::Spiral ? Show::Plane : show == Show::Plane ? Show::Steps : Show::Spiral, canvas.renew();
        if (IsKeyPressed(KEY_H)) panel = !panel;
        View& view = show == Show::Plane ? plane_view : spiral_view;
        if (show == Show::Spiral) {
            u64 start = spiral.start();
            if (sideways) start = sideways > 0 ? start + 1 : std::max<u64>(start, 1) - 1;
            if (upwards) start = upwards > 0 ? std::min(kMostSieved, std::max<u64>(10, start * 10)) : start / 10;
            constexpr std::array<u64, 5> known{1, 17, 41, 1'000'000, 1'000'000'000'000};
            for (std::size_t k = 0; k < known.size(); ++k)
                if (IsKeyPressed(KEY_ONE + static_cast<int>(k))) start = known[k];
            if (start != spiral.start() && start <= kMostSieved) spiral = Spiral(start, options.rings), choose_best(), chosen.reset(), canvas.renew();
            if (IsKeyPressed(KEY_D)) divisors = !divisors, canvas.renew();
            if (IsKeyPressed(KEY_L)) lines = !lines, canvas.renew();
        } else if (show == Show::Plane) {
            const bool gauss = lattice == Lattice::Gauss;
            for (std::size_t k = 0; k < (gauss ? kGaussJumps.size() : kEisensteinJumps.size()); ++k)
                if (IsKeyPressed(KEY_ONE + static_cast<int>(k))) jump = gauss ? kGaussJumps[k] : kEisensteinJumps[k], walk = plane.walk(jump), view = fitting(), canvas.renew();
            if (IsKeyPressed(KEY_E)) lattice = gauss ? Lattice::Eisenstein : Lattice::Gauss, plane = Plane(lattice, kReach), jump = gauss ? 4 : 8, walk = plane.walk(jump), view = fitting(), canvas.renew();
        } else {
            if (sideways) wanted = std::clamp(curve.zeros() + sideways * (IsKeyDown(KEY_LEFT_SHIFT) || IsKeyDown(KEY_RIGHT_SHIFT) ? 10 : 1), 0, kMostZeros), playing = false;
            if (IsKeyPressed(KEY_HOME)) wanted = 0, playing = false;
            if (IsKeyPressed(KEY_END)) wanted = kMostZeros, playing = false;
            if (IsKeyPressed(KEY_SPACE)) playing = !playing, wanted = playing && curve.zeros() >= kMostZeros ? 0 : curve.zeros();
            if (upwards) speed = std::clamp(upwards > 0 ? speed * 2 : speed / 2, 0.125, 8.0);
            const std::size_t other = static_cast<std::size_t>(std::clamp(static_cast<int>(range) + plus + static_cast<int>(std::lround(GetMouseWheelMove())), 0, static_cast<int>(kEnds.size()) - 1));
            if (other != range) range = other, wanted = curve.zeros(), curve = Rebuilt(kEnds[range], kPlaces);
        }
        if (show != Show::Steps) {
            // Zoom around the mouse, drag to move.
            const double unit = view.unit(area.width, area.height), dx = inside ? (mouse.x - area.x - area.width / 2.0) / unit : 0, dy = inside ? (area.height / 2.0 - mouse.y) / unit : 0;
            const double least = 9, widest = show == Show::Spiral ? 2.0 * options.rings + 1 : 2.05 * kReach;
            const double across = std::clamp(view.across * std::exp(-0.18 * (static_cast<double>(GetMouseWheelMove()) + plus)), least, widest), factor = across / view.across;
            if (factor != 1) view.x += dx * (1 - factor), view.y += dy * (1 - factor), view.across = across, moved_at = now, canvas.renew();
            const Vector2 pull = GetMouseDelta();
            if (IsMouseButtonDown(MOUSE_BUTTON_LEFT) && inside && (pull.x != 0 || pull.y != 0)) view.x -= pull.x / unit, view.y += pull.y / unit, moved_at = now, canvas.renew();
            if (IsKeyPressed(KEY_ZERO)) view = show == Show::Spiral ? View{0, 0, 161} : fitting(), canvas.renew();
        }

        // ---- time
        if (show == Show::Steps) {
            if (playing) {
                owed += passed * speed * std::max(1.5, 0.35 * curve.zeros());
                wanted = std::min(kMostZeros, curve.zeros() + static_cast<int>(owed)), owed -= std::floor(owed);
                if (wanted == kMostZeros) playing = false;
            }
            if (wanted < curve.zeros()) curve.clear();
            // Many waves at once are spread over several pictures, so the window keeps answering.
            for (const double until = GetTime() + (options.frames ? 1e9 : 0.012); curve.zeros() < wanted && GetTime() < until;) curve.add(heights[static_cast<std::size_t>(curve.zeros())]);
        }

        // ---- picture
        BeginDrawing();
        ClearBackground(kBackground);
        const double unit = view.unit(area.width, area.height);
        const double px = inside ? view.x + (mouse.x - area.x - area.width / 2.0) / unit : 0, py = inside ? view.y + (area.height / 2.0 - mouse.y) / unit : 0;
        const bool moving = moved_at >= 0 && now - moved_at < 0.15;
        const auto to_screen = [&](double x, double y) { return Vector2{to_f(area.x + area.width / 2.0 + (x - view.x) * unit), to_f(area.height / 2.0 - (y - view.y) * unit)}; };
        std::optional<Cell> cell;
        std::optional<Whole> whole;
        std::optional<int> place;
        if (show == Show::Spiral) {
            const Cell c{static_cast<int>(std::lround(std::clamp(px, -1e6, 1e6))), static_cast<int>(std::lround(std::clamp(py, -1e6, 1e6)))};
            const std::optional<Arm> before = chosen;
            chosen.reset();
            if (inside && spiral.holds(c)) {
                cell = c;
                // The luckier one of the two diagonals through this number.
                const Arm up = arm_through(c, true), down = arm_through(c, false);
                const auto luck = [&](const Arm& r) { return luck_of(polynomial_of(r, static_cast<i64>(spiral.start())), small_primes); };
                if (c.ring() > 0) chosen = luck(up) >= luck(down) ? up : down;
            }
            if (!divisors && !(before == chosen)) moved_at = now, canvas.renew();
            canvas.show(area.x, area.width, area.height, moving, [&](int w, int h, int fine) { return picture_of(spiral, view, w, h, divisors, chosen ? std::vector<Arm>{*chosen} : lines ? best : std::vector<Arm>{}, fine); });
            if (divisors && chosen) {
                const Cell first = chosen->at(chosen->first_ring()), last = chosen->at(spiral.rings());
                DrawLineEx(to_screen(first.x, first.y), to_screen(last.x, last.y), 2, kInk);
            }
            if (unit > 20) {
                const int half_w = static_cast<int>(area.width / unit / 2) + 1, half_h = static_cast<int>(area.height / unit / 2) + 1, cx = static_cast<int>(view.x), cy = static_cast<int>(view.y);
                // Either all numbers in sight fit into their cells, or none is written.
                const int far = std::min(spiral.rings(), std::max(std::abs(cx) + half_w, std::abs(cy) + half_h));
                const std::string longest(std::to_string(spiral.number({far, -far})).size(), '0');
                const int size = MeasureText(longest.c_str(), 20) < unit - 6 ? 20 : MeasureText(longest.c_str(), 10) < unit - 4 ? 10 : 0;
                for (int y = cy - half_h; size > 0 && y <= cy + half_h; ++y)
                    for (int x = cx - half_w; x <= cx + half_w; ++x)
                        if (const Cell at{x, y}; spiral.holds(at)) {
                            const std::string s = std::to_string(spiral.number(at));
                            const Vector2 middle = to_screen(x, y);
                            DrawText(s.c_str(), static_cast<int>(middle.x) - MeasureText(s.c_str(), size) / 2, static_cast<int>(middle.y) - size / 2, size, spiral.prime(at) || divisors ? kBackground : kMuted);
                        }
            }
        } else if (show == Show::Plane) {
            const Numbers& numbers = plane.numbers();
            canvas.show(area.x, area.width, area.height, moving, [&](int w, int h, int fine) { return picture_of(plane, walk, view, w, h, fine); });
            if (unit > 5) {
                DrawLineEx(to_screen(view.x - 1e3, 0), to_screen(view.x + 1e3, 0), 1, Fade(kMuted, 0.35F)), DrawLineEx(to_screen(0, view.y - 1e3), to_screen(0, view.y + 1e3), 1, Fade(kMuted, 0.35F));
                const Whole zero;
                DrawCircleV(to_screen(numbers.x(zero), numbers.y(zero)), 3, kInk);
            }
            if (inside && std::hypot(px, py) <= kReach) {
                whole = numbers.nearest(px, py);
                DrawCircleLinesV(to_screen(numbers.x(*whole), numbers.y(*whole)), std::max(4.0F, to_f(0.5 * unit)), kInk);
            }
        } else {
            if (inside) place = std::clamp(static_cast<int>(std::lround(((mouse.x - area.x - 58) / (area.width - 82.0) * curve.end() - 2) / (curve.end() - 2.0) * (kPlaces - 1))), 0, kPlaces - 1);
            draw_steps(curve, area, place);
        }

        // ---- text
        if (panel) {
            const int height = GetScreenHeight();
            DrawRectangle(0, 0, kPanelWidth, height, kPanel);
            int y = 20;
            const auto line = [&](const std::string& s, int size, Color colour) { y += draw_wrapped(s, 20, y, kPanelWidth - 36, size, colour); };
            const auto fact = [&](const char* what, const std::string& value, Color colour = kInk) {
                DrawText(what, 20, y, 16, kMuted);
                DrawText(value.c_str(), kPanelWidth - 16 - MeasureText(value.c_str(), 16), y, 16, colour);
                y += 25;
            };
            const auto key = [&](const char* what, Color colour, int thick) { DrawRectangle(20, y + 8 - thick / 2, 18, thick, colour), DrawText(what, 48, y, 16, kMuted), y += 25; };
            std::vector<const char*> help;
            if (show == Show::Spiral) {
                line("The spiral", 26, kInk);
                line("All whole numbers, wound up from the middle. Primes are bright, and they like some diagonals.", 16, kMuted);
                fact("Starts with", grouped(spiral.start()));
                fact("Numbers", grouped(spiral.numbers()));
                fact("Primes", grouped(spiral.count()));
                y += 8;
                if (chosen) {
                    const Quadratic f = polynomial_of(*chosen, static_cast<i64>(spiral.start()));
                    const Spiral::Tally t = spiral.tally(*chosen, small_primes);
                    fact(spiral.prime(*cell) ? "Prime" : "Number", grouped(spiral.number(*cell)), spiral.prime(*cell) ? kGood : kInk);
                    line("on the diagonal", 16, kMuted);
                    line(text_of(f), 20, kCurve);
                    line(f.odd ? "for j = 1, 3, 5 ..." : "for j = 0, 2, 4 ...", 16, kMuted);
                    fact("Primes on it", std::to_string(t.primes));
                    fact("predicted", TextFormat("%.1f", t.expected()));
                    fact("elsewhere", TextFormat("%.1f", t.usual));
                    if (t.luck == 0) line(f.even() ? "All of its numbers are even." : "The polynomial is a product, and so are its numbers.", 16, kMuted);
                } else if (lines && !divisors) {
                    line("Marked: the ten half diagonals with the most primes, by prediction alone.", 16, kMuted);
                    fact("Primes on them", grouped(static_cast<u64>(on_best)));
                    fact("predicted", TextFormat("%.0f", predicted_on_best));
                }
                help = {"1-5  known starts", "Left, Right  start - 1, + 1", "Up, Down  start x 10, / 10", "D  divisors    L  lines", "Wheel, drag  zoom, move"};
            } else if (show == Show::Plane) {
                const Numbers& numbers = plane.numbers();
                const bool gauss = lattice == Lattice::Gauss;
                line(gauss ? "Gaussian primes" : "Eisenstein primes", 26, kInk);
                line(gauss ? "Numbers a + bi that have no factors. Walk from the middle, from prime to prime." : "Numbers a + bw that have no factors; w is a third of a turn. Walk from prime to prime.", 16, kMuted);
                fact("Longest jump", jump == 1 || jump == 4 ? TextFormat("%d", jump == 1 ? 1 : 2) : TextFormat("root of %d", jump));
                fact("Primes reached", grouped(walk.reached));
                fact("Farthest", numbers.text(walk.farthest));
                fact("Distance", TextFormat("%.2f", std::sqrt(static_cast<double>(numbers.norm(walk.farthest)))));
                fact("Jumps to the end", std::to_string(walk.steps));
                y += 6;
                for (int i = 0; i < 18; ++i) DrawRectangle(20 + i, y + 2, 1, 12, to_colour(ramp(i / 17.0)));
                DrawText("reached, first to last", 48, y, 16, kMuted), y += 25;
                key("out of reach", to_colour(kUnreached), 12);
                if (whole) {
                    y += 6;
                    line(numbers.text(*whole), 20, kInk);
                    const i64 norm = numbers.norm(*whole);
                    const int steps = plane.steps_to(*whole);
                    if (norm > 1 && numbers.prime(*whole)) line(steps >= 0 ? TextFormat("a prime, reached after %d jumps", steps) : "a prime that the walk does not reach", 16, kGood);
                    else if (norm > 1) line("= " + numbers.text(numbers.factors(*whole)), 16, kCurve);
                    else line(norm == 0 ? "zero" : "a unit: it divides everything", 16, kMuted);
                }
                help = {gauss ? "1-5  length of a jump" : "1-4  length of a jump", gauss ? "E  Eisenstein primes" : "E  Gaussian primes", "Wheel, drag  zoom, move", "0  the whole walk"};
            } else {
                line("The staircase", 26, kInk);
                line("The primes up to x go up by one at every prime. Each zero of the zeta function adds a wave, and the waves build the steps.", 16, kMuted);
                fact("Zeros", std::to_string(curve.zeros()));
                fact("The last one", curve.zeros() ? TextFormat("1/2 + %.3f i", heights[static_cast<std::size_t>(curve.zeros() - 1)]) : "-");
                fact("Off on average", TextFormat("%.3f", curve.miss()));
                y += 8;
                key("primes up to x", kInk, 2), key("without waves", kMuted, 2), key("rebuilt from the zeros", kCurve, 3), key("the last wave", kAccent, 2);
                if (place) {
                    y += 8;
                    const double x = curve.x(*place);
                    fact("x", TextFormat("%.1f", x));
                    fact("Primes up to x", std::to_string(curve.count(x)));
                    fact("rebuilt", TextFormat("%.2f", curve.value(*place)), kCurve);
                    fact("without waves", TextFormat("%.2f", curve.smooth(*place)));
                }
                help = {"Space  add waves, pause", "Left, Right  one zero (Shift: 10)", "Home, End  none, 500", "+, -, wheel  how far", "Up, Down  speed"};
            }
            help.insert(help.begin(), "Tab  spiral, plane, staircase"), help.push_back("H  hide this    S  save picture");
            const int at = std::max(y + 6, height - 24 * static_cast<int>(help.size()) - 12);
            for (std::size_t i = 0; i < help.size(); ++i) DrawText(help[i], 20, at + 24 * static_cast<int>(i), 16, kMuted);
            DrawLine(kPanelWidth, 0, kPanelWidth, height, kLine);
        }
        if (now < note_until) {
            const int w = MeasureText(note.c_str(), 20), x = area.x + area.width / 2 - w / 2;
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
            const std::string file = "prime-patterns-" + std::to_string(++saved) + ".png";
            say(save(file) ? "saved " + file : "cannot write " + file);
        }
        if (options.frames && frame + 1 == options.frames && !options.screenshot.empty()) written = save(options.screenshot);
    }
    canvas.close();
    CloseWindow();
    if (!written) std::fprintf(stderr, "prime-patterns: cannot write %s\n", options.screenshot.c_str());
    return written ? 0 : 1;
}
