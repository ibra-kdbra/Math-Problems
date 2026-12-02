// Modular exponentiation: a^b mod c by square-and-multiply.
//
// Input:  triples "a b c" with a any 64-bit integer, 0 <= b < 2^63 and 1 <= c <= 4294967295, one per
//         line, until end of input.
// Output: a^b mod c, in [0, c). By convention a^0 = 1, so 0^0 mod c = 1 mod c.
// Method: write b in binary; square the base for each bit and multiply it into the result where the
//         bit is 1. O(log b) multiplications, each reduced mod c.
// Source: textbook algorithm; no external problem.

#include <cstdint>
#include <iostream>

// Use the standard C++ namespace.
using namespace std;

// Macro to define the long long int type
#define ll long long int

// Calculates the modular exponentiation of a to the power of b modulo c.
ll modExpo(ll a, ll b, ll c) {
  // Reduce a into [0, c) first: this keeps every product below c^2 <= 2^64 (no overflow) and makes
  // negative bases work.
  uint64_t base = static_cast<uint64_t>((a % c + c) % c);
  const uint64_t mod = static_cast<uint64_t>(c);

  // a^0 = 1 for every a (including 0), reduced mod c so that the result is 0 when c is 1.
  uint64_t ans = 1 % mod;

  // Square-and-multiply over the bits of b, from the lowest bit up.
  while (b > 0) {
    // If the current bit of b is 1, multiply the matching power of a into the answer.
    if (b & 1) {
      ans = ans * base % mod;
    }
    // a^(2^k) -> a^(2^(k+1))
    base = base * base % mod;
    b >>= 1;
  }

  // Return the modular exponentiation.
  return static_cast<ll>(ans);
}

int main() {
  // Get the input.
  ll a, b, c;
  while (cin >> a >> b >> c) {
    if (b < 0 || c < 1 || c > 4294967295LL) {
      cout << "need b >= 0 and 1 <= c <= 4294967295" << endl;
      continue;
    }

    // Calculate the modular exponentiation and print it.
    cout << modExpo(a, b, c) << endl;
  }

  // Return 0 to indicate successful execution of the program.
  return 0;
}
