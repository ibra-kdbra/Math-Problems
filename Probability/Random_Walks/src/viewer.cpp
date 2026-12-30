// The window: walkers that wander off, a Galton board, and averages that settle down.
#include "viewer.hpp"

#include "board.hpp"

#include <raylib.h>

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <optional>
#include <utility>
#include <vector>

using namespace walks;

namespace {

constexpr Color kBackground{15, 16, 19, 255}, kPanel{22, 23, 26, 255}, kInk{230, 232, 236, 255}, kMuted{160, 164, 172, 255}, kLine{74, 77, 86, 255}, kAccent{106, 166, 255, 255}, kBars{74, 118, 190, 255}, kCurve{255, 160, 90, 255};
// The averages leave out the first one, the colour of the bell curve.
constexpr Color kTrails[] = {{255, 137, 80, 255}, {71, 207, 121, 255}, {252, 182, 13, 255}, {251, 120, 176, 255}, {5, 203, 198, 255}, {164, 145, 255, 255}};
constexpr int kFollowed = 5, kPanelWidth = 320, kMostSteps = 10000, kMostBalls = 100000, kMostFalling = 40, kPeople = 4000, kMostSize = 1000;

float to_f(double x) { return static_cast<float>(x); }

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

/// Something that speeds up as it goes, so that every doubling takes the same time. Returns how many are due now.
class Pace {
public:
    int due(double seconds, double done, double slowest) {
        owed_ += seconds * std::max(slowest, 0.35 * done);
        const int now = static_cast<int>(owed_);
        owed_ -= now;
        return now;
    }

private:
    double owed_ = 0;
};

struct Area {
    float x, y, width, height;
};

/// The walkers and the ways of the first few.
class Walkers {
public:
    Walkers(Step kind, int count, std::uint32_t seed) : crowd_(kind, count, seed), ways_(static_cast<std::size_t>(std::min(count, kFollowed)), {{0, 0}}) {
        if (kind == Step::Square) home_ = chance_home(2, kMostSteps);
    }
    void step(int n) {
        for (n = std::min(n, kMostSteps - crowd_.steps()); n > 0; --n) {
            crowd_.step();
            for (std::size_t i = 0; i < ways_.size(); ++i) ways_[i].push_back({to_f(crowd_.x(static_cast<int>(i))), to_f(crowd_.y(static_cast<int>(i)))});
        }
    }
    const Crowd& crowd() const { return crowd_; }
    bool finished() const { return crowd_.steps() >= kMostSteps; }
    /// The chance of having been home by now; only known on the square grid.
    std::optional<double> home() const { return home_.empty() ? std::nullopt : std::optional(home_[static_cast<std::size_t>(crowd_.steps() / 2)]); }

