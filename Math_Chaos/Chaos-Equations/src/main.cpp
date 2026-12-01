// Chaos Equations: random quadratic maps of the plane, iterated while a time parameter sweeps.
//
// usage: ChaosEquations [CODE] [options]   (see --help)

#include "options.hpp"
#include "simulation.hpp"
#include "viewer.hpp"

#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <iostream>
#include <random>
#include <string>
#include <vector>

namespace {

const char* const kControls =
    "Controls:\n"
    "  A  automatic mode (new random equation after each sweep)    R  repeat mode\n"
    "  N  new random equation    C  center and zoom on the points    D  dot size (1, 3, 10)\n"
    "  I  hide the first 100 iterates    T  trails (short, long, permanent, none)    P  pause\n"
    "  O  round (anti-aliased) or square dots    B  glow: overlapping dots add up\n"
    "  S  append the code to saved.txt    L  type a code, Enter to load    H  help on screen\n"
    "  X  save a picture (PNG)    F  full screen    mouse: drag to move, wheel to zoom\n"
    "  hold Space: play t backwards    hold LShift: slower (x0.1)    hold RShift: faster (x10)\n"
    "  Esc  quit\n";

// Times the simulation alone: `frames` frames of a few equations, the whole sweep of t.
int bench(const chaos::Options& options, int frames)
{
    using Clock = std::chrono::steady_clock;
    struct Case {
        const char* code;
        const char* what;
    };
    const Case cases[] = {{"SJZOAH", "SJZOAH (a chaotic equation)"}, {"MMPMMV", "MMPMMV (the swap, bounded)"}};
    std::printf("%d frames of %d values of t, window %ux%u, 800 iterates each\n", frames, chaos::kSubStepsPerFrame,
                options.width, options.height);
    for (const Case& c : cases) {
        chaos::Simulation simulation;
        simulation.setMap(*chaos::decode(c.code), options.startTime.value_or(-0.4));
        chaos::FrameInput input;
        input.screen = chaos::Screen::initial(options.width, options.height);
        chaos::FrameOutput out;
        std::size_t dots = 0;
        const auto start = Clock::now();
        for (int i = 0; i < frames; ++i) {
            simulation.step(input, out, nullptr);
            dots += out.dots.size();
        }
        const double ms = std::chrono::duration<double, std::milli>(Clock::now() - start).count();
        std::printf("  %-32s %7.2f ms per frame, %9.0f dots per frame, t = %+.4f\n", c.what, ms / frames,
                    static_cast<double>(dots) / frames, simulation.sweep().t());
    }
    return 0;
}

}  // namespace

int main(int argc, char* argv[])
{
    const chaos::Options options = chaos::parseOptions(std::vector<std::string>(argv + 1, argv + argc), std::getenv("CHAOS_SCALE"));
    if (!options.error.empty()) {
        std::cerr << "ChaosEquations: " << options.error << "\n\n" << chaos::usageText();
        return 2;
    }
    if (options.help) {
        std::cout << chaos::usageText() << '\n' << kControls;
        return 0;
    }
    if (options.benchFrames)
        return bench(options, *options.benchFrames);

    std::cout << kControls << std::endl;
    chaos::Viewer viewer(options);
    viewer.run();
    return 0;
}
