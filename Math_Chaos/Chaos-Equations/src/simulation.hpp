// One frame of the simulation without any graphics: for many values of t, iterate the map from
// (t, t), keep the iterates that land inside the window and let the sweep choose the next t from
// how far the fastest visible iterate moved.
#pragma once

#include "quadratic_map.hpp"
#include "time_sweep.hpp"

#include <cstddef>
#include <cstdint>
#include <functional>
#include <optional>
#include <vector>

namespace chaos {

inline constexpr int kIterations = 800;        // iterates drawn for each value of t
inline constexpr int kTransient = 100;         // iterates hidden by the I key
inline constexpr int kSubStepsPerFrame = 500;  // values of t per frame
inline constexpr int kSampleEvery = 25;        // sub-steps between the samples kept for C
inline constexpr double kEscape = 1e6;         // an orbit beyond this is considered gone

// Where the window shows the plane: the world point `centre` is at the middle of a width x height
// window and `scale` is the number of pixels per unit.
struct Screen {
    double width = 1280;
    double height = 720;
    Point centre{0.0, 0.0};
    double scale = 144.0;

    // Window position of a world point (y grows downwards on screen).
    void toScreen(Point p, float& x, float& y) const
    {
        x = static_cast<float>(width / 2.0 + (p.x - centre.x) * scale);
        y = static_cast<float>(height / 2.0 - (p.y - centre.y) * scale);
    }
    // World point under a window position.
    Point toWorld(double x, double y) const
    {
        return {centre.x + (x - width / 2.0) / scale, centre.y - (y - height / 2.0) / scale};
    }
    // The picture that fits about -2.5 to 2.5 around the origin vertically.
    static Screen initial(double width, double height);
    // Zoom by `factor` keeping the world point under window position (x, y) where it is.
    void zoomAt(double x, double y, double factor);
    // Move the picture by (dx, dy) window pixels.
    void drag(double dx, double dy);
};

// An iterate that is on screen: its window position and which iterate of the orbit it is (that
// picks its colour).
struct Dot {
    float x;
    float y;
    std::uint16_t iterate;
};

struct FrameInput {
    Screen screen;
    bool hideTransient = false;
    int direction = 1;   // +1 forward, -1 backward
    double speed = 1.0;  // playback speed: 0.1 slower, 10 faster
};

struct FrameOutput {
    std::vector<Dot> dots;     // this frame's visible iterates, in drawing order
    std::vector<Point> sample;  // a sample of this frame's iterates (visible or not), for centring
    int sweeps = 0;            // how many times the sweep ended during the frame
};

class Simulation {
public:
    Simulation();

    const QuadraticMap& map() const { return map_; }
    const TimeSweep& sweep() const { return sweep_; }

    // Show `map`, starting the sweep at t.
    void setMap(const QuadraticMap& map, double t = TimeSweep::kStart);

    // Called when a forward sweep has ended: return a new map to show (without a first value of t:
    // the sweep restarts) or nothing to repeat the same one.
    using SweepEnd = std::function<std::optional<QuadraticMap>()>;

    // Runs kSubStepsPerFrame values of t into `out` (which is cleared first).
    void step(const FrameInput& input, FrameOutput& out, const SweepEnd& onSweepEnd);

    // The positions remembered for measuring speed are no longer comparable (the view or the map
    // changed): measure again from the next sub-step.
    void forgetPositions();

private:
    QuadraticMap map_;
    TimeSweep sweep_;
    struct Remembered {
        float x = 0.f;
        float y = 0.f;
        bool valid = false;
    };
    std::vector<Remembered> previous_;  // last screen position of every iterate
};

}  // namespace chaos
