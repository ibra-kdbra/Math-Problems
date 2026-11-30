/* SPOJ PRIME1 - Prime Generator: https://www.spoj.com/problems/PRIME1/

Input:  t (t <= 10), then t lines "m n" with 1 <= m <= n <= 10^9 and n - m <= 10^5.
Output: every prime p with m <= p <= n, one per line; test cases separated by an empty line.

The idea of a segmented sieve is to divide the range [0..n-1] in different segments and
compute primes in all segments one by one.
This algorithm first uses Simple Sieve to find primes smaller than or equal to √(n). */
#include <iostream>
#include <vector>
using namespace std;
#define ll long long int
#define MAX 100001

vector<int> Seive(){

    vector<char> isprime(MAX, true);

    for(int i=2;i*i<MAX;i++)
    {
        if(isprime[i])
        {
            for(int j=i*i;j<MAX;j+=i)
            {
                isprime[j]=false;
            }
        }
    }
    vector<int> primes;
    primes.push_back(2);
    for(int i=3;i<MAX;i+=2)
    {
        if(isprime[i])
            primes.push_back(i);
    }
    return primes;

}
void printprimes(ll l,ll r, const vector<int>& primes)
{
    vector<char> isprime(r-l+1, true);

    for(size_t i=0;i<primes.size() && (ll)primes[i]*primes[i]<=r;i++)
    {
        int currprime= primes[i];
        //just smaller or equal to l
        ll base=(l/(currprime))*(currprime);
        if(base<l)
        {
            base+=currprime;
        }
        //mark all multiples within L to R as false
        for(ll j=base;j<=r;j+=currprime)
        {
            isprime[j-l]=false;
        }

        //there may be a case where base is itself a prime number
        if(base == currprime)
        {
            isprime[base-l]=true;
        }
    }

    //1 is not a prime number
    if(l==1)
    {
        isprime[0]=false;
    }

    for(ll i=0;i<=r-l;i++)
    {
        if(isprime[i])
        {
            cout<< i+l <<'\n';
        }
    }
}
int main()
{
	ios_base::sync_with_stdio(false);
	cin.tie(NULL);cout.tie(NULL);
    const vector<int> primes=Seive();
    int t;
    cin>>t;
    for(int k=0;k<t;k++)
    {
        ll l,r;
        if(!(cin>>l>>r) || l<1 || r<l || r-l>1000000 || r>10000000000LL)
        {
            cerr<<"each range must satisfy 1 <= m <= n <= 10^10 and n - m <= 10^6"<<endl;
            return 1;
        }
        if(k>0)
        {
            cout<<'\n';   // an empty line separates the test cases
        }
        printprimes(l,r,primes);
    }
    return 0;
}
