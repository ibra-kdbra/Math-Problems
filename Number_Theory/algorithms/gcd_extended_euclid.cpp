// Extended Euclidean algorithm: gcd(a, b) and Bezout coefficients x, y with a*x + b*y = gcd(a, b).
//
// Input:  two integers "a b" (|a|, |b| < 2^62).
// Output: three lines: gcd(a, b) (>= 0), x and y.
// Method: recursion on (b, a mod b), back-substituting the coefficients. O(log min(|a|, |b|)).
// Source: textbook algorithm; no external problem.

#include <iostream>

// Import all of the names from the `std` namespace into the current scope. This means that you can use functions and classes from the `std` namespace without having to prefix them with `std::`.
using namespace std;

// extended euclid algorithm which is application of DIOPHANTINE equation

class triplet {
public:
    long long x;
    long long y;
    long long gcd;
};

triplet extendedEuclid(long long a, long long b) {
  // If b is 0, then the GCD is a and the coefficients x and y are 1 and 0, respectively.
  if (b == 0) {
    triplet ans;
    ans.gcd = a;
    ans.x = 1;
    ans.y = 0;
    return ans;
  }

  // Recursively compute the extended Euclidean algorithm for b and a % b.
  triplet smallans = extendedEuclid(b, a % b);

  // Update the coefficients x and y using the following formula:
  // x = smallans.y,
  // y = smallans.x - smallans.y * (a / b)

  triplet ans;
  ans.gcd = smallans.gcd;
  ans.x = smallans.y;
  ans.y = smallans.x - smallans.y * (a / b);
  return ans;
}

int main() {
  // Read the two integers a and b.
  long long a, b;
  if (!(cin >> a >> b)) {
    return 1;
  }

  // Compute the GCD of a and b, as well as the coefficients x and y.
  triplet ans = extendedEuclid(a, b);

  // With negative inputs the recursion can end on a negative gcd; negating all three values keeps
  // a*x + b*y = gcd true and makes the gcd non-negative.
  if (ans.gcd < 0) {
    ans.gcd = -ans.gcd;
    ans.x = -ans.x;
    ans.y = -ans.y;
  }

  // Print the GCD.
  cout << ans.gcd << endl;

  // Print the coefficients x and y.
  cout << ans.x << endl;
  cout << ans.y << endl;

  return 0;
}
