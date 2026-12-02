/* HackerEarth "Strange order" (Math > Number theory practice problem).

Start with the numbers 1..n. While numbers remain: take the largest remaining number x, remove every
remaining y with gcd(x, y) != 1 (x included), and append the removed numbers in decreasing order.
1, which shares no factor with anything, comes last.
Input:  one integer n (1 <= n <= 2 * 10^6).
Output: the n numbers in that order, separated by spaces.
Method: a sieve stores the least prime factor of every number. For the leader x, the numbers removed
        with it are the remaining multiples of its prime factors; each prime is used by at most one
        leader, so the whole run is O(n log log n).

The purpose of each section of code, including the Sieve of Eratosthenes algorithm,
finding prime factors, inserting multiples in the vector, sorting the vector,
and clearing the vector for the next iteration. */

#include <algorithm>
#include <iostream>
#include <vector>
using namespace std;

int main()
{
    ios_base::sync_with_stdio(false);
    cin.tie(NULL);

    int n,x,y;
    if(!(cin>>n) || n<1 || n>2000000) // Read the value of n
    {
        cerr<<"n must be between 1 and 2*10^6"<<endl;
        return 1;
    }

    // Least prime factor of each number (on the heap: 4n bytes is too much for the stack)
    vector<int> prime(n+1, 0);

    // Sieve of Eratosthenes algorithm to find the least prime factor
    for(int i=2;i<=n;i++)
    {
        if(prime[i]==0)
        {
            // Mark all multiples of i with i as their least prime factor
            for(int j=i;j<=n;j+=i)
            {
                if(prime[j]==0)
                    prime[j]=i;
            }
        }
    }

    // Uncomment the following code to print the least prime factor for each number
    /*for(int i=1;i<=20;i++)
        cout<<prime[i]<<" ";
    cout<<endl;*/

    vector<int > v; // Vector to store the multiples of a number

    vector<char> a(n+1, 0); // Marks the numbers that have been processed

    for(int i=n;i>=1;i--)
    {
        if(a[i]!=0)
            continue;
        if(i==1)
        {
            cout<<1<<" ";
            continue;
        }

        // Find the prime factors of the current number and insert its multiples in the vector
        x=prime[i];  // Least prime factor
        v.clear(); // Clear the vector for each iteration

        y=i;
        while(y!=1)
        {
            for(int j=i;j>=1;j=j-x)
            {
                if(a[j]!=1)
                {
                    a[j]=1; // Mark the number as processed
                    v.push_back(j); // Insert the multiple in the vector
                }
            }

            while(y%x==0)
            {
                y=y/x;
            }

            x=prime[y]; // Update the least prime factor
        }

        sort(v.rbegin(),v.rend()); // Sort the vector in descending order

        for(auto it:v)
        {
            cout<< it <<" "; // Print each element of the vector
        }

        v.clear(); // Clear the vector for the next iteration

    }
    cout<<'\n';

    return 0;
}
