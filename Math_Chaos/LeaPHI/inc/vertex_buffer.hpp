#pragma once

// Vertex and element buffers on the CPU side (no OpenGL needed).

#include <glm/glm.hpp>

#include <vector>

// Interleaved vertices: 3 floats position followed by 3 floats colour.
typedef std::vector<float> v_buffer_t;
typedef std::vector<unsigned> e_buffer_t;

constexpr unsigned VERTEX_FLOATS = 6;

struct aabb_t { // axis-aligned bounding box
    float x_min, x_max, y_min, y_max, z_min, z_max;
};

// Bounding box of the vertex positions; for an empty buffer the minima are
// +infinity and the maxima -infinity.
aabb_t compute_bounding_box(const v_buffer_t& v_buffer);

// Interleaves the given positions with one colour.
v_buffer_t buffer_from_samples(const std::vector<glm::vec3>& positions, const glm::vec3& color);
