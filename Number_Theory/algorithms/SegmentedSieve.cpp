// Primes in a range [l, r] with a segmented sieve.
//
// Input:  t, then t lines "l r" with 1 <= l <= r <= 10^10 and r - l <= 10^6.
// Output: the primes p with l <= p <= r, one per line.
// Method: sieve the primes up to sqrt(r) once, then cross out their multiples inside [l, r] only.
//         O((r - l) log log r + sqrt(r)) per range, O(r - l) memory.
// Source: textbook algorithm. problems/SPOJ_Prime1.cpp solves SPOJ PRIME1 with the same method.

#include <algorithm>
#include <iostream>
#include <vector>

// Use the standard C++ namespace.
using namespace std;

// Create a macro for the long long int type.
#define ll long long int

// Create a macro for the maximum value to check for primality.
#define MAX 100001

// Function to return a vector containing all the prime numbers less than MAX.
vector<int> Seive() {

    // Create an array to store whether or not each number is prime.
    vector<char> isprime(MAX, true);

    // Iterate over all the prime numbers less than or equal to the square root of MAX.
    for (int i = 2; i * i < MAX; i++) {
        // If the current number is prime, then mark all of its multiples as non-prime.
        if (isprime[i]) {
            for (int j = i * i; j < MAX; j += i) {
                isprime[j] = false;
            }
        }
    }

    // Create a new vector to store the prime numbers.
    vector<int> primes;

    // Add the first prime number, 2, to the vector.
    primes.push_back(2);

    // Iterate over all the odd numbers less than MAX and add any prime numbers to the vector.
    for (int i = 3; i < MAX; i += 2) {
        if (isprime[i]) {
            primes.push_back(i);
        }
    }

    // Return the vector containing all the prime numbers less than MAX.
    return primes;
}

// Function to print all the prime numbers between l and r, inclusive.
void printPrimes(ll l, ll r, const vector<int>& primes) {

    // Create an array to store whether or not each number in the range [l, r] is prime.
    vector<char> isprime(r - l + 1, true);

    // Iterate over all the prime numbers in the vector, up to and including the largest prime number that is less than or equal to the square root of r.
    for (size_t i = 0; i < primes.size() && (ll)primes[i] * primes[i] <= r; i++) {
        // Get the current prime number from the vector.
        ll currprime = primes[i];

        // The first multiple of the prime to cross out: the smallest multiple that is >= l, but never
        // below p*p, so that the prime itself (and smaller multiples, which have a smaller prime
        // factor) is not crossed out.
        ll base = max(currprime * currprime, (l + currprime - 1) / currprime * currprime);

        // Mark all multiples of the current prime number in the range [l, r] as non-prime.
        for (ll j = base; j <= r; j += currprime) {
            isprime[j - l] = false;
        }
    }

    // 1 is not a prime.
    if (l == 1) {
        isprime[0] = false;
    }

    // Print all the prime numbers in the range [l, r] that are still marked as prime in the isprime array.
    for (ll i = 0; i <= r - l; i++) {
        if (isprime[i]) {
            cout << i + l << '\n';
        }
    }
}
// Main function.
int main() {
    // Disable synchronization with stdio to improve performance.
    ios_base::sync_with_stdio(false);

    // Disable tieing cin and cout to streams to improve performance.
    cin.tie(NULL);
    cout.tie(NULL);

    // Create a vector to store the prime numbers.
    const vector<int> primes = Seive();

    // Get the number of test cases.
    int t;
    if (!(cin >> t)) {
        return 1;
    }

    // Process each test case.
    while (t--) {
        // Get the lower and upper bounds for the range of prime numbers to print.
        ll l, r;
        if (!(cin >> l >> r)) {
            return 1;
        }
        if (l < 1 || r < l || r - l > 1000000 || r > 10000000000LL) {
            cerr << "each range must satisfy 1 <= l <= r <= 10^10 and r - l <= 10^6" << endl;
            return 1;
        }

        // Print all the prime numbers in the range [l, r].
        printPrimes(l, r, primes);
    }

    // Return 0 to indicate successful execution of the program.
    return 0;
}
