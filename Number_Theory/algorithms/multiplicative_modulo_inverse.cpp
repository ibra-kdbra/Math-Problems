// Modular multiplicative inverse with the extended Euclidean algorithm.
//
// Input:  pairs "a m" (a any 64-bit integer, 1 <= m < 2^62), one pair per line, until end of input.
// Output: "MULTIPLICATIVE MODULO INVERSE x" with 0 <= x < m and a*x = 1 (mod m), or
//         "NO MULTIPLICATIVE MODULO INVERSE: gcd(a, m) = g" when gcd(a, m) = g != 1.
// Method: the extended Euclidean algorithm finds x, y with a*x + m*y = gcd(a, m); when the gcd is 1,
//         a*x = 1 (mod m). O(log m). Unlike Inverse_from_fermat.cpp it needs no factorisation of m.
// Source: textbook algorithm; no external problem.

#include <iostream>

// Use the standard C++ namespace.
using namespace std;

// Extended Euclidean algorithm which is application of DIOPHANTINE equation

// Class to represent a triplet of integers
class triplet {
public:
  long long x;
  long long y;
  long long gcd;
};

// Extended Euclidean algorithm to find the greatest common divisor of two numbers and the coefficients of Bézout's identity
triplet extendedEuclid(long long a, long long b) {
  // If b is 0, then the greatest common divisor of a and b is a, and the coefficients of Bézout's identity are 1 and 0
  if (b == 0) {
    triplet ans;
    ans.gcd = a;
    ans.x = 1;
    ans.y = 0;
    return ans;
  }

  // Recursive call to find the greatest common divisor of b and a % b
  triplet smallans = extendedEuclid(b, a % b);

  // Use the following formula to calculate the coefficients of Bézout's identity for a and b, given the coefficients for b and a % b
  triplet ans;
  ans.gcd = smallans.gcd;
  ans.x = smallans.y;
  ans.y = smallans.x - smallans.y * (a / b);

  return ans;
}

// Function to find the multiplicative modular inverse of a modulo m (m >= 1).
// Returns false, with g set to gcd(a, m), when the inverse does not exist.
bool mminverse(long long a, long long m, long long& x, long long& g) {
  // Reduce a into [0, m) first, so negative inputs work and the coefficients stay small.
  a = (a % m + m) % m;

  // Call the extended Euclidean algorithm to find the coefficients of Bézout's identity for a and m
  triplet ans = extendedEuclid(a, m);
  g = ans.gcd;

  // a has an inverse modulo m only when a and m are coprime
  if (g != 1) {
    return false;
  }

  // The multiplicative modular inverse of a modulo m is the coefficient of x in Bézout's identity,
  // which can be negative: bring it into [0, m).
  x = (ans.x % m + m) % m;
  return true;
}

int main() {
  // Get the input
  long long a, m;
  while (cin >> a >> m) {
    if (m < 1 || m >= (1LL << 62)) {
      cout << "THE MODULUS MUST BE BETWEEN 1 AND 2^62 - 1" << endl;
      continue;
    }

    // Find the multiplicative modular inverse of a modulo m and print it
    long long x, g;
    if (mminverse(a, m, x, g)) {
      cout << "MULTIPLICATIVE MODULO INVERSE " << x << endl;
    } else {
      cout << "NO MULTIPLICATIVE MODULO INVERSE: gcd(" << a << ", " << m << ") = " << g << endl;
    }
  }

  return 0;
}
