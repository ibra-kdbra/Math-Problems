// Equa Plot: turning y = f(x) into polylines that look right on screen.
// SPDX-License-Identifier: MIT
//
// This module knows nothing about OpenGL or ImGui; it maps a function and the
// visible window (in plot units and in pixels) to a list of polylines. See
// sampling.cpp for the algorithm.
#pragma once

#include <cstddef>
#include <functional>
#include <vector>

namespace equaplot {

using RealFunction = std::function<double(double)>;
// Evaluates the function at xs[0..count) into ys[0..count). Optional: when
// given, the sampler uses it for the initial uniform grid, where all the
// points are known in advance and a blockwise evaluator is fastest.
using BatchFunction = std::function<void(const double* xs, double* ys, std::size_t count)>;

// The part of the plane that is visible, and how many pixels it covers.
struct Viewport {
    double x_min = -10.0;
    double x_max = 10.0;
    double y_min = -5.0;
    double y_max = 5.0;
    int width_px = 800;
    int height_px = 600;
};

struct SamplingOptions {
    // Density of the initial uniform grid. The grid always spans the visible
    // x range, so its spacing in plot units is proportional to that range:
    // zooming in by 10x makes the samples 10x closer together.
    double samples_per_pixel = 1.0;
    // How far, in pixels, the polyline may stray from the true curve before an
    // interval is split in half.
    double tolerance_px = 0.5;
    // How many times one grid interval may be halved for smoothness.
    int max_refinement_depth = 10;
    // Cap on smoothness refinements, in evaluations per grid point, so that
    // pathological input such as sin(1/x) cannot stall a frame.
    double refinement_budget_per_point = 32.0;
    // Width, relative to max(1, |x|), at which the jump search stops halving
    // its bracket: a change still larger than the tolerance there counts as a
    // jump. 0 halves down to neighbouring doubles, so only true jumps split
    // the curve. A central-difference derivative turns a kink of f (|x| at 0)
    // into a continuous ramp of f' about 2h wide; sampling it with
    // kDerivativeJumpResolution treats that ramp as the jump it stands for.
    double jump_resolution = 0.0;
};

// One connected, visible piece of the graph.
struct Polyline {
    std::vector<double> x;
    std::vector<double> y;
};

struct SampledCurve {
    std::vector<Polyline> pieces;    // ordered by increasing x
    std::size_t grid_points = 0;     // size of the initial uniform grid
    std::size_t evaluations = 0;     // total calls to f
};

// Samples f over the visible x range.
//
// * Pieces are split wherever f is NaN or infinite (outside its domain, at a
//   pole) and at jump discontinuities (poles of tan(x) and 1/x, steps of
//   floor(x)). Where f leaves its domain the piece ends at the domain edge,
//   located by bisection.
// * Intervals are halved until the polyline is within `tolerance_px` of the
//   curve, so the result looks smooth at any zoom level.
// * Every returned y lies in the guard band [y_min - h, y_max + h] with
//   h = y_max - y_min: parts of the curve further away are clipped exactly
//   (the visible geometry is unchanged) so that renderers never receive huge
//   coordinates.
//   `batch`, if not empty, must give the same values as `f`.
SampledCurve sample_function(const RealFunction& f, const Viewport& view, const SamplingOptions& options = {},
                             const BatchFunction& batch = {});

// Numerical derivative f'(x) by the central difference (f(x+h) - f(x-h)) / 2h
// with h = kDifferenceStep * max(1, |x|). This step balances the truncation
// error, about f'''(x) h^2 / 6, against the rounding error, about eps |f| / h;
// both are then of order eps^(2/3), roughly 1e-11 relative.
double central_difference(const RealFunction& f, double x);

// cbrt(machine epsilon) = cbrt(2^-52).
inline constexpr double kDifferenceStep = 6.0554544523933395e-06;

// SamplingOptions::jump_resolution for curves made by central_difference:
// twice the width of the ramp that a kink becomes.
inline constexpr double kDerivativeJumpResolution = 4.0 * kDifferenceStep;

}  // namespace equaplot
