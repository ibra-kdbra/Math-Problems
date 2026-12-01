#include "time_sweep.hpp"

#include <algorithm>

namespace chaos {

TimeSweep::TimeSweep(StepRule rule) : rule_(rule), step_(rule.base) {}

void TimeSweep::restart(double t)
{
    t_ = std::clamp(t, kStart, kEnd);
    step_ = rule_.base;
}

double TimeSweep::nextStep(double last, double pixels, double low, double high, const StepRule& rule)
{
    double proposal = pixels > 0.0 ? last * rule.targetPixels / pixels : high;
    proposal = std::min(proposal, last * rule.growth);
    return std::clamp(proposal, low, high);
}

bool TimeSweep::advance(const Observation& seen, int direction, double speed)
{
    const double low = rule_.minimum * speed;
    const double high = rule_.base * speed;
    double delta = 0.0;
    switch (seen.kind) {
    case Observation::Kind::NothingVisible:
        step_ = std::clamp(step_, low, high);
        delta = rule_.skip * speed;
        break;
    case Observation::Kind::NotMeasured:
        step_ = std::clamp(step_, low, high);
        delta = step_;
        break;
    case Observation::Kind::Moved:
        step_ = nextStep(step_, seen.pixels, low, high, rule_);
        delta = step_;
        break;
    }

    t_ += direction < 0 ? -delta : delta;
    if (t_ > kEnd) {
        t_ = kStart;
        step_ = high;
        return true;
    }
    if (t_ < kStart)
        t_ = kEnd;
    return false;
}

}  // namespace chaos