    void draw(const Area& a) const {
        // The scale follows the circle that holds half of the walkers, so the crowd always looks the same size.
        const double half = half_radius(crowd_.kind(), std::max(crowd_.steps(), 6)), scale = 0.5 * std::min(a.width, a.height) / (2.9 * half);
        const auto at = [&](double x, double y) { return Vector2{to_f(std::clamp(a.x + 0.5 * a.width + scale * x, -1e5, 1e5)), to_f(std::clamp(a.y + 0.5 * a.height - scale * y, -1e5, 1e5))}; };
        // On a grid many walkers share a point. While the points are far apart, large pale dots add up and show how many.
        const bool grid = crowd_.kind() == Step::Square || crowd_.kind() == Step::Forward;
        const float small = crowd_.walkers() > 20000 ? 1.5F : crowd_.walkers() > 500 ? 2.5F : 4.0F, dot = grid ? std::clamp(to_f(0.45 * scale), small, 10.0F) : small;
        const Color crowd = Fade(kAccent, std::max(0.15F, 0.75F * small / dot));
        for (int i = static_cast<int>(ways_.size()); i < crowd_.walkers(); ++i) {
            const Vector2 p = at(crowd_.x(i), crowd_.y(i));
            DrawRectangleRec({p.x - dot / 2, p.y - dot / 2, dot, dot}, crowd);
        }
        for (std::size_t i = 0; i < ways_.size(); ++i) {
            const std::vector<Vector2>& way = ways_[i];
            for (std::size_t k = 1; k < way.size(); ++k) DrawLineEx(at(way[k - 1].x, way[k - 1].y), at(way[k].x, way[k].y), 1.5F, Fade(kTrails[i], 0.75F));
        }
        const Vector2 middle = at(0, 0);
        const float radius = to_f(scale * half_radius(crowd_.kind(), crowd_.steps()));
        DrawRing(middle, radius - 1, radius + 1, 0, 360, 96, kInk);
        DrawCircleV(middle, 4, kInk);
        for (std::size_t i = 0; i < ways_.size(); ++i) DrawCircleV(at(ways_[i].back().x, ways_[i].back().y), 6, kBackground), DrawCircleV(at(ways_[i].back().x, ways_[i].back().y), 4.5F, kTrails[i]);
    }

private:
    Crowd crowd_;
    std::vector<std::vector<Vector2>> ways_;
    std::vector<double> home_;
};

/// The board with the balls that are on their way down.
class Balls {
public:
    Balls(int rows, double right, std::uint32_t seed) : board_(rows, right, seed), chance_(binomial(rows, right)) {}
    /// Lets go of n balls. Only a few are shown falling; the others are in their bins at once.
    void release(int n) {
        n = static_cast<int>(std::min<long long>(n, kMostBalls - board_.balls() - static_cast<long long>(falling_.size())));
        for (; n > 0 && falling_.size() < kMostFalling && (falling_.empty() || falling_.back().row > 0.3); --n) falling_.push_back({board_.path(), 0});
        board_.drop(n);
    }
    void skip(int balls) { board_.drop(std::min(balls, kMostBalls)); }
    void fall(double seconds) {
        // A ball takes the same time for every board, about two seconds.
        for (Ball& b : falling_) b.row += seconds * (board_.rows() + 1) / 2;
        for (const Ball& b : falling_)
            if (b.row >= board_.rows() + 1) board_.land(b.way);
        falling_.erase(std::remove_if(falling_.begin(), falling_.end(), [&](const Ball& b) { return b.row >= board_.rows() + 1; }), falling_.end());
    }
    const Board& board() const { return board_; }

    void draw(const Area& a) const {
        const int rows = board_.rows();
        const float pegs = 0.56F * a.height, gap = std::min(a.width * 0.94F / static_cast<float>(rows + 1), 3.0F * pegs / static_cast<float>(rows + 1)), drop = pegs / static_cast<float>(rows + 1), centre = a.x + 0.5F * a.width, floor = a.y + a.height - 34;
        const float r = std::clamp(0.12F * std::min(gap, drop), 1.2F, 5.0F);
        // Row and turns to the right so far, as a place on the board.
        const auto x = [&](double row, double turns) { return to_f(centre + gap * (turns - row / 2)); };
        const auto y = [&](double row) { return to_f(a.y + 14 + drop * (row + 0.4)); };
        for (int row = 0; row < rows; ++row)
            for (int k = 0; k <= row; ++k) DrawCircleV({x(row, k), y(row)}, r, kMuted);

        const double top = *std::max_element(chance_.begin(), chance_.end());
        const double balls = static_cast<double>(std::max(1LL, board_.balls()));
        double most = top;
        for (const long long n : board_.bins()) most = std::max(most, static_cast<double>(n) / balls);
        const float room = floor - (a.y + 14 + pegs) - 16;
        const auto height = [&](double share) { return to_f(share / most * room); };
        const double mean = board_.expected_mean(), deviation = board_.expected_deviation();
        for (int k = 0; k <= rows; ++k) {
            const std::size_t bin = static_cast<std::size_t>(k);
            const float left = x(rows, k) - gap / 2, h = height(static_cast<double>(board_.bins()[bin]) / balls), e = height(chance_[bin]);
            DrawRectangleRec({left + 1, floor - h, std::max(1.0F, gap - 2), h}, kBars);
            DrawRectangleRec({left + 1, floor - e - 1, std::max(1.0F, gap - 2), 2}, kInk);
            if (rows <= 20 || k % 5 == 0) {
                const char* label = TextFormat("%d", k);
                DrawText(label, static_cast<int>(x(rows, k)) - MeasureText(label, 10) / 2, static_cast<int>(floor) + 8, 10, kMuted);
            }
        }
        DrawLineEx({x(rows, 0) - gap / 2, floor}, {x(rows, rows) + gap / 2, floor}, 1, kLine);
        if (deviation > 0)
            for (int i = 0; i < 240; ++i) {
                const double from = -0.5 + (rows + 1.0) * i / 240, to = -0.5 + (rows + 1.0) * (i + 1) / 240;
                DrawLineEx({x(rows, from), floor - height(bell(from, mean, deviation))}, {x(rows, to), floor - height(bell(to, mean, deviation))}, 2, kCurve);
            }
        const float ball = std::clamp(0.24F * std::min(gap, drop), 2.0F, 9.0F);
        for (const Ball& b : falling_) {
            const int row = static_cast<int>(b.row);
            const double part = b.row - row;
            double turns = 0;
            for (int k = 0; k < std::min(row, rows); ++k) turns += b.way[static_cast<std::size_t>(k)];
            // It lands on a peg, hops a little and falls to the next row, half a gap to one side.
            const double side = row < rows ? b.way[static_cast<std::size_t>(row)] * part : 0;
            const Vector2 p{x(row < rows ? row + part : rows, turns + side), y(row + part * part * 1.35 - part * 0.35) - r - ball};
            DrawCircleV(p, ball, kCurve);
        }
    }

private:
    struct Ball {
        std::vector<char> way;
        double row;
    };
    Board board_;
    std::vector<double> chance_;
    std::vector<Ball> falling_;
};

/// How the averages of many people change as each takes in more numbers.
class Fan {
public:
    Fan(Source source, std::uint32_t seed) : all_(source, kPeople, kMostSize, seed) {
        for (std::size_t c = 0; c < all_.sizes().size(); ++c) {
            std::vector<double> sorted = all_.at(c);
            std::sort(sorted.begin(), sorted.end());
            const auto part = [&](double q) { return sorted[static_cast<std::size_t>(q * (kPeople - 1))]; };
            bands_.push_back({part(0.025), part(0.25), part(0.75), part(0.975)});
        }
    }
    const Averages& all() const { return all_; }
    int checkpoints() const { return static_cast<int>(all_.sizes().size()); }
    int size(int c) const { return all_.sizes()[static_cast<std::size_t>(c)]; }

