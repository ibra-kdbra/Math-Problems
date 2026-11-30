// Count the primes in [1, n] with the sieve of Eratosthenes.
//
// Input:  one integer n (0 <= n <= 10^8).
// Output: pi(n), the number of primes <= n.
// Method: cross out the multiples of each prime p, starting at p*p. O(n log log n) time, O(n) memory.
// Source: textbook algorithm; no external problem.

#include <iostream>
#include <vector>

// Use the standard C++ namespace.
using namespace std;

// Find primes in [1, N] using extra space with time complexity O(N log (log (N)))
int seive(int n) {
  // There are no primes below 2 (this also keeps the indices below in range).
  if (n < 2) {
    return 0;
  }

  // One entry per number in [0, N], all marked as prime by default. A vector, because N can be far
  // larger than an array on the stack can hold.
  vector<char> a(n + 1, true);

  // Mark 0 and 1 as non-prime.
  a[0] = a[1] = false;

  // Iterate over all the numbers from 2 to the square root of N, inclusive.
  for (long long i = 2; i * i <= n; i++) {
    // If the current number is prime, then mark all of its multiples as non-prime.
    if (a[i] == true) {
      for (long long j = i * i; j <= n; j += i) {
        a[j] = false;
      }
    }
  }

  // Count the number of prime numbers in the range [1, N].
  int count = 0;
  for (int i = 2; i <= n; i++) {
    if (a[i] == true) {
      count++;
    }
  }

  // Return the count of prime numbers in the range [1, N].
  return count;
}

int main() {
  // Declare variables.
  int n, count;

  // Get the input.
  if (!(cin >> n) || n > 100000000) {
    cerr << "n must be an integer <= 10^8" << endl;
    return 1;
  }

  // Count the number of prime numbers in the range [1, N].
  count = seive(n);

  // Print the output.
  cout << count << endl;

  // Return 0 to indicate successful execution of the program.
  return 0;
}
