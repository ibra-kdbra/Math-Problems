// Tests for the GL-free leaf math: Bezier evaluation, sampling, leaf outline,
// growth model and bounding boxes. Run with: ctest --test-dir build

#include <cmath>
#include <cstdio>
#include <vector>

#include "bezier_curve.hpp"
#include "leaf_shape.hpp"
#include "triangulation.hpp"
#include "vertex_buffer.hpp"

static int failures = 0;
static int checks = 0;
#define CHECK(cond)                                                        \
    do {                                                                   \
        ++checks;                                                          \
        if (!(cond)) {                                                     \
            ++failures;                                                    \
            std::printf("%s:%d: FAIL: %s\n", __FILE__, __LINE__, #cond);   \
        }                                                                  \
    } while (0)

static bool near(float a, float b, float tol = 1e-5f) {
    return std::fabs(a - b) <= tol;
}
static bool near(const glm::vec3& a, const glm::vec3& b, float tol = 1e-5f) {
    return near(a.x, b.x, tol) && near(a.y, b.y, tol) && near(a.z, b.z, tol);
}

static glm::vec3 bernstein(const control_points_t& p, float u) {
    const float v = 1.0f - u;
    return v*v*v * p[0] + 3*v*v*u * p[1] + 3*v*u*u * p[2] + u*u*u * p[3];
}

static void test_bezier() {
    const control_points_t p = {{0, 0, 0}, {1, 2, 0}, {3, 2, 0}, {4, 0, 0}};
    CHECK(near(de_casteljau(p, 0.5f), glm::vec3(2.0f, 1.5f, 0.0f)));
    for (float u : {0.0f, 0.25f, 0.5f, 0.75f, 1.0f}) {
        CHECK(near(de_casteljau(p, u), bernstein(p, u)));
    }
    CHECK(near(de_casteljau(p, 0.0f), p.front()));
    CHECK(near(de_casteljau(p, 1.0f), p.back()));

    const Bezier_Curve curve(p);
    const samples_t s = curve.sample(1.0f, 16);
    CHECK(s.size() == 16);
    CHECK(near(s.front(), p.front()) && near(s.back(), p.back()));
    CHECK(curve.sample().size() == N_CURVE_SAMPLES);
    CHECK(curve.sample(1.0f, 0).size() == 2);           // at least the two end points
    const samples_t half = curve.sample(0.5f, 9);
    CHECK(near(half.back(), de_casteljau(p, 0.5f)));     // sampling stops at p_limit
}

static void test_leaf_outline() {
    const float f = 0.3f, size = 1.0f;
    for (float g : {0.1f, 0.5f, 1.0f}) {
        const sampled_leaf_t leaf = build_sampled_leaf(f, g, size);
        CHECK(leaf.vein.size() == N_CURVE_SAMPLES);
        CHECK(near(leaf.vein.back().x, g * size));        // vein normalised to the leaf length
        CHECK(leaf.u_margin.size() == leaf.l_margin.size());
        CHECK(near(leaf.u_margin.front(), leaf.l_margin.front()));
        CHECK(near(leaf.u_margin.back(), leaf.l_margin.back()));

        const samples_t outline = merge_margins(leaf.u_margin, leaf.l_margin);
        CHECK(outline.size() == 2 * leaf.u_margin.size() - 2);

        // The outline is a simple polygon: it triangulates into n - 2 triangles.
        const std::vector<unsigned> tris = triangulate_xy_plane(outline);
        CHECK(tris.size() == 3 * (outline.size() - 2));
    }

    // Past full growth the leaf keeps its shape and scales by (size + g - 1) / size,
    // which is what Leaf::cached_mesh relies on.
    const sampled_leaf_t grown = build_sampled_leaf(f, 1.0f, size);
    const float g = 1.7f;
    const sampled_leaf_t bigger = build_sampled_leaf(f, g, size);
    const float scale = (size + g - 1.0f) / size;
    bool scaled = bigger.vein.size() == grown.vein.size() && bigger.u_margin.size() == grown.u_margin.size()
               && bigger.stem.size() == grown.stem.size();
    for (std::size_t i = 0; scaled && i < grown.vein.size(); ++i) {
        scaled = near(bigger.vein[i], scale * grown.vein[i], 1e-4f)
              && near(bigger.u_margin[i], scale * grown.u_margin[i], 1e-4f)
              && near(bigger.l_margin[i], scale * grown.l_margin[i], 1e-4f);
    }
    for (std::size_t i = 0; scaled && i < grown.stem.size(); ++i) {
        scaled = near(bigger.stem[i], scale * grown.stem[i], 1e-4f);
    }
    CHECK(scaled);
}

static void test_growth_model() {
    CHECK(growth_stage(0.0f, 1, 0.5f, 0.4f) < 0.0f);     // leaf 1 sprouts at t = 0.4
    CHECK(growth_stage(0.4f, 1, 0.5f, 0.4f) == 0.0f);
    CHECK(near(growth_stage(10.0f, 0, 0.5f, 0.4f), std::log10(6.0f)));
    bool monotonic = true;
    float previous = growth_stage(0.0f, 0, 0.5f, 0.4f);
    for (int k = 1; k <= 1000; ++k) {
        const float g = growth_stage(k * 0.1f, 0, 0.5f, 0.4f);
        monotonic = monotonic && g > previous;
        previous = g;
    }
    CHECK(monotonic);
    // Logarithmic: growth slows down, the second 50 time units add less than the first.
    const float g50 = growth_stage(50.0f, 0, 0.5f, 0.4f), g100 = growth_stage(100.0f, 0, 0.5f, 0.4f);
    CHECK(g100 - g50 < g50);
    // Later leaves are younger.
    CHECK(growth_stage(20.0f, 5, 0.5f, 0.4f) < growth_stage(20.0f, 4, 0.5f, 0.4f));
}

static void test_bounding_box() {
    // Unit cube corners with colours, as in Color_Cube.
    std::vector<glm::vec3> corners;
    for (int k = 0; k < 8; ++k) {
        corners.push_back(glm::vec3(k & 1 ? 1.0f : -1.0f, k & 2 ? 1.0f : -1.0f, k & 4 ? 1.0f : -1.0f));
    }
    const v_buffer_t cube = buffer_from_samples(corners, glm::vec3(0.5f, 7.0f, -9.0f));
    CHECK(cube.size() == 8 * VERTEX_FLOATS);
    const aabb_t bb = compute_bounding_box(cube);
    CHECK(bb.x_min == -1.0f && bb.x_max == 1.0f);
    CHECK(bb.y_min == -1.0f && bb.y_max == 1.0f);           // colours (7, -9) are not positions
    CHECK(bb.z_min == -1.0f && bb.z_max == 1.0f);

    const aabb_t empty = compute_bounding_box(v_buffer_t());
    CHECK(empty.x_min > empty.x_max);
}

int main() {
    test_bezier();
    test_leaf_outline();
    test_growth_model();
    test_bounding_box();
    std::printf("%d of %d checks failed\n", failures, checks);
    return failures ? 1 : 0;
}
