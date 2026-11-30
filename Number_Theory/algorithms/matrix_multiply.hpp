#pragma once

#include <array>

namespace number_theory {

using Matrix2x2 = std::array<std::array<long long, 2>, 2>;

inline Matrix2x2 multiply_2x2(const Matrix2x2& a, const Matrix2x2& b) {
  Matrix2x2 result{};
  for (std::size_t row = 0; row < 2; ++row) {
    for (std::size_t col = 0; col < 2; ++col) {
      for (std::size_t inner = 0; inner < 2; ++inner) {
        result[row][col] += a[row][inner] * b[inner][col];
      }
    }
  }
  return result;
}

}  // namespace number_theory
