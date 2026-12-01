// The time parameter t and its adaptive step.
//
// The viewer advances t in many small sub-steps per frame. After each sub-step it measures how far
// (in pixels) the fastest iterate that stayed on screen moved since the previous value of t. If the
// last step h moved it m pixels, the iterate moves at about m/h pixels per unit of t, so the step
// that would move it `targetPixels` is
//
//     h' = h * targetPixels / m.
//
// h' is limited to [minimum, base] (both scaled by the playback speed) and may grow by at most the
// factor `growth` per sub-step, so playback slows down at once where the picture changes quickly and
// speeds up again smoothly. While no iterate is on screen, t moves by the larger `skip` instead.
//
// Step sizes are magnitudes: the direction of play only sets the sign, so playing backwards passes
// through exactly the same values of t as playing forwards.
#pragma once

namespace chaos {

struct StepRule {
    double base = 1e-5;         // largest step per sub-step at speed 1
    double minimum = 1e-7;      // smallest step per sub-step at speed 1
    double targetPixels = 1.0;  // wanted motion of the fastest visible iterate per sub-step
    double growth = 1.05;       // largest growth factor of the step from one sub-step to the next
    double skip = 1e-2;         // step while nothing is visible, at speed 1
};

struct Observation {
    enum class Kind { NothingVisible, NotMeasured, Moved };
    Kind kind;
    double pixels = 0.0;  // for Moved: largest on-screen displacement of an iterate

    static Observation nothingVisible() { return {Kind::NothingVisible, 0.0}; }
    static Observation notMeasured() { return {Kind::NotMeasured, 0.0}; }  // no previous positions to compare
    static Observation moved(double pixels) { return {Kind::Moved, pixels}; }
};

class TimeSweep {
public:
    static constexpr double kStart = -3.0;
    static constexpr double kEnd = 3.0;

    explicit TimeSweep(StepRule rule = {});

    double t() const { return t_; }
    double step() const { return step_; }  // magnitude of the latest step, speed included
    const StepRule& rule() const { return rule_; }

    // Puts t at `t` (clamped to the sweep) and the step back to the base.
    void restart(double t = kStart);

    // One sub-step. `direction` is +1 (forward) or -1 (backward); `speed` scales base, minimum and
    // skip. Returns true when a forward sweep has passed kEnd; t then starts again at kStart.
    // Going backwards past kStart continues from kEnd.
    bool advance(const Observation& seen, int direction, double speed);

    // The adaptive rule alone: next step magnitude after a step of `last` moved the fastest visible
    // iterate by `pixels`, for limits [low, high].
    static double nextStep(double last, double pixels, double low, double high, const StepRule& rule);

private:
    StepRule rule_;
    double t_ = kStart;
    double step_;
};

}  // namespace chaos