    /// Left: averages against the number of numbers. Right: how the averages at the marked place are spread.
    void draw(const Area& a, int marked, bool zoom) const {
        const SourceKind& kind = kind_of(all_.source());
        const bool cauchy = all_.source() == Source::Cauchy;
        const int n = size(marked);
        double low = kind.low, high = kind.high;
        if (zoom && !cauchy) low = kind.mean - 4 * expected_deviation(all_.source(), n), high = kind.mean + 4 * expected_deviation(all_.source(), n);
        const float left = a.x + 64, right = a.x + 0.7F * a.width, side = right + 14, end = a.x + a.width - 16, top = a.y + 40, bottom = a.y + a.height - 44;
        const auto x = [&](double size) { return to_f(left + (right - left) * std::log(size) / std::log(kMostSize)); };
        const auto y = [&](double v) { return std::clamp(to_f(bottom - (bottom - top) * (v - low) / (high - low)), top, bottom); };
        const std::vector<int>& sizes = all_.sizes();

        const double step = std::pow(10, std::floor(std::log10((high - low) / 3))), tick = (high - low) / step > 12 ? 5 * step : (high - low) / step > 6 ? 2 * step : step;
        for (double v = std::ceil(low / tick) * tick; v <= high; v += tick) {
            DrawLineEx({left, y(v)}, {end, y(v)}, 1, Fade(kLine, 0.6F));
            const char* label = TextFormat("%g", std::abs(v) < tick / 1000 ? 0 : v);
            DrawText(label, static_cast<int>(left) - 8 - MeasureText(label, 10), static_cast<int>(y(v)) - 5, 10, kMuted);
        }
        for (const int size : {1, 10, 100, 1000}) {
            const char* label = TextFormat("%d", size);
            DrawText(label, static_cast<int>(x(size)) - MeasureText(label, 10) / 2, static_cast<int>(bottom) + 8, 10, kMuted);
        }
        DrawText("numbers in every average", static_cast<int>(left), static_cast<int>(bottom) + 24, 10, kMuted);
        DrawText(TextFormat("averages of %d", n), static_cast<int>(side), static_cast<int>(top) - 22, 16, kInk);

        const auto band = [&](std::size_t from, std::size_t to, Color c) {
            for (std::size_t k = 1; k < sizes.size(); ++k) {
                const Vector2 p{x(sizes[k - 1]), y(bands_[k - 1][from])}, q{x(sizes[k]), y(bands_[k][from])}, r{x(sizes[k]), y(bands_[k][to])}, s{x(sizes[k - 1]), y(bands_[k - 1][to])};
                DrawTriangle(p, q, r, c), DrawTriangle(p, r, s, c);
            }
        };
        band(0, 3, Fade(kBars, 0.35F)), band(1, 2, Fade(kBars, 0.55F));
        for (std::size_t person = 0; person < kFollowed; ++person)
            for (std::size_t k = 1; k < sizes.size(); ++k) {
                const double before = all_.at(k - 1)[person], now = all_.at(k)[person];
                if ((before < low && now < low) || (before > high && now > high)) continue;
                DrawLineEx({x(sizes[k - 1]), y(before)}, {x(sizes[k]), y(now)}, 1.5F, kTrails[person + 1]);
            }
        for (const int sign : {-1, 1})
            for (std::size_t k = 1; k < sizes.size(); ++k) {
                const double before = kind.mean + sign * expected_reach(all_.source(), sizes[k - 1]), now = kind.mean + sign * expected_reach(all_.source(), sizes[k]);
                if (std::max(before, now) <= high && std::min(before, now) >= low) DrawLineEx({x(sizes[k - 1]), y(before)}, {x(sizes[k]), y(now)}, 2, kInk);
            }
        DrawLineEx({x(n), top}, {x(n), bottom}, 2, kCurve);

        const Bars b = bars(all_.at(static_cast<std::size_t>(marked)), all_.source(), n, low, high, 60);
        double most = expected_density(all_.source(), n, kind.mean);
        for (const double d : b.density) most = std::max(most, d);
        const auto across = [&](double density) { return to_f(side + (end - side) * 0.96 * density / most); };
        for (std::size_t k = 0; k < b.density.size(); ++k) {
            const float from = y(b.first + b.width * static_cast<double>(k + 1)), to = y(b.first + b.width * static_cast<double>(k));
            if (to - from > 0.5F) DrawRectangleRec({side, from, across(b.density[k]) - side, std::max(1.0F, to - from - 1)}, kBars);
        }
        for (int i = 0; i < 240; ++i) {
            const double from = low + (high - low) * i / 240, to = low + (high - low) * (i + 1) / 240;
            DrawLineEx({across(expected_density(all_.source(), n, from)), y(from)}, {across(expected_density(all_.source(), n, to)), y(to)}, 2, kCurve);
        }
        DrawLineEx({side, top}, {side, bottom}, 1, kLine);
    }
    /// The checkpoint under the mouse.
    int nearest(const Area& a, float mouse) const {
        const double part = std::clamp((mouse - a.x - 64) / (0.7F * a.width - 64), 0.0F, 1.0F);
        return static_cast<int>(all_.checkpoint(static_cast<int>(std::lround(std::pow(kMostSize, part)))));
    }

private:
    Averages all_;
    std::vector<std::array<double, 4>> bands_;
};

}  // namespace

