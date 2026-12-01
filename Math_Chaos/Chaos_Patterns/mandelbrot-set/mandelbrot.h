// Escape-time iteration of the Mandelbrot set.

#ifndef MANDELBROT_SET_H
#define MANDELBROT_SET_H

namespace mandelbrot {

// Number of steps of z -> z^2 + c, starting from z = 0, until |z| > 2, or max_iterations if z stays in the
// disc of radius 2 that long (c is then taken to be in the set). |z|^2 <= 4 is tested instead of |z| <= 2,
// which avoids a square root per step.
inline unsigned iterations(float cr, float ci, unsigned max_iterations) {
    float x = 0.0f;
    float y = 0.0f;
    unsigned n = 0;
    while (x * x + y * y <= 4.0f && n < max_iterations) {
        const float next_x = x * x - y * y + cr;
        y = x * y + y * x + ci;
        x = next_x;
        ++n;
    }
    return n;
}

} // namespace mandelbrot

#endif
