#include "leaf_shape.hpp"

#include <cassert>
#include <cmath>

#include "util_math.hpp"

constexpr float PI = 3.14159265358979323846f;

constexpr float LEAF_ASPECT = 2.0f / 3.0f;
constexpr float LEAF_VARIANCE = 12.0f; // random-generation variance limiter {2...}
constexpr float VEIN_STEM_RATIO = 1.0f / (N_CURVE_SAMPLES - 1);

// Control point radii of the vein, relative to the leaf size.
constexpr float VEIN_C1_RADIUS_FACTOR = 0.4f;
constexpr float VEIN_C2_RADIUS_FACTOR = 0.4f;
constexpr float VEIN_C3_X_RADIUS_FACTOR = 0.2f;
constexpr float VEIN_C3_Y_RADIUS_FACTOR = 0.2f;
constexpr float D_MIN_FACTOR = 0.1f;
constexpr float D_MAX_FACTOR = 0.5f;
constexpr float E_MIN_FACTOR = 0.15f;
constexpr float E_MAX_FACTOR = 1.0f;
constexpr float MARGIN_C2_OFFSET_FACTOR = 0.6f;

samples_t build_vein_samples(float f, float g, float size_factor) {
    float a = f * (PI / LEAF_VARIANCE) + (PI / 2);
    float b = -a + PI;

    float c0_x = 0.0f;
    float c0_y = 0.0f;

    float c1_radius = VEIN_C1_RADIUS_FACTOR * size_factor;
    float c1_x = c1_radius * std::sin(a);
    float c1_y = c1_radius * std::cos(a);

    float c2_radius = VEIN_C2_RADIUS_FACTOR * size_factor;
    float c2_x = c2_radius * std::sin(b);
    float c2_y = c2_radius * std::cos(b);

    float c3_x_radius = VEIN_C3_X_RADIUS_FACTOR * size_factor;
    float c3_y_radius = VEIN_C3_Y_RADIUS_FACTOR * size_factor;
    float c3_x = c3_x_radius * std::sin(a) + c2_x;
    float c3_y = c3_y_radius * std::cos(a) + c2_y;

    Bezier_Curve vein;
    vein.add(glm::vec3(c0_x, c0_y, 0.0f));
    vein.add(glm::vec3(c1_x, c1_y, 0.0f));
    vein.add(glm::vec3(c2_x, c2_y, 0.0f));
    vein.add(glm::vec3(c3_x, c3_y, 0.0f));

    return vein.sample(g);
}
samples_t build_upper_margin_samples(float g, float x_size, float y_size) {
    float c0_x = 0.0f;
    float c0_y = 0.0f;

    float d_max = D_MAX_FACTOR * x_size;
    float d_min = D_MIN_FACTOR * x_size;
    float d = d_max - g * (d_max-d_min);
    float c1_x = d;
    float c1_y = y_size;

    float e_max = E_MAX_FACTOR * y_size;
    float e_min = E_MIN_FACTOR * y_size;
    float e = e_max - g * (e_max-e_min);
    float c2_offset = MARGIN_C2_OFFSET_FACTOR * x_size;
    float c2_x = c2_offset;
    float c2_y = e;

    float c3_x = x_size;
    float c3_y = 0.0f;

    Bezier_Curve upper_margin;
    upper_margin.add(glm::vec3(c0_x, c0_y, 0.0f));
    upper_margin.add(glm::vec3(c1_x, c1_y, 0.0f));
    upper_margin.add(glm::vec3(c2_x, c2_y, 0.0f));
    upper_margin.add(glm::vec3(c3_x, c3_y, 0.0f));

    return upper_margin.sample();
}

static void normalize_vein(samples_t& vein, float x_size) {
    float vein_size = vein.back().x;
    for (auto& s : vein) {
        s.x = s.x/vein_size * x_size;
    }
}
static void invert_samples_x(samples_t& samples) {
    for (auto& s : samples) {
        s.x = -s.x;
    }
}
static void invert_samples_y(samples_t& samples) {
    for (auto& s : samples) {
        s.y = -s.y;
    }
}
static void apply_vein_offset(const samples_t& vein, samples_t& margin) {
    assert(vein.size() == margin.size());

    for (std::size_t i = 0; i < margin.size(); ++i) {
        margin.at(i).y += vein.at(i).y;
    }
}

sampled_leaf_t build_sampled_leaf(float f, float g, float size_factor) {
    if (g > 1.0f) {
        size_factor += g - 1.0f;
        g = 1.0f;
    }

    float x_size = g * size_factor;
    float y_size = x_size * g * LEAF_ASPECT;

    samples_t vein_samples = build_vein_samples(f, g, size_factor);
    normalize_vein(vein_samples, x_size);

    std::size_t offset = std::size_t(std::ceil(vein_samples.size() * VEIN_STEM_RATIO));
    samples_t stem_samples(vein_samples.begin(), vein_samples.begin()+offset);
    invert_samples_x(stem_samples);
    invert_samples_y(stem_samples);

    samples_t u_margin_samples = build_upper_margin_samples(g, x_size, y_size);
    samples_t l_margin_samples = u_margin_samples;
    invert_samples_y(l_margin_samples);
    apply_vein_offset(vein_samples, u_margin_samples);
    apply_vein_offset(vein_samples, l_margin_samples);

    return {stem_samples, vein_samples, u_margin_samples, l_margin_samples};
}
samples_t merge_margins(const samples_t& u_margin, const samples_t& l_margin) {
    assert(all_close(u_margin.front(), l_margin.front()));
    assert(all_close(u_margin.back(), l_margin.back()));

    samples_t margin;

    for (std::size_t i = 0; i + 1 < u_margin.size(); ++i) {
        margin.push_back(u_margin.at(i));
    }
    for (std::size_t i = 0; i + 1 < l_margin.size(); ++i) {
        std::size_t last_i = l_margin.size() - 1;
        margin.push_back(l_margin.at(last_i - i));
    }

    return margin;
}

float growth_stage(float time, int index, float growth_rate, float spawn_rate) {
    float age = growth_rate * (time - index * spawn_rate);
    if (age < 0.0f) {
        return -1.0f;
    }
    return std::log10(age + 1.0f);
}
