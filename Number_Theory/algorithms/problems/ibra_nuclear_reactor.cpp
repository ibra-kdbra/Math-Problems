/* "Nuclear reactor": the product of the numbers in [1, n] that are not multiples of a prime m,
modulo m.

Source: the original problem statement and link were not recorded with this solution; the
statement below is what the program computes.
Input:  T, then T lines "n m" with 0 <= n <= 10^18 and m a prime, 2 <= m <= 10^6.
Output: (product of all k in [1, n] with m not dividing k) mod m, one line per test case.
Method: the numbers not divisible by m come in floor(n / m) complete blocks 1..m-1 (shifted by
        multiples of m) and a final block 1..(n mod m). By Wilson's theorem (m-1)! = -1 (mod m), so
        the product is (-1)^floor(n/m) * (n mod m)! (mod m). O(m) per test case.

The purpose of each section of code, including calculating factorial values,
handling different cases based on the values of n and m, and printing the final result. */

#include<iostream>
#include<vector>
using namespace std;
#define ll long long int

ll m;
vector<ll> f;

// Function to calculate factorial values f[i] = i! mod m for i < m
void fact()
{
    f.assign(m, 0);
    f[0]=1%m;
    for(ll i=1;i<m;i++)
    {
        f[i]=(i%m)*(f[i-1]%m)%m;
    }
}

int main()
{
    ll t,n,x;

    cin>>t; // Read the number of test cases

    while(t-- && cin>>n>>m) // Read the values of n and m
    {
        if(n<0 || m<2 || m>1000000)
        {
            cout<<"need n >= 0 and a prime m with 2 <= m <= 10^6"<<endl;
            continue;
        }

        fact(); // Calculate factorial values

        if(n<m)
        {
            cout<<f[n]<<endl; // If n is less than m, print f[n]
        }
        else
        {
            ll a=n/m;

            if(a%2==0)
            {
                x=n%m;
                cout<<f[x]<<endl; // If a is even, print f[x]
            }
            else
            {
                x=(m-1)*(f[n%m]);
                cout<<x%m<<endl; // If a is odd, print (m-1)*f[n%m] % m
            }
        }
    }

    return 0;
}
