#pragma once

// Leaf outline and growth model (no OpenGL needed).

#include "bezier_curve.hpp"

struct sampled_leaf_t {
    samples_t stem;
    samples_t vein;
    samples_t u_margin;
    samples_t l_margin;
};

// Midrib ("vein") of a leaf: a cubic Bezier curve evaluated up to parameter g.
// f in [-1, 1] bends the vein, size_factor is the size of the fully grown leaf.
samples_t build_vein_samples(float f, float g, float size_factor);

// Upper half of the leaf margin: a cubic Bezier curve whose control points move
// with the growth stage g in [0, 1].
samples_t build_upper_margin_samples(float g, float x_size, float y_size);

// Stem, vein and both margins of a leaf at growth stage g > 0. For g > 1 the
// leaf keeps the shape it has at g = 1 and grows as if size_factor were
// size_factor + g - 1, i.e. it is scaled by (size_factor + g - 1) / size_factor.
sampled_leaf_t build_sampled_leaf(float f, float g, float size_factor);

// Closed outline from the upper and lower margin, which share their end points:
// the upper margin forwards, then the lower margin backwards, without repeating
// the shared points (2n - 2 points for two margins of n points).
samples_t merge_margins(const samples_t& u_margin, const samples_t& l_margin);

// Growth stage of leaf number `index` at `time`: log10(growth_rate * age + 1),
// where leaf i sprouts at time i * spawn_rate. The decadic logarithm makes leaves
// grow ever slower as they get bigger. Negative before the leaf sprouts.
float growth_stage(float time, int index, float growth_rate, float spawn_rate);
