#include "vertex_buffer.hpp"

#include <algorithm>
#include <cassert>
#include <limits>

aabb_t compute_bounding_box(const v_buffer_t& v_buffer) {
    assert(v_buffer.size() % VERTEX_FLOATS == 0);

    const float inf = std::numeric_limits<float>::infinity();
    aabb_t bb = {inf, -inf, inf, -inf, inf, -inf};

    for (std::size_t i = 0; i + VERTEX_FLOATS <= v_buffer.size(); i += VERTEX_FLOATS) {
        bb.x_min = std::min(bb.x_min, v_buffer[i + 0]);
        bb.x_max = std::max(bb.x_max, v_buffer[i + 0]);
        bb.y_min = std::min(bb.y_min, v_buffer[i + 1]);
        bb.y_max = std::max(bb.y_max, v_buffer[i + 1]);
        bb.z_min = std::min(bb.z_min, v_buffer[i + 2]);
        bb.z_max = std::max(bb.z_max, v_buffer[i + 2]);
    }

    return bb;
}

v_buffer_t buffer_from_samples(const std::vector<glm::vec3>& positions, const glm::vec3& color) {
    v_buffer_t buffer;
    buffer.reserve(positions.size() * VERTEX_FLOATS);

    for (const glm::vec3& vertex : positions) {
        buffer.push_back(vertex.x);
        buffer.push_back(vertex.y);
        buffer.push_back(vertex.z);
        buffer.push_back(color.r);
        buffer.push_back(color.g);
        buffer.push_back(color.b);
    }

    return buffer;
}
