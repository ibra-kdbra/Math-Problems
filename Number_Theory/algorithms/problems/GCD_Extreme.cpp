/* SPOJ GCDEX - GCD Extreme: https://www.spoj.com/problems/GCDEX/

Input:  values N (1 < N < 1000001), one per line; a line with 0 ends the input.
Output: G(N) = sum of gcd(i, j) over all pairs 1 <= i < j <= N, one line per N.
Method: sum_{i<j} gcd(i, j) = sum_j sum_{d | j, d < j} d * phi(j / d), because exactly phi(j / d) of
        the i < j have gcd(i, j) = d. Euler's phi comes from a sieve; the inner sums are spread over
        the multiples of each d and then accumulated into prefix sums. O(N log N) precomputation,
        O(1) per query.

The purpose of each section of code, including the calculation of Euler's Totient Phi
values using the Sieve of Eratosthenes and
the main loop that reads input and prints the corresponding Euler's Totient Phi values. */


#include <iostream>
#include <vector>
using namespace std;

#define ll long long int

const ll N = 1000001;      // largest N in the problem
vector<ll> sumphi(N + 1);  // sumphi[n] = G(n) after eulerSeive(N)

// Function to calculate Euler's Totient Phi values using the Sieve of Eratosthenes
void eulerSeive(ll n)
{
    // phi values on the heap: n + 1 long longs (8 MB) do not fit safely on the stack
    vector<ll> a(n + 1);
    for(ll i=0;i<=n;i++)
    {
        a[i]=i;
    }
    for(ll i=2;i<=n;i++)
    {
        if(a[i]==i)
        {
            a[i]=i-1;
            for(ll j=2*i;j<=n;j+=i)
            {
                a[j]=(a[j]*(i-1))/i;
            }
        }
    }

    /*for(ll i=1;i<=n;i++)
    cout<<"EULER TOTIENT PHI VALUE FOR "<<i<<" IS "<<a[i]<<endl;
    cout<<endl;*/

    for(ll i=1;i<n;i++)
    {
        for(ll j=2*i;j<=n;j+=i)
        {
            sumphi[j]+=(i*a[j/i]);
        }
    }

    for(ll i=1;i<=n;i++)
        sumphi[i]+=sumphi[i-1];
}

int main() {
    ios_base::sync_with_stdio(false);
    cin.tie(NULL);
    cout.tie(NULL);

    ll n;
    eulerSeive(N); // Calculate Euler's Totient Phi values using the Sieve of Eratosthenes

    while(cin>>n && n!=0) // Read the value of n; 0 (or the end of the input) stops
    {
        if(n<1 || n>N)
        {
            cout<<"N must be between 1 and "<<N<<endl;
            continue;
        }
        cout<<sumphi[n]<<'\n'; // Print G(n)
    }
}
