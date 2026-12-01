// PerlinNoise.hpp - the classic single-header Perlin noise API, provided by perlin_noise.hpp.
//
// SPDX-License-Identifier: MIT
//
//     #include "PerlinNoise.hpp"
//     const gnoise::PerlinNoise perlin{123456u};
//     double v = perlin.octave2D_01(0.5, 0.8, 4);     // fBm clamped and remapped to [0, 1]
//
// gnoise::PerlinNoise is gnoise::Perlin<double> and gnoise::BasicPerlinNoise<Float> is
// gnoise::Perlin<Float>; both offer noise1D/2D/3D, their _01 variants, octave1D/2D/3D with the
// _11 and _01 variants, normalizedOctave1D/2D/3D(_01), reseed, serialize and deserialize next to
// the native names (noise, fbm, to_hex, ...). The header is a forwarding header: nothing else is
// defined here.

#pragma once

#include "perlin_noise.hpp"
