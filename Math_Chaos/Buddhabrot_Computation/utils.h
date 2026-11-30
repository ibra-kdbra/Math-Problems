#pragma once

#include <cmath>

#include "params.h"

struct Complex
{
    double r;
    double i;

    Complex(double a, double b) : r{a}, i{b} {}

    double magnitude2() const
    {
        return r*r + i*i;
    }

    Complex operator* (const Complex& a) const
    {
        return Complex( r*a.r - i*a.i, i*a.r + r*a.i );
    }

    Complex operator+ (const Complex& a) const
    {
        return Complex( r+a.r, i+a.i );
    }

};

// True if k is a valid row or column index of the image.
inline bool in_bounds(int k)
{
    return k >= 0 && k < p.dim;
}

inline bool escaped(const Complex& c)
{
    return c.magnitude2() > ( p.threshold * p.threshold );
}

// Converts a pixel-space coordinate to an index, rounding toward -infinity so
// that a point just outside the left or top edge gives -1 (out of bounds)
// instead of being truncated into row/column 0. Values far outside the image
// (or NaN) are mapped to -1 or dim without overflowing an int.
inline int to_pixel(double v)
{
    if (!(v > -1.0)) return -1;
    if (v >= p.dim) return p.dim;
    return static_cast<int>(std::floor(v));
}

inline int get_i(double x)
{
    return to_pixel((x + p.offset_x) * (p.dim / p.x_range));
}

inline int get_j(double y)
{
    return to_pixel((y + p.offset_y) * (p.dim / p.y_range));
}

inline double get_x(int i)
{
    return i / (p.dim / p.x_range) - p.offset_x;
}

inline double get_y(int j)
{
    return j / (p.dim / p.y_range) - p.offset_y;
}

inline void recurse(Complex& c, const Complex& o)
{
    switch (p.formula)
    {
    case Formula::mandelbrot:
        c = c*c + o;
        break;
    case Formula::rabbit:
        c = c*c*c + Complex{2.0, 0}*c*c + o;
        break;
    case Formula::chesnut:
    default:
        c = c*c + c + o;
        break;
    }
}
