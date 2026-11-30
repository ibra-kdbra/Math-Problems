// Count the primes in a range [a, b] with a segmented sieve.
//
// Input:  pairs "a b" with 1 <= a <= b <= 10^12 and b - a <= 10^7, one pair per line, until end of input.
// Output: the number of primes p with a <= p <= b, one line per pair.
// Method: precompute the primes up to 10^6 (= sqrt(10^12)) once; for each range cross out, inside
//         [a, b] only, the multiples of every prime p <= sqrt(b), starting at max(p*p, first multiple
//         >= a). O((b - a) log log b + sqrt(b)) per range.
// Source: textbook algorithm; no external problem.

#include <algorithm>
#include <iostream>
#include <vector>

using namespace std;

const int LIMIT = 1000000;  // primes up to sqrt(10^12)

// Function to precompute the primes up to LIMIT.
vector<long long> sieve() {
  // Set all numbers to 1, indicating that they are prime by default.
  vector<char> p(LIMIT + 1, 1);
  vector<long long> primes;

  // Iterate over all the numbers from 2 to LIMIT, inclusive.
  for (long long i = 2; i <= LIMIT; i++) {
    // If the current number is prime, then mark all of its multiples as non-prime.
    if (p[i]) {
      primes.push_back(i);
      for (long long j = i * i; j <= LIMIT; j += i) {
        p[j] = 0;
      }
    }
  }
  return primes;
}

// Function to count the number of primes in the range [a, b], inclusive.
long long segmented_sieve(long long a, long long b, const vector<long long>& primes) {
  // One entry per number in [a, b], set to 1 (prime) by default.
  vector<char> pp(b - a + 1, 1);

  // Iterate over all the primes up to the square root of b.
  for (long long p : primes) {
    if (p * p > b) {
      break;
    }
    // Cross out the multiples of p inside [a, b], but never p itself.
    for (long long j = max(p * p, (a + p - 1) / p * p); j <= b; j += p) {
      pp[j - a] = 0;
    }
  }

  // 1 is not a prime.
  if (a == 1) {
    pp[0] = 0;
  }

  // Count the number of prime numbers in the range [a, b].
  long long res = 0;
  for (char isPrime : pp) {
    res += isPrime;
  }

  // Return the count of prime numbers in the range [a, b].
  return res;
}

int main() {
  // Precompute the primes up to 10^6 once, not once per range.
  const vector<long long> primes = sieve();

  long long a, b;
  while (cin >> a >> b) {
    if (a < 1 || b < a || b > 1000000000000LL || b - a > 10000000) {
      cout << "each range must satisfy 1 <= a <= b <= 10^12 and b - a <= 10^7" << endl;
      continue;
    }
    cout << segmented_sieve(a, b, primes) << endl;
  }
  return 0;
}
