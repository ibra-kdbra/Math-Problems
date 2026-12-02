// Constrained Delaunay triangulation of a simple polygon.
//
// 1. Ear clipping: a vertex whose corner is convex and whose triangle contains no other polygon
//    vertex is an "ear"; cutting it off leaves a simple polygon with one vertex fewer. Repeating
//    this yields n - 2 triangles that use only the polygon's own vertices.
// 2. Lawson flips: an interior edge ab shared by triangles abc and bad is flipped to cd while d lies
//    strictly inside the circumcircle of abc. Polygon edges are constraints and are never flipped,
//    so the process ends in the constrained Delaunay triangulation, which maximises the smallest
//    angle among all triangulations of the polygon.

#include "triangulation.hpp"

#include <algorithm>
#include <array>
#include <cmath>
#include <map>
#include <utility>

namespace {

struct P {
    double x, y;
};

double cross(const P& o, const P& a, const P& b) {
    return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

// > 0 when d lies strictly inside the circumcircle of the counter-clockwise triangle abc.
double incircle(const P& a, const P& b, const P& c, const P& d) {
    const double adx = a.x - d.x, ady = a.y - d.y;
    const double bdx = b.x - d.x, bdy = b.y - d.y;
    const double cdx = c.x - d.x, cdy = c.y - d.y;
    const double ad = adx * adx + ady * ady;
    const double bd = bdx * bdx + bdy * bdy;
    const double cd = cdx * cdx + cdy * cdy;
    return adx * (bdy * cd - bd * cdy) - ady * (bdx * cd - bd * cdx) + ad * (bdx * cdy - bdy * cdx);
}

// p inside or on the boundary of the counter-clockwise triangle abc.
bool in_triangle(const P& a, const P& b, const P& c, const P& p) {
    return cross(a, b, p) >= 0 && cross(b, c, p) >= 0 && cross(c, a, p) >= 0;
}

using Triangle = std::array<unsigned, 3>;

std::pair<unsigned, unsigned> edge_key(unsigned a, unsigned b) {
    return a < b ? std::make_pair(a, b) : std::make_pair(b, a);
}

// Ear clipping on the counter-clockwise polygon `ring` (indices into `pts`).
std::vector<Triangle> clip_ears(const std::vector<P>& pts, std::vector<unsigned> ring) {
    std::vector<Triangle> triangles;
    const double eps = 1e-12;
    while (ring.size() > 3) {
        const size_t n = ring.size();
        size_t ear = n;
        for (size_t i = 0; i < n && ear == n; ++i) {
            const unsigned prev = ring[(i + n - 1) % n], cur = ring[i], next = ring[(i + 1) % n];
            if (cross(pts[prev], pts[cur], pts[next]) <= eps)
                continue;  // reflex or collinear corner
            bool empty = true;
            for (size_t j = 0; j < n && empty; ++j) {
                const unsigned v = ring[j];
                if (v == prev || v == cur || v == next)
                    continue;
                empty = !in_triangle(pts[prev], pts[cur], pts[next], pts[v]);
            }
            if (empty)
                ear = i;
        }
        if (ear == n) {
            // Only collinear corners or numerically degenerate input remain: drop a vertex with the
            // smallest turn so that the loop always terminates.
            size_t flattest = 0;
            double best = std::abs(cross(pts[ring[n - 1]], pts[ring[0]], pts[ring[1]]));
            for (size_t i = 1; i < n; ++i) {
                const double t = std::abs(cross(pts[ring[i - 1]], pts[ring[i]], pts[ring[(i + 1) % n]]));
                if (t < best) {
                    best = t;
                    flattest = i;
                }
            }
            ring.erase(ring.begin() + static_cast<long>(flattest));
            continue;
        }
        triangles.push_back({ring[(ear + n - 1) % n], ring[ear], ring[(ear + 1) % n]});
        ring.erase(ring.begin() + static_cast<long>(ear));
    }
    if (cross(pts[ring[0]], pts[ring[1]], pts[ring[2]]) > 0)
        triangles.push_back({ring[0], ring[1], ring[2]});
    return triangles;
}

// Lawson flips until every interior (non-constraint) edge is locally Delaunay.
void make_delaunay(const std::vector<P>& pts, std::vector<Triangle>& tris,
                   const std::vector<std::pair<unsigned, unsigned>>& constraints) {
    std::map<std::pair<unsigned, unsigned>, bool> is_constraint;
    for (const auto& e : constraints)
        is_constraint[edge_key(e.first, e.second)] = true;

    // Each pass flips every illegal edge whose two triangles were not already changed in that pass;
    // O(n^2) flips suffice in the worst case.
    const size_t max_passes = (tris.size() + 2) * (tris.size() + 2) + 16;
    for (size_t pass = 0; pass < max_passes; ++pass) {
        std::map<std::pair<unsigned, unsigned>, std::vector<size_t>> owners;
        for (size_t t = 0; t < tris.size(); ++t)
            for (int k = 0; k < 3; ++k)
                owners[edge_key(tris[t][k], tris[t][(k + 1) % 3])].push_back(t);

        bool flipped = false;
        std::vector<bool> touched(tris.size(), false);
        for (const auto& [edge, ts] : owners) {
            if (ts.size() != 2 || is_constraint.count(edge) || touched[ts[0]] || touched[ts[1]])
                continue;
            Triangle& t1 = tris[ts[0]];
            Triangle& t2 = tris[ts[1]];
            // Orient t1 as (a, b, c) with ab the shared edge, and find d in t2.
            int k = 0;
            while (!((t1[k] == edge.first || t1[k] == edge.second) &&
                     (t1[(k + 1) % 3] == edge.first || t1[(k + 1) % 3] == edge.second)))
                ++k;
            const unsigned a = t1[k], b = t1[(k + 1) % 3], c = t1[(k + 2) % 3];
            unsigned d = t2[0];
            for (unsigned v : t2)
                if (v != a && v != b)
                    d = v;
            if (incircle(pts[a], pts[b], pts[c], pts[d]) <= 1e-12)
                continue;
            // Flip only if the quadrilateral a-d-b-c is convex, i.e. both new triangles
            // (c, a, d) and (c, d, b) are counter-clockwise.
            if (cross(pts[c], pts[d], pts[a]) >= 0 || cross(pts[c], pts[d], pts[b]) <= 0)
                continue;
            t1 = {c, a, d};
            t2 = {c, d, b};
            touched[ts[0]] = touched[ts[1]] = true;
            flipped = true;
        }
        if (!flipped)
            return;
    }
}

}  // namespace

std::vector<unsigned> triangulate_xy_plane(const std::vector<glm::vec3>& outline) {
    std::vector<P> pts(outline.size());
    for (size_t i = 0; i < outline.size(); ++i)
        pts[i] = {outline[i].x, outline[i].y};

    // Skip consecutive duplicates (including a closing point equal to the first).
    std::vector<unsigned> ring;
    for (unsigned i = 0; i < pts.size(); ++i) {
        if (!ring.empty() && pts[ring.back()].x == pts[i].x && pts[ring.back()].y == pts[i].y)
            continue;
        ring.push_back(i);
    }
    while (ring.size() > 1 && pts[ring.front()].x == pts[ring.back()].x && pts[ring.front()].y == pts[ring.back()].y)
        ring.pop_back();
    if (ring.size() < 3)
        return {};

    // Work counter-clockwise.
    double twice_area = 0;
    for (size_t i = 0; i < ring.size(); ++i) {
        const P& p = pts[ring[i]];
        const P& q = pts[ring[(i + 1) % ring.size()]];
        twice_area += p.x * q.y - q.x * p.y;
    }
    if (twice_area < 0)
        std::reverse(ring.begin(), ring.end());

    std::vector<std::pair<unsigned, unsigned>> constraints;
    for (size_t i = 0; i < ring.size(); ++i)
        constraints.emplace_back(ring[i], ring[(i + 1) % ring.size()]);

    std::vector<Triangle> tris = clip_ears(pts, ring);
    make_delaunay(pts, tris, constraints);

    std::vector<unsigned> elements;
    elements.reserve(tris.size() * 3);
    for (const Triangle& t : tris)
        elements.insert(elements.end(), t.begin(), t.end());
    return elements;
}
