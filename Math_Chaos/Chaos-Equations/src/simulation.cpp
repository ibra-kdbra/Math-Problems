#include "simulation.hpp"

#include <algorithm>
#include <cmath>

namespace chaos {

Screen Screen::initial(double width, double height)
{
    Screen s;
    s.width = width;
    s.height = height;
    s.centre = {0.0, 0.0};
    s.scale = std::min(width, height) / 5.0;
    return s;
}

void Screen::zoomAt(double x, double y, double factor)
{
    const Point under = toWorld(x, y);
    scale *= factor;
    centre = {under.x - (x - width / 2.0) / scale, under.y + (y - height / 2.0) / scale};
}

void Screen::drag(double dx, double dy)
{
    centre = {centre.x - dx / scale, centre.y + dy / scale};
}

Simulation::Simulation() : previous_(kIterations) {}

void Simulation::setMap(const QuadraticMap& map, double t)
{
    map_ = map;
    sweep_.restart(t);
    forgetPositions();
}

void Simulation::forgetPositions()
{
    for (Remembered& r : previous_)
        r.valid = false;
}

void Simulation::step(const FrameInput& input, FrameOutput& out, const SweepEnd& onSweepEnd)
{
    out.dots.clear();
    out.sample.clear();
    out.sweeps = 0;
    const Screen& screen = input.screen;
    const auto width = static_cast<float>(screen.width);
    const auto height = static_cast<float>(screen.height);
    const int first = input.hideTransient ? kTransient : 0;

    for (int step = 0; step < kSubStepsPerFrame; ++step) {
        const double t = sweep_.t();
        const PlaneMap f = map_.at(t);
        const bool sampling = step % kSampleEvery == 0;
        Point p{t, t};
        bool anyVisible = false;
        bool measured = false;
        float fastest = 0.f;
        for (int i = 0; i < kIterations; ++i) {
            p = f(p);
            // gone (or NaN: both comparisons are false for NaN, so it ends the orbit as well)
            if (!(std::fabs(p.x) < kEscape && std::fabs(p.y) < kEscape)) {
                for (int k = i; k < kIterations; ++k)
                    previous_[static_cast<std::size_t>(k)].valid = false;
                break;
            }
            if (sampling)
                out.sample.push_back(p);
            if (i < first)
                continue;
            float qx;
            float qy;
            screen.toScreen(p, qx, qy);
            Remembered& before = previous_[static_cast<std::size_t>(i)];
            if (qx < 0.f || qy < 0.f || qx >= width || qy >= height) {
                before.valid = false;
                continue;
            }
            anyVisible = true;
            out.dots.push_back({qx, qy, static_cast<std::uint16_t>(i)});
            if (before.valid) {
                const float dx = qx - before.x;
                const float dy = qy - before.y;
                fastest = std::max(fastest, dx * dx + dy * dy);
                measured = true;
            }
            before = {qx, qy, true};
        }

        const Observation seen = !anyVisible ? Observation::nothingVisible()
                                 : measured  ? Observation::moved(std::sqrt(static_cast<double>(fastest)))
                                             : Observation::notMeasured();
        const bool sweepDone = sweep_.advance(seen, input.direction, input.speed);
        if (seen.kind == Observation::Kind::NothingVisible)
            forgetPositions();  // the skip is too large to compare positions across it
        if (sweepDone) {
            ++out.sweeps;
            const std::optional<QuadraticMap> next = onSweepEnd ? onSweepEnd() : std::nullopt;
            if (next)
                setMap(*next);
            else
                forgetPositions();
        }
    }
}

}  // namespace chaos
