// Modular multiplicative inverse from Fermat's little theorem (and Euler's theorem).
//
// Input:  pairs "a m" (a any 64-bit integer, 2 <= m <= 4294967295), one pair per line, until end of input.
// Output: "Modular multiplicative inverse is x" with 0 <= x < m and a*x = 1 (mod m),
//         or "Inverse doesn't exist" when gcd(a, m) != 1.
// Method: for prime m, a^(m-1) = 1 (mod m), so a^-1 = a^(m-2) (mod m). For composite m the same
//         argument with Euler's theorem gives a^-1 = a^(phi(m)-1) (mod m). The power is computed by
//         square-and-multiply in O(log m); primality and phi(m) by trial division in O(sqrt m).
// Source: textbook algorithm; no external problem. (An earlier version of this file followed the
//         GeeksforGeeks example "Modular multiplicative inverse"; it has been rewritten.)

#include <cstdint>
#include <iostream>
#include <numeric>

using namespace std;

// x^e mod m. All operands are below m <= 2^32 - 1, so every product fits in 64 unsigned bits.
uint64_t power(uint64_t x, uint64_t e, uint64_t m) {
  uint64_t result = 1 % m;
  x %= m;
  while (e > 0) {
    if (e & 1) {
      result = result * x % m;
    }
    x = x * x % m;
    e >>= 1;
  }
  return result;
}

// Euler's totient by trial division; phi(m) = m - 1 exactly when m is prime.
uint64_t totient(uint64_t m) {
  uint64_t result = m;
  for (uint64_t p = 2; p * p <= m; p++) {
    if (m % p == 0) {
      while (m % p == 0) {
        m /= p;
      }
      result -= result / p;
    }
  }
  if (m > 1) {
    result -= result / m;
  }
  return result;
}

void modInverse(long long a, uint64_t m) {
  // Reduce a into [0, m) first, so negative and very large values work.
  const uint64_t r = static_cast<uint64_t>((a % static_cast<long long>(m) + static_cast<long long>(m)) %
                                           static_cast<long long>(m));

  // An inverse exists only when a and m are coprime.
  if (gcd(r, m) != 1) {
    cout << "Inverse doesn't exist" << endl;
    return;
  }

  const uint64_t phi = totient(m);  // m - 1 when m is prime (Fermat), otherwise Euler's phi(m)
  cout << "Modular multiplicative inverse is " << power(r, phi - 1, m) << endl;
}

int main() {
  long long a, m;
  while (cin >> a >> m) {
    if (m < 2 || m > 4294967295LL) {
      cout << "The modulus must be between 2 and 4294967295" << endl;
      continue;
    }
    modInverse(a, static_cast<uint64_t>(m));
  }
  return 0;
}
