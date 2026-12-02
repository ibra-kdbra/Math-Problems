// SPDX-License-Identifier: MIT
//
// The 8x8 two-dimensional discrete cosine transform of T.81 section A.3.3.
#pragma once

namespace jpegcodec {

// Forward DCT (FDCT):
//   F(v,u) = 1/4 C(u) C(v) sum_{y=0..7} sum_{x=0..7} f(y,x) cos((2x+1)u pi/16) cos((2y+1)v pi/16)
// with C(0) = 1/sqrt(2) and C(k) = 1 otherwise. Both arrays are row-major,
// index 8 * row + column; for F the row is the vertical frequency v.
void forward_dct_8x8(const float samples[64], float coefficients[64]);

// Inverse DCT (IDCT), the exact inverse of the transform above:
//   f(y,x) = 1/4 sum_{v} sum_{u} C(u) C(v) F(v,u) cos((2x+1)u pi/16) cos((2y+1)v pi/16)
void inverse_dct_8x8(const float coefficients[64], float samples[64]);

}  // namespace jpegcodec
