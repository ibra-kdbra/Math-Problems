/* "Fantastic sets": count the divisibility chains in a set of numbers.

Source: the original problem statement and link were not recorded with this solution; the statement
below is what the program computes.
A non-empty subset of the given (distinct) values is counted when, for every two of its elements, one
divides the other, i.e. it is a chain x1 | x2 | ... | xk.
Input:  T, then for each test case n and n values a_i (1 <= a_i <= 750000; repeated values count once).
Output: the number of such subsets modulo 10^9 + 7, one line per test case.
Method: dynamic programming over the values in increasing order: b[j] = 1 + sum of b[i] over the
        values i that divide j, the number of chains whose largest element is j; the answer is the
        sum of all b[j]. O(V log V) per test case for V = 750000.

The code calculates the sum of all distinct divisors for each test
case using dynamic programming and prints the final sum */

#include<algorithm>
#include<iostream>
#include<vector>
using namespace std;
const long int m = 1000000007;   // the modulus (a constant, not a macro named m)
const long int MAXV = 750003;    // largest allowed value

int main(){
long int t,n,j,x,i;
    cin>>t; // Read the number of test cases

    // Auxiliary array to mark the elements (6 MB: kept on the heap, and reused between test cases)
    vector<long int> b(MAXV + 1);

    while(t-- && cin>>n) // Read the size of the input array
    {
        fill(b.begin(), b.end(), 0);

        long int s=0; // Variable to store the final sum
        bool valid=true;

        // Read the input values and mark them in the auxiliary array
        for(i=0;i<n;i++)
        {
            cin>>x;
            if(x<1 || x>MAXV)
            {
                valid=false;   // outside the array: reported below, after the whole line is read
                continue;
            }
            b[x]=1;
        }
        if(!valid)
        {
            cout<<"values must be between 1 and "<<MAXV<<endl;
            continue;
        }

        // Calculate the sum of all distinct divisors using dynamic programming
        for(i=1;i<=MAXV;i++)
        {
            if(b[i]>0)
            {
                s=(s%m+b[i]%m)%m; // Add the current element to the sum

                // Update the sum for all multiples of i
                for(j=2*i;j<=MAXV;j+=i)
                {
                    if(b[j]>0)
                    {
                        b[j]=(b[j]%m+b[i]%m)%m; // Update the sum for multiples of i
                    }
                }
            }
        }

        cout<<s<<endl; // Print the final sum
    }

    return 0;
}
