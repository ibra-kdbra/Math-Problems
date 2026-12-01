// The adaptive time step and the sweep of t over [-3, 3].

#include "check.hpp"
#include "time_sweep.hpp"

#include <algorithm>
#include <cmath>
#include <random>
#include <string>
#include <vector>

using chaos::Observation;
using chaos::StepRule;
using chaos::TimeSweep;
using testing::check;

namespace {

bool near(double a, double b)
{
    return std::fabs(a - b) <= 1e-12 * std::max(std::fabs(a), std::fabs(b));
}

void stepRule()
{
    const StepRule rule;
    const double lo = rule.minimum, hi = rule.base;
    // proportional: a step of 1e-6 that moved an iterate 4 px becomes 1e-6 * 1 / 4
    check(near(TimeSweep::nextStep(1e-6, 4.0, lo, hi, rule), 2.5e-7), "h' = h * target / pixels");
    // never below the minimum, never above the base
    check(TimeSweep::nextStep(1e-6, 1e6, lo, hi, rule) == lo, "fast motion is clamped to the minimum step");
    check(TimeSweep::nextStep(hi, 1e-9, lo, hi, rule) == hi, "slow motion is clamped to the base step");
    // growth is limited
    check(near(TimeSweep::nextStep(1e-6, 0.01, lo, hi, rule), 1e-6 * rule.growth), "the step grows by at most the factor");
    check(near(TimeSweep::nextStep(2e-6, 0.0, lo, hi, rule), 2e-6 * rule.growth), "no motion: grow by the factor");

    // the result is never larger for faster motion
    bool monotone = true;
    double previous = TimeSweep::nextStep(3e-6, 1e-3, lo, hi, rule);
    for (double px = 2e-3; px < 1e4; px *= 1.3) {
        const double h = TimeSweep::nextStep(3e-6, px, lo, hi, rule);
        monotone = monotone && h <= previous;
        previous = h;
    }
    check(monotone, "the next step decreases as the motion grows");
}

void boundsUnderRandomMotion()
{
    std::mt19937 rng(31u);
    std::uniform_real_distribution<double> logPixels(-4.0, 4.0);
    std::uniform_int_distribution<int> kind(0, 9);
    for (double speed : {0.1, 1.0, 10.0}) {
        TimeSweep sweep;
        sweep.restart(0.0);
        const double lo = sweep.rule().minimum * speed, hi = sweep.rule().base * speed;
        bool inside = true;
        for (int n = 0; n < 20000; ++n) {
            const int k = kind(rng);
            const Observation seen = k == 0 ? Observation::notMeasured() : Observation::moved(std::pow(10.0, logPixels(rng)));
            const double before = sweep.t();
            sweep.advance(seen, n % 2 == 0 ? 1 : -1, speed);
            const double moved = std::fabs(sweep.t() - before);
            inside = inside && sweep.step() >= lo && sweep.step() <= hi && std::fabs(moved - sweep.step()) < 1e-15;
        }
        check(inside, "speed " + std::to_string(speed) + ": every step stays within [minimum, base] x speed");
    }
}

// Playing backwards passes through the mirror image of the forward values of t, step for step.
void reverseMirrorsForward()
{
    std::mt19937 rng(8u);
    std::uniform_real_distribution<double> logPixels(-3.0, 3.0);
    std::vector<Observation> script;
    for (int n = 0; n < 5000; ++n)
        script.push_back(n % 97 == 0 ? Observation::notMeasured() : Observation::moved(std::pow(10.0, logPixels(rng))));

    for (double speed : {0.1, 1.0, 10.0}) {
        TimeSweep forward, backward;
        forward.restart(0.0);
        backward.restart(0.0);
        bool mirrored = true;
        for (const Observation& seen : script) {
            forward.advance(seen, +1, speed);
            backward.advance(seen, -1, speed);
            mirrored = mirrored && forward.t() == -backward.t() && forward.step() == backward.step();
        }
        check(mirrored, "speed " + std::to_string(speed) + ": backward play mirrors forward play exactly");
    }

    // Slowing down works backwards as well: fast motion gives minimum steps in both directions.
    TimeSweep sweep;
    sweep.restart(1.0);
    for (int n = 0; n < 200; ++n)
        sweep.advance(Observation::moved(500.0), -1, 1.0);
    check(sweep.step() == sweep.rule().minimum, "backward play slows down to the minimum step");
    const double before = sweep.t();
    sweep.advance(Observation::moved(500.0), -1, 1.0);
    check(std::fabs(before - sweep.t() - sweep.rule().minimum) < 1e-15, "and then moves t back by the minimum step");
}

void skipsAndWraps()
{
    TimeSweep sweep;
    sweep.restart(0.5);
    sweep.advance(Observation::nothingVisible(), +1, 1.0);
    check(near(sweep.t(), 0.51), "nothing visible: skip forward by 0.01");
    sweep.advance(Observation::nothingVisible(), -1, 1.0);
    sweep.advance(Observation::nothingVisible(), -1, 1.0);
    check(near(sweep.t(), 0.49), "nothing visible while reversed: skip backward");
    sweep.advance(Observation::nothingVisible(), +1, 10.0);
    check(near(sweep.t(), 0.59), "the skip scales with the speed");

    sweep.restart(TimeSweep::kEnd - 0.005);
    check(!sweep.advance(Observation::notMeasured(), +1, 1.0), "no wrap before the end");
    bool wrapped = false;
    int steps = 0;
    while (!wrapped && steps < 10000) {
        wrapped = sweep.advance(Observation::nothingVisible(), +1, 1.0);
        ++steps;
    }
    check(wrapped && sweep.t() == TimeSweep::kStart, "passing t = 3 ends the sweep and restarts at -3");
    check(!sweep.advance(Observation::nothingVisible(), -1, 1.0) && sweep.t() == TimeSweep::kEnd,
          "going back past -3 continues from 3 without ending a sweep");

    sweep.restart(-7.0);
    check(sweep.t() == TimeSweep::kStart && sweep.step() == sweep.rule().base, "restart clamps t and resets the step");

    // At the base step a full sweep of 6 takes 6 / 1e-5 = 600,000 sub-steps (20 s at 500 per frame and 60 fps).
    sweep.restart();
    long count = 0;
    while (!sweep.advance(Observation::moved(0.0), +1, 1.0))
        ++count;
    check(std::labs(count - 600000) <= 1, "a sweep at the base step takes 600,000 sub-steps (" + std::to_string(count) + ")");
}

}  // namespace

int main()
{
    stepRule();
    boundsUnderRandomMotion();
    reverseMirrorsForward();
    skipsAndWraps();
    return testing::report("sweep_test");
}
