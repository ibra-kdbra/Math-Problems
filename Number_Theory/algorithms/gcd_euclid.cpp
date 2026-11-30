// Greatest common divisor by the Euclidean algorithm.
//
// Input:  pairs of integers "a b" (any sign, 64-bit), one pair per line, until end of input.
// Output: gcd(a, b) for each pair, always >= 0; gcd(0, 0) = 0.
// Method: gcd(a, b) = gcd(b, a mod b), applied to |a| and |b|. O(log min(|a|, |b|)) steps.
// Source: textbook algorithm (Euclid, Elements VII.2); no external problem.

#include <cstdint>
#include <iostream>

using namespace std;

// Works on the magnitudes as unsigned 64-bit values, so negative inputs (including the most
// negative long long, whose magnitude does not fit in a long long) cannot loop or overflow.
uint64_t gcd(long long a, long long b) {
  uint64_t x = a < 0 ? 0 - static_cast<uint64_t>(a) : static_cast<uint64_t>(a);
  uint64_t y = b < 0 ? 0 - static_cast<uint64_t>(b) : static_cast<uint64_t>(b);

  // Replace (x, y) by (y, x mod y) until y is 0; x is then the greatest common divisor.
  while (y != 0) {
    uint64_t r = x % y;
    x = y;
    y = r;
  }
  return x;

  /*
  The C++17 standard library also provides std::gcd in <numeric>.
  */
}

int main() {
  long long a, b;
  while (cin >> a >> b) {
    cout << gcd(a, b) << '\n';
  }
  return 0;
}
