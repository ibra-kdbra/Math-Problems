// Tests for the constrained Delaunay triangulation of simple polygons (no OpenGL needed).
// Build and run with: cmake -S . -B build && cmake --build build --target triangulation_test && ctest --test-dir build

#include <cmath>
#include <cstdio>
#include <map>
#include <random>
#include <vector>

#include "triangulation.hpp"

static int failures = 0;
#define CHECK(cond, ...)                      \
    do {                                      \
        if (!(cond)) {                        \
            ++failures;                       \
            std::printf("FAIL: " __VA_ARGS__); \
            std::printf("\n");                \
        }                                     \
    } while (0)

using Poly = std::vector<glm::vec3>;

static double cross(const glm::vec3& o, const glm::vec3& a, const glm::vec3& b) {
    return (double(a.x) - o.x) * (double(b.y) - o.y) - (double(a.y) - o.y) * (double(b.x) - o.x);
}

static double polygon_area(const Poly& p) {
    double a = 0;
    for (size_t i = 0; i < p.size(); ++i)
        a += double(p[i].x) * p[(i + 1) % p.size()].y - double(p[(i + 1) % p.size()].x) * p[i].y;
    return std::fabs(a) / 2;
}

static bool point_in_polygon(const Poly& p, double x, double y) {
    bool inside = false;
    for (size_t i = 0, j = p.size() - 1; i < p.size(); j = i++)
        if ((p[i].y > y) != (p[j].y > y) && x < (p[j].x - p[i].x) * (y - p[i].y) / (p[j].y - p[i].y) + p[i].x)
            inside = !inside;
    return inside;
}

static double incircle(const glm::vec3& a, const glm::vec3& b, const glm::vec3& c, const glm::vec3& d) {
    // convert to double before subtracting, as the implementation does
    const double adx = double(a.x) - d.x, ady = double(a.y) - d.y, bdx = double(b.x) - d.x, bdy = double(b.y) - d.y,
                 cdx = double(c.x) - d.x, cdy = double(c.y) - d.y;
    const double ad = adx * adx + ady * ady, bd = bdx * bdx + bdy * bdy, cd = cdx * cdx + cdy * cdy;
    return adx * (bdy * cd - bd * cdy) - ady * (bdx * cd - bd * cdx) + ad * (bdx * cdy - bdy * cdx);
}

// Checks that `e` is a valid constrained Delaunay triangulation of polygon `p` with `distinct` vertices.
static void check(const char* name, const Poly& p, size_t distinct) {
    const std::vector<unsigned> e = triangulate_xy_plane(p);
    CHECK(e.size() == 3 * (distinct - 2), "%s: %zu triangles, expected %zu", name, e.size() / 3, distinct - 2);

    double area = 0;
    std::map<std::pair<unsigned, unsigned>, std::vector<unsigned>> edges;  // edge -> opposite vertices
    for (size_t t = 0; t + 2 < e.size(); t += 3) {
        const glm::vec3 &a = p[e[t]], &b = p[e[t + 1]], &c = p[e[t + 2]];
        const double twice = cross(a, b, c);
        CHECK(twice > 0, "%s: triangle %zu is not counter-clockwise (2A = %g)", name, t / 3, twice);
        area += twice / 2;
        const double cx = (a.x + b.x + c.x) / 3.0, cy = (a.y + b.y + c.y) / 3.0;
        CHECK(point_in_polygon(p, cx, cy), "%s: triangle %zu lies outside the polygon", name, t / 3);
        for (int k = 0; k < 3; ++k) {
            unsigned u = e[t + k], v = e[t + (k + 1) % 3];
            edges[{std::min(u, v), std::max(u, v)}].push_back(e[t + (k + 2) % 3]);
        }
    }
    CHECK(std::fabs(area - polygon_area(p)) < 1e-6 * std::max(1.0, polygon_area(p)),
          "%s: triangle areas sum to %g, polygon area is %g", name, area, polygon_area(p));

    // Interior edges must be locally Delaunay: the opposite vertex of one triangle is not inside the other's circumcircle.
    int illegal = 0;
    for (const auto& [edge, opp] : edges) {
        if (opp.size() != 2)
            continue;
        glm::vec3 a = p[edge.first], b = p[edge.second], c = p[opp[0]], d = p[opp[1]];
        if (cross(a, b, c) < 0)
            std::swap(a, b);
        if (incircle(a, b, c, d) > 1e-9)
            ++illegal;
    }
    CHECK(illegal == 0, "%s: %d interior edges are not locally Delaunay", name, illegal);
    std::printf("%-28s %3zu vertices -> %3zu triangles, area %.6f\n", name, distinct, e.size() / 3, area);
}

int main() {
    check("unit square", {{0, 0, 0}, {1, 0, 0}, {1, 1, 0}, {0, 1, 0}}, 4);
    check("square, clockwise", {{0, 0, 0}, {0, 1, 0}, {1, 1, 0}, {1, 0, 0}}, 4);

    Poly ngon;
    for (int i = 0; i < 12; ++i)
        ngon.push_back({std::cos(i * M_PI / 6), std::sin(i * M_PI / 6), 0});
    check("regular 12-gon", ngon, 12);

    check("L-shape", {{0, 0, 0}, {2, 0, 0}, {2, 1, 0}, {1, 1, 0}, {1, 2, 0}, {0, 2, 0}}, 6);

    Poly star;
    for (int i = 0; i < 10; ++i) {
        const double r = i % 2 ? 0.4 : 1.0;
        star.push_back({r * std::cos(i * M_PI / 5), r * std::sin(i * M_PI / 5), 0});
    }
    check("5-pointed star", star, 10);

    // A leaf-like outline: an upper and a lower margin meeting at base and tip, as LeaPHI builds it.
    Poly leaf;
    const int n = 64;
    for (int i = 0; i <= n; ++i) {
        const double t = double(i) / n;
        leaf.push_back({t, 0.35 * std::sin(M_PI * t) * (1 + 0.3 * std::sin(6 * M_PI * t)), 0});
    }
    for (int i = n - 1; i >= 1; --i) {
        const double t = double(i) / n;
        leaf.push_back({t, -0.25 * std::sin(M_PI * t), 0});
    }
    check("leaf outline", leaf, leaf.size());

    // Duplicate consecutive points and a closing point equal to the first are skipped.
    check("square with duplicates", {{0, 0, 0}, {1, 0, 0}, {1, 0, 0}, {1, 1, 0}, {0, 1, 0}, {0, 0, 0}}, 4);

    // Random star-shaped polygons.
    std::mt19937 rng(42);
    std::uniform_real_distribution<double> radius(0.3, 1.0);
    for (int k = 0; k < 200; ++k) {
        Poly poly;
        const int m = 3 + k % 60;
        for (int i = 0; i < m; ++i) {
            const double r = radius(rng);
            poly.push_back({r * std::cos(2 * M_PI * i / m), r * std::sin(2 * M_PI * i / m), 0});
        }
        const int before = failures;
        const std::vector<unsigned> e = triangulate_xy_plane(poly);
        CHECK(e.size() == 3 * size_t(m - 2), "random polygon %d: %zu triangles, expected %d", k, e.size() / 3, m - 2);
        if (failures == before && k % 50 == 0)
            check("random star-shaped polygon", poly, size_t(m));
    }

    std::printf("%s (%d failure%s)\n", failures ? "FAILED" : "all triangulation tests passed", failures,
                failures == 1 ? "" : "s");
    return failures ? 1 : 0;
}
