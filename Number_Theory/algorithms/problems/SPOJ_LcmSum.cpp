/* SPOJ LCMSUM - LCM Sum: https://www.spoj.com/problems/LCMSUM/

Given n, calculate the sum LCM(1,n) + LCM(2,n) + .. + LCM(n,n), where LCM(i,n)
denotes the Least Common Multiple of the integers i and n.

Input:

The first line contains T the number of test cases. Each of the next T lines contain an integer n
(1 <= n <= 1000000).

Output:

Output T lines, one for each test case, containing the required sum.

Example: the input 3, 1, 2, 5 gives 1, 4, 55.

Method: sum_{i=1}^{n} lcm(i, n) = n/2 * (1 + sum_{d | n} d * phi(d)). phi comes from a sieve, and
d * phi(d) is added to every multiple of d, so each query is O(1) after O(N log N) precomputation. */

#include <iostream>
#include <vector>
using namespace std;
#define ll long long

const ll N = 1000000;     // largest n in the problem. (A constant, not a macro named n.)
vector<ll> sumphi(N + 1); // sumphi[n] = sum of d * phi(d) over the divisors d of n

void eulerSeive()
{
    // phi values on the heap: N + 1 long longs (8 MB) do not fit safely on the stack
    vector<ll> a(N + 1);
    for(ll i=0;i<=N;i++)
    {
        a[i]=i;
    }
    for(ll i=2;i<=N;i++)
    {
        if(a[i]==i)
        {
            a[i]=i-1;
            for(ll j=2*i;j<=N;j+=i)
            {
                a[j]=(a[j]*(i-1))/i;
            }
        }
    }
    /*for(ll i=1;i<=N;i++)
    cout<<"EULER TOTIENT PHI VALUE FOR "<<i<<" IS "<<a[i]<<endl;
    cout<<endl;*/
    for(ll i=1;i<=N;i++)
    {
        for(ll j=i;j<=N;j+=i)
        {
            sumphi[j]+=(i*a[i]);
        }
    }
}

void func(long long m)
{
    ll x=((sumphi[m]+1)*m)/2;
    cout<<x<<'\n';
}
int main()
{
    ios_base::sync_with_stdio(false);
    cin.tie(NULL);
    ll x,t;
    eulerSeive();
    cin>>t;
    while(t-- && cin>>x){
        if(x<1 || x>N){
            cout<<"n must be between 1 and "<<N<<'\n';
            continue;
        }
        func(x);
    }
}
