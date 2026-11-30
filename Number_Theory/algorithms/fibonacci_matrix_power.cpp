// Fibonacci numbers by 2x2 matrix exponentiation.
#include <iostream>

#include "matrix_multiply.hpp"

using number_theory::Matrix2x2;
using number_theory::multiply_2x2;

long long fibonacci(long long n) {
  Matrix2x2 result{{{{1, 0}}, {{0, 1}}}};
  Matrix2x2 base{{{{1, 1}}, {{1, 0}}}};

  while (n > 0) {
    if (n & 1) {
      result = multiply_2x2(result, base);
    }
    base = multiply_2x2(base, base);
    n >>= 1;
  }
  return result[0][1];
}

int main() {
  long long n;
  if (!(std::cin >> n) || n < 0) {
    std::cerr << "enter a non-negative Fibonacci index\n";
    return 1;
  }
  std::cout << fibonacci(n) << '\n';
  return 0;
}
