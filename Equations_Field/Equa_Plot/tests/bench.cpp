// Equa Plot: throughput benchmark for the formula evaluator and the sampler.
// SPDX-License-Identifier: MIT
//
// Usage: equaplot_bench [seconds-per-case]
// Prints evaluations per second for a few typical formulas, and samples per
// second for the sampler (the number of function evaluations it needs to draw
// a 1000 pixel wide plot, per second of CPU time), once calling the function
// point by point and once with the blockwise evaluator the application uses.
#include <cstdio>
#include <cstdlib>
#include <ctime>

#include "expression.hpp"
#include "sampling.hpp"

namespace {

// CPU time of this process, so that other programs on the machine disturb the
// numbers as little as possible.
using Clock = std::clock_t;

Clock now() { return std::clock(); }

double seconds_since(Clock t0) { return static_cast<double>(std::clock() - t0) / CLOCKS_PER_SEC; }

}  // namespace

int main(int argc, char** argv) {
    const double budget = argc > 1 ? std::atof(argv[1]) : 0.5;
    const char* formulas[] = {
        "sin(x)/x",
        "x^3 - 3*x + 1",
        "clamp(-1.0, sin(2*pi*x) + cos(x/2*pi), +1.0)",
        "exp(-x^2/2)*cos(3*x) + 0.5*sin(7*x)",
        "sqrt(abs(x))*sin(10*x) + 2*x^2 - x/3",
    };
    std::printf("%-52s %12s %14s %14s\n", "formula", "evals/s", "samples/s", "samples/s");
    std::printf("%-52s %12s %14s %14s\n", "", "", "(pointwise)", "(blockwise)");
    for (const char* text : formulas) {
        equaplot::ParseError error;
        const auto compiled = equaplot::compile(text, &error);
        if (!compiled) {
            std::printf("%-52s compile error: %s\n", text, error.message.c_str());
            return 1;
        }
        const equaplot::Expression& f = *compiled;

        // Raw evaluation: a long loop over x in [-10, 10].
        double sink = 0.0;
        std::size_t evals = 0;
        auto t0 = now();
        while (seconds_since(t0) < budget) {
            for (int i = 0; i < 100000; ++i) sink += f(-10.0 + 20.0e-5 * i);
            evals += 100000;
        }
        const double eval_rate = static_cast<double>(evals) / seconds_since(t0);

        // Sampler: repeated full resampling of a 1000 x 600 pixel view.
        equaplot::Viewport view;
        view.width_px = 1000;
        view.height_px = 600;
        const equaplot::RealFunction fn = f;
        std::size_t total = 0;
        t0 = now();
        int frames = 0;
        while (seconds_since(t0) < budget) {
            view.x_min = -10.0 + 0.001 * (frames % 100);
            view.x_max = view.x_min + 20.0;
            total += equaplot::sample_function(fn, view).evaluations;
            ++frames;
        }
        const double sample_rate = static_cast<double>(total) / seconds_since(t0);

        double batch_rate = 0.0;
#ifndef EQUAPLOT_NO_BATCH
        const equaplot::BatchFunction batch = [&f](const double* xs, double* ys, std::size_t n) { f.evaluate_many(xs, ys, n); };
        total = 0;
        t0 = now();
        frames = 0;
        while (seconds_since(t0) < budget) {
            view.x_min = -10.0 + 0.001 * (frames % 100);
            view.x_max = view.x_min + 20.0;
            total += equaplot::sample_function(fn, view, {}, batch).evaluations;
            ++frames;
        }
        batch_rate = static_cast<double>(total) / seconds_since(t0);
#endif
        std::printf("%-52s %12.3g %14.3g %14.3g%s\n", text, eval_rate, sample_rate, batch_rate, sink == 12345.678 ? " " : "");
    }
    return 0;
}
