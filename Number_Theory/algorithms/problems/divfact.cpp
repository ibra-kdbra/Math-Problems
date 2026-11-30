/* SPOJ DIVFACT - Divisors of factorial: https://www.spoj.com/problems/DIVFACT/

Input:  T, then T lines each with N (0 <= N <= 50000).
Output: the number of divisors of N!, modulo 10^9 + 7, one line per N.
Method: by Legendre's formula the prime p appears in N! with exponent e_p = sum_k floor(N / p^k);
        the number of divisors is the product of (e_p + 1) over the primes p <= N. One sieve up to
        the largest N, then O(pi(N) log N) per query.

The purpose of each section of code, including finding primes using the Sieve of Eratosthenes algorithm,
calculating the number of times a prime number occurs in a given number,
and calculating the product of factors of all primes in the range [1, n]. */

#include <algorithm>
#include <iostream>
#include <vector>
using namespace std;
#define ll long long int
const ll m = 1000000007;   // the modulus (a constant, not a macro named m)

// FIND PRIMES IN [1,N] USING EXTRA SPACE WITH TIME COMPLEXITY O(N LOG (LOG (N)))
vector<int> v;

void seive(ll n)
{
    if(n<2)
    {
        return;   // no primes below 2
    }

    // Initialize all elements as true (n + 1 entries: indices 0..n)
    vector<char> a(n+1, true);

    a[0]=a[1]=false; // 0 and 1 are not prime

    // Sieve of Eratosthenes algorithm to find primes
    for(ll i=2;i*i<=n;i++)
    {
        if(a[i])
        {
            // Mark all multiples of i as false
            for(ll j=i*i;j<=n;j+=i)
            {
                a[j]=false;
            }
        }
    }

    // Store the primes in the vector v
    for(ll i=2;i<=n;i++)
    {
        if(a[i])
        {
            v.push_back(i);
        }
    }
}

// Exponent of the prime p in n!, plus one: the number of choices for p's power in a divisor
ll factors(ll p,ll n)
{
    ll s=0;

    // Legendre's formula: add floor(n / p^k) for p^k <= n, with integer powers of p
    for(ll z=p; z<=n; z*=p)
    {
        s+=n/z;
        if(z>n/p)
        {
            break;   // the next power would exceed n (and could overflow)
        }
    }

    return s+1;
}

int main()
{
    ll t,n,k,x;
    cin>>t; // Read the number of test cases

    // Read all queries first, so that the primes are sieved once, up to the largest N
    vector<ll> queries;
    while(t-- > 0 && cin>>n)
    {
        if(n<0 || n>10000000)
        {
            cerr<<"N must be between 0 and 10^7"<<endl;
            return 1;
        }
        queries.push_back(n);
    }
    ll largest=0;
    for(ll q : queries)
    {
        largest=max(largest,q);
    }
    seive(largest);

    for(ll q : queries)
    {
        k=1; // Initialize the result

        // Calculate the product of factors of all primes in the range [1, n]
        for(size_t i=0;i<v.size() && v[i]<=q;i++)
        {
            x=factors(v[i],q);
            k=(k%m*x%m)%m;
        }

        cout<<k<<'\n'; // Print the result
    }

    return 0;
}
