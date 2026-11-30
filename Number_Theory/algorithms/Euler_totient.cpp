/*  Euler's totient phi(i) for every i in [1, n] with a sieve.

Input:  one integer n (1 <= n <= 10^7).
Output: one line "EULER TOTIENT PHI VALUE FOR i IS phi(i)" for each i = 1..n, then an empty line.
Method: start from phi(i) = i; for every prime p, multiply phi of each multiple of p by (1 - 1/p).
        O(n log log n) time, O(n) memory.
Source: textbook algorithm; no external problem.

The purpose of each section of code, including initializing the array,
calculating Euler's Totient Phi values using the Sieve of Eratosthenes algorithm,
and printing the values. */

#include <iostream>
#include <vector>

// Import all of the names from the `std` namespace into the current scope. This means that you can use functions and classes from the `std` namespace without having to prefix them with `std::`.
using namespace std;

// Define a macro `ll` to expand to `long long int`. This macro is useful for defining variables that need to store large integer values.
#define ll long long int

// Function to calculate Euler's Totient Phi values using the Sieve of Eratosthenes algorithm
void eulerSeive(ll n)
{
    /* Initialize the array with numbers from 0 to n. It lives on the heap: n can be millions,
       far more than fits in a stack array. */
    vector<ll> a(n + 1);
    for (ll i = 0; i <= n; i++) {
        a[i] = i;
    }

    /* Calculate the Euler's Totient Phi values */
    for (ll i = 2; i <= n; i++) {
        if (a[i] == i) {
            /* If a[i] is prime, then mark it as such and update its Phi value */
            a[i] = i - 1;

            /* Mark multiples of i as non-prime and update their Phi values */
            for (ll j = 2 * i; j <= n; j += i) {
                a[j] = (a[j] * (i - 1)) / i;
            }
        }
        /* Otherwise a[i] is not prime, and its Phi value has already been updated */
    }

    /* Print the Euler's Totient Phi values for each number from 1 to n */
    for (ll i = 1; i <= n; i++) {
        cout << "EULER TOTIENT PHI VALUE FOR " << i << " IS " << a[i] << '\n';
    }

    cout << endl;
}

int main() {
    /* Read n, the largest number whose Phi value is printed */
    ll n;
    if (!(cin >> n) || n < 1 || n > 10000000) {
        cerr << "n must be an integer between 1 and 10^7" << endl;
        return 1;
    }

    /* Call the eulerSeive function to calculate and print Euler's Totient Phi values */
    eulerSeive(n);

    return 0;
}
