/* SPOJ NFACTOR - N-Factorful: https://www.spoj.com/problems/NFACTOR/

A number is n-factorful if it has exactly n distinct prime factors.
Input:  T, then T lines "a b n" with 1 <= a <= b <= 10^6 and 0 <= n <= 10.
Output: how many numbers in [a, b] are n-factorful, one line per query.
Method: a sieve counts the distinct prime factors of every number up to 10^6; prefix sums per
        factor count then answer each query in O(1). */

#include <iostream>
#include <vector>
using namespace std;
#define ll long long int

const int MAXV = 1000000;   // largest b
const int MAXK = 12;        // more distinct prime factors than any number <= 10^6 has (at most 7)

//FIND PRIMES IN [1,N]  USING EXTRA SPACE WITH TIME COMPLEXITY O(N LOG (LOG (N)))
// a[i] = number of distinct prime factors of i
vector<int> a(MAXV + 1);
// arr[k][j] = how many numbers in [1, j] have exactly k distinct prime factors
vector<vector<int>> arr(MAXK + 1, vector<int>(MAXV + 1));
void seive(ll n)
{
    for(ll j=2;j<=n;j+=2)
    {
        a[j]+=1;
    }
    for(ll i=3;i<=n;i+=2)
    {
        if(a[i]==0)
        {
            // i is prime: count it as a factor of every multiple of i
            for(ll j=i;j<=n;j+=i)
            {
                a[j]+=1;
            }
        }
    }
    for(ll i=0;i<=MAXK;i++)
    {
        for(ll j=1;j<=n;j++)
        {
            arr[i][j]=arr[i][j-1]+(a[j]==i ? 1 : 0);
        }
    }
}
int main()
{
    ios_base::sync_with_stdio(false);
    cin.tie(NULL);
    ll t,x,d,lo,hi;
    seive(MAXV);

    cin>>t;
    while(t-- && cin>>lo>>hi>>d)
    {
        if(lo<1 || hi<lo || hi>MAXV || d<0)
        {
            cout<<"need 1 <= a <= b <= "<<MAXV<<" and n >= 0"<<'\n';
            continue;
        }
        if(d>MAXK)
        {
            cout<<0<<'\n';   // no number up to 10^6 has that many distinct prime factors
            continue;
        }
        // ALL CALCULATIONS ARE DONE TILL NOW VALUE IS COMPUTED FURTHER
        x=arr[d][hi]-arr[d][lo-1]; //A-1 IS DONE COZ THEN ONLY WE'LL GET FROM A TO B
        cout<<x<<'\n';
    }

}
