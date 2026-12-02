// Escape-time iteration of the Burning Ship fractal: z -> (|Re z| + i |Im z|)^2 + c.

#ifndef BURNING_SHIP_H
#define BURNING_SHIP_H

#include <cmath>

namespace burning_ship {

struct Escape {
    int iterations;   // steps until |z| > 2, or max_iterations if z never left the disc of radius 2
    double x, y;      // z after the last step
};

inline Escape iterate(double cr, double ci, int max_iterations) {
    double x = 0.0;
    double y = 0.0;
    int n = 0;
    // |z|^2 <= 4 instead of |z| <= 2: no square root per step
    while (x * x + y * y <= 4.0 && n < max_iterations) {
        const double next_x = x * x - y * y + cr;
        y = 2.0 * std::fabs(x * y) + ci;   // 2 |x| |y|
        x = next_x;
        ++n;
    }
    return {n, x, y};
}

// Smooth (fractional) escape time for colouring: n + 1 - log2(log|z_n|), or max_iterations for points that
// did not escape.
inline double smooth_escape_time(double cr, double ci, int max_iterations) {
    const Escape e = iterate(cr, ci, max_iterations);
    if (e.iterations >= max_iterations) return max_iterations;
    const double log_zn = std::log(e.x * e.x + e.y * e.y) / 2.0;
    const double nu = std::log(log_zn / std::log(2.0)) / std::log(2.0);
    return e.iterations + 1 - nu;
}

} // namespace burning_ship

#endif
