#include "leaf.hpp"

#include <cmath>

#include "bezier_curve.hpp"
#include "leaf_shape.hpp"
#include "triangulation.hpp"
#include "util.hpp"
#include "vertex_buffer.hpp"

#define LEAF_COLOR glm::vec3(0.0f, 1.0f, 0.0f)
#define CURVE_COLOR glm::vec3(0.0f, 0.0f, 0.0f)

static e_buffer_t generate_curve_e_buffer(unsigned n_vertices) {
    e_buffer_t buffer;

    for (unsigned i = 1; i < n_vertices; ++i) {
        buffer.push_back(i-1);
        buffer.push_back(i);
    }

    return buffer;
}

static Mesh mesh_from_samples(const samples_t& samples) {
    v_buffer_t v_buffer = buffer_from_samples(samples, CURVE_COLOR);
    e_buffer_t e_buffer = generate_curve_e_buffer(unsigned(samples.size()));

    return Mesh(Geometry(v_buffer, e_buffer, GL_LINES), basic_shader());
}

static Mesh build_contour(const sampled_leaf_t& sampled_leaf) {
    Mesh vein = mesh_from_samples(sampled_leaf.vein);
    Mesh stem = mesh_from_samples(sampled_leaf.stem);
    Mesh u_margin = mesh_from_samples(sampled_leaf.u_margin);
    Mesh l_margin = mesh_from_samples(sampled_leaf.l_margin);

    Mesh leaf = stem + vein + u_margin + l_margin;
    leaf.translate(-sampled_leaf.stem.back());

    return leaf;
}
static Mesh build_lamina(const sampled_leaf_t& sampled_leaf, const glm::vec3& color) {
    samples_t margin_samples = merge_margins(sampled_leaf.u_margin, sampled_leaf.l_margin);

    v_buffer_t vertices = buffer_from_samples(margin_samples, color);
    e_buffer_t elements = triangulate_xy_plane(margin_samples);

    return Mesh(Geometry(vertices, elements), basic_shader());
}

// public interface  +=+ - +=+ - +=+ - +=+ - +=+ - +=+ - +=+ - +=+ - +=+ - +=+ +

Leaf::Leaf(float f, float size_factor) : m_f(f), m_size_factor(size_factor)  {
    float r = noise_p(0.3f);
    float g = 0.4f + noise_p(0.2f);
    float b = noise_p(0.1f);
    m_color = glm::vec3(r, g, b);
}
Leaf::Leaf() : Leaf(noise_np(1.0f),  DEFAULT_LEAF_SIZE) {
}

Mesh Leaf::mesh(float growth_stage) const {
    if (growth_stage <= 0.0f) {
        // Not sprouted yet: a valid empty mesh that draws nothing.
        return Mesh(Geometry(v_buffer_t(), e_buffer_t()), basic_shader());
    }
    sampled_leaf_t sampled_leaf = build_sampled_leaf(m_f, growth_stage, m_size_factor);

    Mesh leaf(build_contour(sampled_leaf));
    leaf.add(build_lamina(sampled_leaf, m_color));

    return leaf;
}

const Mesh* Leaf::cached_mesh(float growth_stage, float& scale) const {
    scale = 1.0f;
    if (!(growth_stage > 0.0f)) {
        return nullptr;
    }

    int key = GROWTH_STEPS;
    if (growth_stage >= FULLY_GROWN) {
        // A grown leaf keeps its shape and only scales (see build_sampled_leaf).
        scale = (m_size_factor + growth_stage - FULLY_GROWN) / m_size_factor;
    } else {
        key = int(std::lround(growth_stage * GROWTH_STEPS));
        if (key == 0) {
            return nullptr;
        }
    }

    if (key != m_cache_key) {
        m_cache = this->mesh(float(key) / GROWTH_STEPS);
        m_cache_key = key;
    }
    return &*m_cache;
}