int run_viewer(const ViewerOptions& options) {
    SetTraceLogLevel(LOG_WARNING);
    SetConfigFlags(FLAG_WINDOW_RESIZABLE | FLAG_MSAA_4X_HINT);
    InitWindow(1160, 760, "Random Walks");
    if (!IsWindowReady()) {
        std::fprintf(stderr, "random-walks: no window could be opened (try --report, --home or --image)\n");
        return 1;
    }
    SetWindowMinSize(760, 600);
    SetTargetFPS(60);

    Show show = options.show;
    std::uint32_t seed = options.seed;
    Step step = options.step;
    Source source = options.source;
    int count = options.walkers, rows = options.rows, saved = 0;
    double right = options.right, speed = 1, note_until = 0, marked = 0;
    bool playing = true, panel = true, zoom = false, dragging = false, written = true;
    std::string note;
    Walkers walkers(step, count, seed);
    Balls balls(rows, right, seed);
    Fan fan(source, seed);
    Pace pace;
    marked = static_cast<double>(fan.all().checkpoint(options.size));
    if (options.head_start > 0 && show == Show::Walkers) walkers.step(options.head_start);
    if (options.head_start > 0 && show == Show::Board) balls.skip(options.head_start);
    if (show == Show::Averages) playing = false;

    const auto restart = [&] {
        if (show == Show::Walkers) walkers = Walkers(step, count, seed);
        if (show == Show::Board) balls = Balls(rows, right, seed);
        if (show == Show::Averages) fan = Fan(source, seed);
        pace = {};
    };
    const auto say = [&](std::string s) { note = std::move(s), note_until = GetTime() + 3; };

    for (int frame = 0; !WindowShouldClose() && (options.frames == 0 || frame < options.frames); ++frame) {
        const double now = GetTime(), passed = options.frames ? 1.0 / 60 : std::min(0.05, static_cast<double>(GetFrameTime()));
        const int left = panel ? kPanelWidth : 0;
        const Area area{static_cast<float>(left), 0, static_cast<float>(std::max(16, GetScreenWidth() - left)), static_cast<float>(std::max(16, GetScreenHeight()))};
        const auto pressed = [](int key) { return IsKeyPressed(key) || IsKeyPressedRepeat(key); };

        // ---- keys
        if (IsKeyPressed(KEY_TAB)) show = show == Show::Walkers ? Show::Board : show == Show::Board ? Show::Averages : Show::Walkers, playing = show != Show::Averages;
        for (int k = 0; k < 5; ++k)
            if (IsKeyPressed(KEY_ONE + k)) {
                if (show == Show::Walkers && k < static_cast<int>(kSteps.size())) step = kSteps[static_cast<std::size_t>(k)].step, playing = true, restart();
                if (show == Show::Averages) source = kSources[static_cast<std::size_t>(k)].source, restart();
            }
        if (IsKeyPressed(KEY_SPACE)) {
            playing = !playing;
            if (playing && show == Show::Averages && marked >= fan.checkpoints() - 1) marked = 0;
        }
        if (IsKeyPressed(KEY_R)) ++seed, restart(), playing = playing || show != Show::Averages;
        if (IsKeyPressed(KEY_H)) panel = !panel;
        if (IsKeyPressed(KEY_Z)) zoom = !zoom;
        if (pressed(KEY_UP)) speed = std::min(8.0, speed * 2);
        if (pressed(KEY_DOWN)) speed = std::max(0.125, speed / 2);
        const int more = (pressed(KEY_RIGHT) ? 1 : 0) - (pressed(KEY_LEFT) ? 1 : 0), wheel = static_cast<int>(std::lround(GetMouseWheelMove())), taller = (pressed(KEY_EQUAL) || pressed(KEY_KP_ADD) ? 1 : 0) - (pressed(KEY_MINUS) || pressed(KEY_KP_SUBTRACT) ? 1 : 0) + wheel;
        if (show == Show::Walkers && more) count = std::clamp(more > 0 ? count * 2 : count / 2, 1, 100000), restart();
        if (show == Show::Board && more) right = std::clamp(std::round((right + 0.05 * more) * 20) / 20, 0.0, 1.0), restart();
        if (show == Show::Board && taller) rows = std::clamp(rows + taller, 1, kMostRows), restart();
        if (show == Show::Averages && (more || wheel)) marked = std::clamp(std::round(marked) + more + wheel, 0.0, fan.checkpoints() - 1.0), playing = false;
        if (IsMouseButtonPressed(MOUSE_BUTTON_LEFT)) dragging = show == Show::Averages && GetMousePosition().x > area.x && GetMousePosition().x < area.x + 0.72F * area.width;
        if (!IsMouseButtonDown(MOUSE_BUTTON_LEFT)) dragging = false;
        if (dragging) marked = fan.nearest(area, GetMousePosition().x), playing = false;

        // ---- time
        if (playing && show == Show::Walkers) walkers.step(pace.due(passed * speed, walkers.crowd().steps(), 5));
        if (playing && show == Show::Board) balls.release(pace.due(passed * speed, static_cast<double>(balls.board().balls()), 3)), balls.fall(passed * std::max(1.0, speed));
        if (playing && show == Show::Averages) {
            marked = std::min(marked + passed * speed * 12, fan.checkpoints() - 1.0);
            if (marked >= fan.checkpoints() - 1) playing = false;
        }

        // ---- picture
        BeginDrawing();
        ClearBackground(kBackground);
        const int here = static_cast<int>(marked);
        if (show == Show::Walkers) walkers.draw(area);
        if (show == Show::Board) balls.draw(area);
        if (show == Show::Averages) fan.draw(area, here, zoom);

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
            std::vector<const char*> help;
            if (show == Show::Walkers) {
                const Crowd& crowd = walkers.crowd();
                const StepKind& kind = kSteps[static_cast<std::size_t>(crowd.kind())];
                line("Random walks", 26, kInk);
                line(kind.name, 20, kAccent);
                line(kind.note, 16, kMuted);
                fact("Walkers", TextFormat("%d", crowd.walkers()));
                fact("Steps", TextFormat("%d", crowd.steps()));
                y += 8;
                fact("Distance (rms)", TextFormat("%.1f", crowd.spread()));
                fact("expected", crowd.kind() == Step::Levy ? "no limit" : TextFormat("%.1f", std::sqrt(mean_square(crowd.kind(), crowd.steps()))));
                y += 8;
                fact("Inside the circle", TextFormat("%.0f %%", 100 * crowd.within(half_radius(crowd.kind(), crowd.steps()))));
                fact("after many steps", "50 %");
                if (const std::optional<double> home = walkers.home()) {
                    y += 8;
                    fact("Been back home", TextFormat("%.1f %%", 100 * crowd.been_back()));
                    fact("expected", TextFormat("%.1f %%", 100 * *home));
                }
                if (walkers.finished()) y += 6, line("The walk ends here. R starts another one.", 16, kMuted);
                help = {"1-4  kind of step", "Left, Right  walkers", "Up, Down  speed", "Space  pause    R  again"};
            } else if (show == Show::Board) {
                const Board& board = balls.board();
                line("Galton board", 26, kInk);
                line("Every peg sends a ball left or right. The bin counts the turns to the right.", 16, kMuted);
                fact("Rows", TextFormat("%d", board.rows()));
                fact("Chance to go right", TextFormat("%.2f", board.right()));
                fact("Balls", TextFormat("%lld", board.balls()));
                y += 8;
                fact("Average bin", TextFormat("%.2f", board.mean()));
                fact("expected", TextFormat("%.2f", board.expected_mean()));
                y += 8;
                fact("Deviation", TextFormat("%.2f", board.deviation()));
                fact("expected", TextFormat("%.2f", board.expected_deviation()));
                y += 6;
                DrawRectangle(20, y + 7, 18, 2, kInk), DrawText("exact chance of a bin", 48, y, 16, kMuted), y += 25;
                DrawRectangle(20, y + 7, 18, 2, kCurve), DrawText("bell curve", 48, y, 16, kMuted), y += 25;
                help = {"Left, Right  chance", "+, -, wheel  rows", "Up, Down  speed", "Space  pause    R  again"};
            } else {
                const SourceKind& kind = kind_of(source);
                const int n = fan.size(here);
                const double reach = expected_reach(source, n);
                line("Averages", 26, kInk);
                line(kind.name, 20, kAccent);
                line(kind.note, 16, kMuted);
                fact("People", TextFormat("%d", kPeople));
                fact("Numbers each", TextFormat("%d", n));
                y += 8;
                fact("95 % expected in", TextFormat("%g \u00b1 %.3g", kind.mean, reach));
                fact("there now", TextFormat("%.1f %%", 100 * share_within(fan.all().at(static_cast<std::size_t>(here)), kind.mean, reach)));
                y += 6;
                line(source == Source::Cauchy ? "These numbers have no average. Taking more of them does not help." : "Four times as many numbers halve the error.", 16, kMuted);
                DrawRectangle(20, y + 2, 18, 12, Fade(kBars, 0.8F)), DrawText("50 % and 95 % of people", 48, y, 16, kMuted), y += 25;
                DrawRectangle(20, y + 7, 18, 2, kInk), DrawText("95 % expected", 48, y, 16, kMuted), y += 25;
                DrawRectangle(20, y + 7, 18, 2, kCurve), DrawText(source == Source::Cauchy ? "curve of one number" : "bell curve", 48, y, 16, kMuted), y += 25;
                help = {"1-5  kind of number", "Drag, Left, Right  numbers", "Z  zoom in", "Space  play     R  again"};
            }
            help.insert(help.begin(), "Tab  walkers, board, averages"), help.push_back("H  hide this    S  save picture");
            const int at = std::max(y + 6, height - 24 * static_cast<int>(help.size()) - 12);
            for (std::size_t i = 0; i < help.size(); ++i) DrawText(help[i], 20, at + 24 * static_cast<int>(i), 16, kMuted);
            DrawLine(kPanelWidth, 0, kPanelWidth, height, kLine);
        }
        if (now < note_until) {
            const int w = MeasureText(note.c_str(), 20), x = static_cast<int>(area.x + area.width / 2) - w / 2;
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
            const std::string file = "random-walks-" + std::to_string(++saved) + ".png";
            say(save(file) ? "saved " + file : "cannot write " + file);
        }
        if (options.frames && frame + 1 == options.frames && !options.screenshot.empty()) written = save(options.screenshot);
    }
    CloseWindow();
    if (!written) std::fprintf(stderr, "random-walks: cannot write %s\n", options.screenshot.c_str());
    return written ? 0 : 1;
}
