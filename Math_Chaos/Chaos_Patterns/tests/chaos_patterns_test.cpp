// Known values of the maps behind the programs in this folder. Run with `ctest --test-dir build`.

#include <cmath>
#include <cstdio>
#include <random>

#include "../barnsley-fern/fern.h"
#include "../burning-ship-fractal/burning_ship.h"
#include "../mandelbrot-set/mandelbrot.h"
#include "../sierpinski-gasket/sierpinski.h"
#include "../tinkerbell-map/tinkerbell.h"

static int failures = 0;

#define CHECK(condition, ...) do {                          \
    const bool ok_ = (condition);                           \
    std::printf("%s  ", ok_ ? "ok  " : "FAIL");             \
    std::printf(__VA_ARGS__);                               \
    std::printf("\n");                                      \
    failures += !ok_;                                       \
} while (0)

static bool near(double a, double b, double tolerance) { return std::fabs(a - b) <= tolerance; }

int main() {
    // ---- Barnsley fern ----
    const fern::Point p{1.5, 2.0};
    const fern::Point s = fern::f1(p);
    CHECK(s.x == 0.0 && near(s.y, 0.32, 1e-15), "fern f1(1.5, 2) = (0, 0.16 * 2)");

    fern::Point tip;  // iterating f2 converges to its fixed point, the tip of the fern
    for (int i = 0; i < 1000; ++i) tip = fern::f2(tip);
    const fern::Point again = fern::f2(tip);
    CHECK(near(tip.x, 2.6556, 5e-4) && near(tip.y, 9.9585, 5e-4) && near(again.x, tip.x, 1e-12) &&
              near(again.y, tip.y, 1e-12),
          "fixed point of fern f2 is (%.4f, %.4f), expected (2.6556, 9.9585)", tip.x, tip.y);

    int counts[4] = {0, 0, 0, 0};
    for (int r = 0; r < 100; ++r) {
        const fern::Point q{1.0, 1.0};
        const fern::Point next = fern::step(q, r);
        const fern::Point maps[4] = {fern::f1(q), fern::f2(q), fern::f3(q), fern::f4(q)};
        for (int k = 0; k < 4; ++k) counts[k] += next.x == maps[k].x && next.y == maps[k].y;
    }
    CHECK(counts[0] == 1 && counts[1] == 85 && counts[2] == 7 && counts[3] == 7,
          "fern map probabilities are 1/85/7/7 %% (got %d/%d/%d/%d)", counts[0], counts[1], counts[2], counts[3]);

    std::mt19937_64 generator(7);
    std::uniform_int_distribution<int> percent(0, 99);
    fern::Point point;
    bool inside = true;
    for (int i = 0; i < 1000000; ++i) {
        point = fern::step(point, percent(generator));
        inside = inside && point.x >= fern::MIN_X && point.x <= fern::MAX_X && point.y >= fern::MIN_Y &&
                 point.y <= fern::MAX_Y;
    }
    CHECK(inside, "1e6 fern points stay inside [%.4f, %.4f] x [%.4f, %.4f]", fern::MIN_X, fern::MAX_X, fern::MIN_Y,
          fern::MAX_Y);

    // ---- Sierpinski gasket ----
    const auto corners = sierpinski::corners(10000);
    CHECK(corners[0].x == 0 && corners[0].y == 650 && corners[1].x == 9999 && corners[1].y == 650 &&
              corners[2].x == 5000 && corners[2].y == 9310,
          "Sierpinski corners for side 10000 are (0, 650), (9999, 650), (5000, 9310)");
    sierpinski::Point q = corners[0];
    std::uniform_int_distribution<int> pick(0, 2);
    bool in_triangle = true;
    for (int i = 0; i < 1000000; ++i) {
        q = sierpinski::step(q, corners[static_cast<std::size_t>(pick(generator))]);
        in_triangle = in_triangle && sierpinski::inside(q, corners, 1.0);
    }
    CHECK(in_triangle, "1e6 chaos-game points stay inside the triangle (within one pixel of rounding)");
    CHECK(!sierpinski::inside({5000, 9400}, corners) && sierpinski::inside({5000, 5000}, corners),
          "the triangle test rejects a point above the apex and accepts the centre");

    // ---- Mandelbrot set ----
    CHECK(mandelbrot::iterations(0.0f, 0.0f, 1000) == 1000, "Mandelbrot: c = 0 never escapes");
    CHECK(mandelbrot::iterations(-1.0f, 0.0f, 1000) == 1000, "Mandelbrot: c = -1 (period 2) never escapes");
    CHECK(mandelbrot::iterations(-2.0f, 0.0f, 1000) == 1000, "Mandelbrot: c = -2 (tip of the set) never escapes");
    CHECK(mandelbrot::iterations(1.0f, 0.0f, 1000) == 3, "Mandelbrot: c = 1 escapes after 3 steps (0, 1, 2, 5)");
    CHECK(mandelbrot::iterations(0.0f, 1.0f, 1000) == 1000, "Mandelbrot: c = i (pre-periodic) never escapes");

    // ---- Burning Ship ----
    CHECK(burning_ship::iterate(0.0, 0.0, 1000).iterations == 1000, "Burning Ship: c = 0 never escapes");
    CHECK(burning_ship::iterate(1.0, 0.0, 1000).iterations <= 3, "Burning Ship: c = 1 escapes within 3 steps");
    CHECK(burning_ship::smooth_escape_time(0.0, 0.0, 500) == 500,
          "Burning Ship: the colour value of an interior point is the iteration limit (drawn black)");
    // Not symmetric about the real axis, unlike the Mandelbrot set: c and its conjugate differ
    const int above = burning_ship::iterate(-1.75, -0.03, 1000).iterations;
    const int below = burning_ship::iterate(-1.75, 0.03, 1000).iterations;
    CHECK(above != below, "Burning Ship: c = -1.75 - 0.03i and its conjugate escape differently (%d vs %d steps)",
          above, below);
    // The fold: one step from z = x + iy gives (|x| + i|y|)^2 + c
    const burning_ship::Escape one = burning_ship::iterate(-0.5, 0.25, 1);
    CHECK(near(one.x, -0.5, 1e-15) && near(one.y, 0.25, 1e-15), "Burning Ship: the first step gives z = c");

    // ---- Tinkerbell map ----
    const tinkerbell::Point first = tinkerbell::step({-0.72f, -0.64f});
    CHECK(near(first.x, -0.154368, 1e-6) && near(first.y, -0.8384, 1e-6),
          "Tinkerbell: first iterate of (-0.72, -0.64) is (%.6f, %.6f), expected (-0.154368, -0.838400)", first.x,
          first.y);
    const std::vector<tinkerbell::Point> orbit = tinkerbell::orbit({-0.72f, -0.64f}, 100000);
    bool bounded = true;
    for (const tinkerbell::Point& t : orbit) bounded = bounded && std::fabs(t.x) < 2 && std::fabs(t.y) < 2;
    CHECK(orbit.size() == 100000 && bounded, "Tinkerbell: the orbit stays bounded for 1e5 steps");
    const tinkerbell::Box box = tinkerbell::bounds(orbit);
    // (the orbit is chaotic, so float and double give slightly different extremes)
    CHECK(near(box.min_x, -1.233, 0.02) && near(box.max_x, 0.461, 0.02) && near(box.min_y, -1.547, 0.02) &&
              near(box.max_y, 0.544, 0.02),
          "Tinkerbell: the attractor spans [%.4f, %.4f] x [%.4f, %.4f]", box.min_x, box.max_x, box.min_y, box.max_y);
    // The view must contain every point (most of the attractor lies outside [-1, 1]^2, the default GL view)
    int outside_default = 0, outside_view = 0;
    for (const double aspect : {800.0 / 600.0, 0.5, 2.0}) {
        const tinkerbell::View view = tinkerbell::fit(box, aspect);
        const double view_aspect = (view.right - view.left) / (view.top - view.bottom);
        CHECK(near(view_aspect, aspect, 1e-9), "Tinkerbell: the view has the window's aspect ratio %.3f", aspect);
        for (const tinkerbell::Point& t : orbit) {
            outside_view += t.x < view.left || t.x > view.right || t.y < view.bottom || t.y > view.top;
        }
    }
    for (const tinkerbell::Point& t : orbit) outside_default += std::fabs(t.x) > 1 || std::fabs(t.y) > 1;
    CHECK(outside_view == 0, "Tinkerbell: all points are inside the fitted view (%d of 100000 are outside [-1, 1]^2)",
          outside_default);

    std::printf("%d failure(s)\n", failures);
    return failures == 0 ? 0 : 1;
}
