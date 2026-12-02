// The four affine maps of Barnsley's fern and the probabilities with which the chaos game picks them.

#ifndef BARNSLEY_FERN_H
#define BARNSLEY_FERN_H

namespace fern {

struct Point {
    double x = 0;
    double y = 0;
};

// Stem: projects onto the y axis
inline Point f1(const Point& p) { return {0.0, 0.16 * p.y}; }
// Successively smaller leaflets; its fixed point (2.6556, 9.9585) is the tip of the fern
inline Point f2(const Point& p) { return {0.85 * p.x + 0.04 * p.y, -0.04 * p.x + 0.85 * p.y + 1.6}; }
// Largest left-hand leaflet
inline Point f3(const Point& p) { return {0.2 * p.x - 0.26 * p.y, 0.23 * p.x + 0.22 * p.y + 1.6}; }
// Largest right-hand leaflet
inline Point f4(const Point& p) { return {-0.15 * p.x + 0.28 * p.y, 0.26 * p.x + 0.24 * p.y + 0.44}; }

// One step of the chaos game for a uniform random integer r in [0, 100):
// f1 with probability 1 %, f2 85 %, f3 7 % and f4 7 %
inline Point step(const Point& p, int r) {
    if (r < 1) return f1(p);
    if (r < 86) return f2(p);
    if (r < 93) return f3(p);
    return f4(p);
}

// The attractor lies in [MIN_X, MAX_X] x [MIN_Y, MAX_Y]
constexpr double MIN_X = -2.1820;
constexpr double MAX_X = 2.6558;
constexpr double MIN_Y = 0.0;
constexpr double MAX_Y = 9.9983;

} // namespace fern

#endif
