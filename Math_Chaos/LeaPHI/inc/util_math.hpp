#pragma once

#include <glm/glm.hpp>

#include <limits>

inline bool all_close(float a, float b) {
    float epsilon = std::numeric_limits<float>::epsilon();
    return a <= (b+epsilon) && a >= (b-epsilon);
}
inline bool all_close(const glm::vec3& a, const glm::vec3& b) {
    return all_close(a.x, b.x) && all_close(a.y, b.y) && all_close(a.z, b.z);
}
