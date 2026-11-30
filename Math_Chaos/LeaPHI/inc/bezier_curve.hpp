#pragma once

// Bezier curves (no OpenGL needed).

#include <glm/glm.hpp>

#include <vector>

constexpr unsigned N_CURVE_SAMPLES = 16;

typedef std::vector<glm::vec3> control_points_t;
typedef std::vector<glm::vec3> samples_t;

// Point of the Bezier curve with the given control points at parameter u in [0, 1],
// evaluated with de Casteljau's algorithm.
glm::vec3 de_casteljau(const control_points_t& points, float u);

class Bezier_Curve {
    public:
        Bezier_Curve(control_points_t points = control_points_t());

        void add(glm::vec3 point);

        // n_samples (at least 2) points at evenly spaced parameters 0 .. p_limit.
        samples_t sample(float p_limit=1.0f, unsigned n_samples=N_CURVE_SAMPLES) const;

    private:
        control_points_t m_points;
};
