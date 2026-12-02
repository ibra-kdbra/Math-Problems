// SPDX-License-Identifier: MIT
#include "dct.hpp"

#include <cmath>

namespace jpegcodec {
namespace {

// The 1-D DCT-II basis scaled to be orthonormal:
//   B[k][n] = C(k)/2 * cos((2n + 1) k pi / 16).
// Its rows have unit length and are mutually orthogonal, so B^-1 = B^T. The
// 2-D FDCT of T.81 factorises as F = B f B^T (the 1/4 C(u) C(v) factor is the
// product of the two C(k)/2 row scales) and the IDCT is f = B^T F B. Applying
// the 1-D transform to the rows and then to the columns costs 2 x 8 x 64
// multiply-adds per block instead of 64 x 64 for the direct double sum.
struct CosineBasis {
    float b[8][8];
    CosineBasis() {
        const double pi = std::acos(-1.0);
        for (int k = 0; k < 8; ++k) {
            const double scale = (k == 0 ? std::sqrt(0.5) : 1.0) / 2.0;
            for (int n = 0; n < 8; ++n) b[k][n] = static_cast<float>(scale * std::cos((2 * n + 1) * k * pi / 16.0));
        }
    }
};

const CosineBasis& basis() {
    static const CosineBasis instance;
    return instance;
}

}  // namespace

void forward_dct_8x8(const float samples[64], float coefficients[64]) {
    const auto& b = basis().b;
    float rows[64];
    // Transform each row: rows[y][u] = sum_x B[u][x] f[y][x].
    for (int y = 0; y < 8; ++y) {
        for (int u = 0; u < 8; ++u) {
            float sum = 0.0f;
            for (int x = 0; x < 8; ++x) sum += b[u][x] * samples[y * 8 + x];
            rows[y * 8 + u] = sum;
        }
    }
    // Then each column: F[v][u] = sum_y B[v][y] rows[y][u].
    for (int v = 0; v < 8; ++v) {
        for (int u = 0; u < 8; ++u) {
            float sum = 0.0f;
            for (int y = 0; y < 8; ++y) sum += b[v][y] * rows[y * 8 + u];
            coefficients[v * 8 + u] = sum;
        }
    }
}

void inverse_dct_8x8(const float coefficients[64], float samples[64]) {
    const auto& b = basis().b;
    float rows[64];
    // Undo the horizontal transform: rows[v][x] = sum_u B[u][x] F[v][u].
    for (int v = 0; v < 8; ++v) {
        for (int x = 0; x < 8; ++x) {
            float sum = 0.0f;
            for (int u = 0; u < 8; ++u) sum += b[u][x] * coefficients[v * 8 + u];
            rows[v * 8 + x] = sum;
        }
    }
    // Then the vertical one: f[y][x] = sum_v B[v][y] rows[v][x].
    for (int y = 0; y < 8; ++y) {
        for (int x = 0; x < 8; ++x) {
            float sum = 0.0f;
            for (int v = 0; v < 8; ++v) sum += b[v][y] * rows[v * 8 + x];
            samples[y * 8 + x] = sum;
        }
    }
}

}  // namespace jpegcodec
