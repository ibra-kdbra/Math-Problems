// One frame of the simulation, the window mapping and the overlay text.

#include "check.hpp"
#include "overlay_text.hpp"
#include "quadratic_map.hpp"
#include "simulation.hpp"

#include <algorithm>
#include <cmath>
#include <optional>
#include <string>
#include <vector>

using namespace chaos;
using testing::check;

namespace {

bool near(double a, double b, double tolerance = 1e-9)
{
    return std::fabs(a - b) <= tolerance * std::max({1.0, std::fabs(a), std::fabs(b)});
}

QuadraticMap code(const char* text)
{
    return *decode(text);
}

void screenMapping()
{
    const Screen s = Screen::initial(1280, 720);
    check(near(s.scale, 144.0), "the initial picture shows about -2.5 to 2.5 vertically");
    float x, y;
    s.toScreen({0.0, 0.0}, x, y);
    check(x == 640.f && y == 360.f, "the origin is in the middle");
    s.toScreen({1.0, 1.0}, x, y);
    check(near(x, 640 + 144) && near(y, 360 - 144), "x grows to the right, y upwards");
    for (const Point p : {Point{0.3, -1.2}, Point{-2.0, 2.4}, Point{1e-3, 1e-3}}) {
        s.toScreen(p, x, y);
        const Point back = s.toWorld(x, y);
        check(near(back.x, p.x, 1e-5) && near(back.y, p.y, 1e-5), "toWorld inverts toScreen");
    }

    Screen z = s;
    const Point under = z.toWorld(900, 200);
    z.zoomAt(900, 200, 1.5);
    check(near(z.scale, s.scale * 1.5), "zooming scales");
    const Point still = z.toWorld(900, 200);
    check(near(still.x, under.x) && near(still.y, under.y), "zooming keeps the point under the pointer");
    z.zoomAt(900, 200, 1.0 / 1.5);
    check(near(z.centre.x, s.centre.x) && near(z.centre.y, s.centre.y) && near(z.scale, s.scale), "zooming in and out returns");

    Screen d = s;
    const Point grabbed = d.toWorld(300, 300);
    d.drag(40, -25);
    const Point moved = d.toWorld(340, 275);
    check(near(moved.x, grabbed.x) && near(moved.y, grabbed.y), "dragging moves the picture with the pointer");
}

// The visible iterates of the first value of t of a frame, straight from QuadraticMap::apply.
std::vector<Dot> firstOrbit(const QuadraticMap& map, double t, const Screen& screen, bool hideTransient)
{
    std::vector<Dot> dots;
    Point p{t, t};
    for (int i = 0; i < kIterations; ++i) {
        p = map.apply(p, t);
        if (!(std::fabs(p.x) < kEscape && std::fabs(p.y) < kEscape))
            break;
        if (i < (hideTransient ? kTransient : 0))
            continue;
        float x, y;
        screen.toScreen(p, x, y);
        if (x < 0 || y < 0 || x >= screen.width || y >= screen.height)
            continue;
        dots.push_back({x, y, static_cast<std::uint16_t>(i)});
    }
    return dots;
}

void firstSubstepMatchesTheFormula()
{
    for (const char* text : {"SJZOAH", "MMPMMV", "ZZZZZZ", "MMMMMM", "ABCDEF"}) {
        for (const bool hide : {false, true}) {
            const QuadraticMap map = code(text);
            Simulation sim;
            sim.setMap(map, -0.354);
            FrameInput in;
            in.screen = Screen::initial(640, 480);
            in.hideTransient = hide;
            FrameOutput out;
            sim.step(in, out, nullptr);
            const auto expected = firstOrbit(map, -0.354, in.screen, hide);
            // the simulation folds t into the coefficients once (a different order of the same
            // arithmetic), so chaotic orbits drift apart from the plain formula after some steps:
            // compare the first iterates only
            bool same = out.dots.size() >= expected.size() || expected.size() > 12;
            for (std::size_t i = 0; same && i < expected.size() && i < out.dots.size() && expected[i].iterate < 12; ++i)
                same = std::fabs(out.dots[i].x - expected[i].x) < 0.01f && std::fabs(out.dots[i].y - expected[i].y) < 0.01f &&
                       out.dots[i].iterate == expected[i].iterate;
            check(same, std::string("the first orbit of ") + text + " matches the plain formula");
        }
    }
}

void dotsAreSane()
{
    for (const char* text : {"SJZOAH", "ZZZZZZ", "MMPMMV", "NNNNNN", "AAAAAA", "_B_B_B"}) {
        Simulation sim;
        sim.setMap(code(text), -1.0);
        FrameInput in;
        in.screen = Screen::initial(800, 600);
        FrameOutput out;
        bool ok = true;
        for (int frame = 0; frame < 5; ++frame) {
            sim.step(in, out, nullptr);
            for (const Dot& d : out.dots)
                ok = ok && std::isfinite(d.x) && std::isfinite(d.y) && d.x >= 0 && d.y >= 0 && d.x < 800 && d.y < 600 && d.iterate < kIterations;
            ok = ok && out.dots.size() <= static_cast<std::size_t>(kIterations) * kSubStepsPerFrame;
            for (const Point& p : out.sample)
                ok = ok && std::isfinite(p.x) && std::isfinite(p.y) && std::fabs(p.x) < kEscape && std::fabs(p.y) < kEscape;
        }
        check(ok, std::string("every dot of ") + text + " is on screen with a valid iterate index");
    }
}

void transientAndSampling()
{
    Simulation sim;
    sim.setMap(code("MMPMMV"), -0.5);  // x' = y, y' = x: the orbit stays at (t, t), every iterate visible
    FrameInput in;
    in.screen = Screen::initial(640, 480);
    FrameOutput out;
    sim.step(in, out, nullptr);
    check(out.dots.size() == static_cast<std::size_t>(kIterations) * kSubStepsPerFrame, "a bounded orbit shows all 800 iterates for each of the 500 values of t");
    check(out.sample.size() == static_cast<std::size_t>(kIterations) * (kSubStepsPerFrame / kSampleEvery), "one sample every 25 sub-steps");

    sim.setMap(code("MMPMMV"), -0.5);
    in.hideTransient = true;
    sim.step(in, out, nullptr);
    bool noneEarly = true;
    for (const Dot& d : out.dots)
        noneEarly = noneEarly && d.iterate >= kTransient;
    check(noneEarly && out.dots.size() == static_cast<std::size_t>(kIterations - kTransient) * kSubStepsPerFrame, "the first 100 iterates are hidden");
}

void timeAdvancesWithinTheStepLimits()
{
    Simulation sim;
    sim.setMap(code("MMPMMV"), -0.5);
    FrameInput in;
    in.screen = Screen::initial(640, 480);
    FrameOutput out;
    sim.step(in, out, nullptr);
    const double advance = sim.sweep().t() + 0.5;
    check(advance > kSubStepsPerFrame * sim.sweep().rule().minimum && advance <= kSubStepsPerFrame * sim.sweep().rule().base * 1.0000001,
          "one frame moves t by between 500 minimum steps and 500 base steps: " + std::to_string(advance));
    // faster playback moves further, backwards goes back
    Simulation fast;
    fast.setMap(code("MMPMMV"), -0.5);
    in.speed = 10.0;
    fast.step(in, out, nullptr);
    check(fast.sweep().t() > sim.sweep().t() + 0.01, "10x speed moves t further");
    Simulation back;
    back.setMap(code("MMPMMV"), 0.5);
    in.speed = 1.0;
    in.direction = -1;
    back.step(in, out, nullptr);
    check(back.sweep().t() < 0.5 && back.sweep().t() > 0.5 - 0.0051, "playing backwards decreases t");
}

void sweepEndCallback()
{
    const QuadraticMap first = code("MMPMMV");
    const QuadraticMap next = code("SJZOAH");
    FrameInput in;
    in.screen = Screen::initial(640, 480);
    FrameOutput out;
    {
        Simulation sim;  // t = 2.999: nothing of ZZZZZZ stays on screen, the sweep skips ahead and ends
        sim.setMap(code("ZZZZZZ"), 2.995);
        int called = 0;
        sim.step(in, out, [&]() -> std::optional<QuadraticMap> {
            ++called;
            return next;
        });
        check(out.sweeps >= 1 && called == out.sweeps, "the end of the sweep is reported once per sweep");
        check(sim.map() == next, "the callback's map is shown");
        check(out.sweeps == 1 && sim.sweep().t() <= TimeSweep::kEnd, "once, and the sweep goes on from the beginning");
    }
    {
        Simulation sim;
        sim.setMap(code("ZZZZZZ"), 2.995);
        sim.step(in, out, [&]() -> std::optional<QuadraticMap> { return std::nullopt; });
        check(out.sweeps >= 1 && sim.map() == code("ZZZZZZ"), "no map from the callback: repeat the same equation");
        Simulation plain;
        plain.setMap(first, 2.9999);
        plain.step(in, out, nullptr);
        check(out.sweeps >= 1 && plain.map() == first, "no callback at all works too");
    }
}

void forgettingPositionsKeepsTheFrameValid()
{
    Simulation a;
    Simulation b;
    a.setMap(code("SJZOAH"), -0.354);
    b.setMap(code("SJZOAH"), -0.354);
    FrameInput in;
    in.screen = Screen::initial(640, 480);
    FrameOutput oa, ob;
    a.step(in, oa, nullptr);
    b.step(in, ob, nullptr);
    check(oa.dots.size() == ob.dots.size() && oa.sample.size() == ob.sample.size() && a.sweep().t() == b.sweep().t(), "the simulation is deterministic");
    a.forgetPositions();
    a.step(in, oa, nullptr);
    b.step(in, ob, nullptr);
    check(oa.dots.size() > 0 && ob.dots.size() > 0, "frames go on after forgetting the positions");
}

void overlayText()
{
    StatusInfo s;
    s.code = "SJZOAH";
    s.t = -0.354;
    s.xEquation = formatComponent(code("SJZOAH"), 0);
    s.yEquation = formatComponent(code("SJZOAH"), 1);
    s.fps = 59.6;
    s.simulateMs = 3.14;
    s.drawMs = 1.05;
    s.dots = 123456;
    auto lines = statusLines(s);
    check(lines.size() == 5 && lines.back() == "H: help", "status lines and the hint");
    check(lines[0] == "SJZOAH    t = -0.354000    automatic", "first line: " + lines[0]);
    check(lines[3] == "60 fps   simulate 3.1 ms   draw 1.0 ms   123456 dots" || lines[3] == "60 fps   simulate 3.1 ms   draw 1.1 ms   123456 dots", "timings: " + lines[3]);
    s.automatic = false;
    s.paused = true;
    s.reverse = true;
    s.speed = 1;
    s.enteringCode = true;
    s.entry = "SJ";
    s.message = "Saved SJZOAH to saved.txt";
    s.showHelp = true;
    lines = statusLines(s);
    check(lines[0] == "SJZOAH    t = -0.354000    repeat    paused    reverse    x10", "mode flags: " + lines[0]);
    check(lines[4] == "Load code: SJ....   (Enter loads, Esc cancels)" && lines[5] == "Saved SJZOAH to saved.txt" && lines.size() == 6, "code entry and message, no hint while the help is open");
    check(helpLines().size() >= 8, "help lines");
}

}  // namespace

int main()
{
    screenMapping();
    firstSubstepMatchesTheFormula();
    dotsAreSane();
    transientAndSampling();
    timeAdvancesWithinTheStepLimits();
    sweepEndCallback();
    forgettingPositionsKeepsTheFrameValid();
    overlayText();
    return testing::report("simulation_test");
}
