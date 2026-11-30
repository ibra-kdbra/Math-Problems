/* HackerEarth "Innocent Swaps and His Emotions" (Math > Combinatorics > Basics of combinatorics):
https://www.hackerearth.com/practice/math/combinatorics/basics-of-combinatorics/practice-problems/algorithm/innocent-swaps-and-his-emotions-1/

Over N days, K are happy days and each happy day can be spent in one of two ways.
Input:  T, then T lines "N K" (0 <= K <= N <= 10^6).
Output: the number of arrangements, C(N, K) * 2^K mod 10^9 + 7, one line per test case.
Method: factorials are precomputed; 1 / (K! (N-K)!) uses Fermat's little theorem, x^(p-2) = x^-1
        (mod p) for the prime p = 10^9 + 7. O(10^6) precomputation, O(log p) per test case. */

#include <iostream>
#include <vector>
using namespace std;

#define ll long long int
const ll m = 1000000007;     // a prime modulus
const ll mod = m - 2;        // exponent that turns x^mod into the inverse of x (Fermat)
const int MAXN = 1000000;

vector<ll> f(MAXN + 1);

// Function to calculate factorial values
void fact()
{
    f[0]=1;
    for(int i=1;i<=MAXN;i++)
    {
        f[i]=(i%m)*(f[i-1]%m)%m;
    }
}

// Function to calculate modular exponentiation: a^b mod c
ll modExpo(ll a, ll b,ll c)
{
    if(b==0)
        return 1%c;   // a^0 = 1, also for a = 0

    if(b%2==0)
    {
        ll smallans=modExpo(a,b/2,c);
        return (smallans * smallans)%c;
    }
    else
    {
        ll smallans=modExpo(a,b-1,c);
        return (smallans * (a%c))%c;
    }
}

int main()
{
ios_base::sync_with_stdio(false);
cin.tie(NULL);
cout.tie(NULL);

    fact(); // Calculate factorial values

ll t,n,k,x,y,z,p;
    cin>>t; // Read the number of test cases
    while(t-- && cin>>n>>k) // Read the values of n and k
    {
        if(n<0 || n>MAXN || k<0)
        {
            cout<<"need 0 <= K and 0 <= N <= "<<MAXN<<'\n';
            continue;
        }
        if(k>n)
        {
            cout<<0<<'\n';   // more happy days than days: no arrangement
            continue;
        }
        p=modExpo(2,k,m); // Calculate 2^k modulo m
        x=f[n]; // Get the factorial of n
        y=modExpo(f[n-k],mod,m); // Calculate 1 / (n-k)! modulo m
        z=modExpo(f[k],mod,m); // Calculate 1 / k! modulo m
        ll ans;
        ans=(x%m*y%m*z%m*p%m)%m; // Calculate the final answer
        cout<<ans<<'\n'; // Print the answer
    }
}
