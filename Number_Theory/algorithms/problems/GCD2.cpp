/* SPOJ GCD2 - GCD2: https://www.spoj.com/problems/GCD2/

Input:  T, then T lines "A B" with 0 <= A <= 40000 and A <= B < 10^250 (B as a decimal string).
Output: gcd(A, B) for each line.
Method: gcd(A, B) = gcd(A, B mod A); B mod A is computed digit by digit (Horner's rule), so B never
        has to fit in a machine integer. O(number of digits of B) per line.

The purpose of each section of code, including reading the number of test cases,
reading the value of n and the large number as a string,
calculating the remainder step by step using the property of GCD,
and printing the greatest common divisor (GCD) of n and p. */

#include <iostream>
#include <numeric>
#include <string>
using namespace std;
#define ll long long int

int main(){
ll t,n,x,p;
    cin>>t; // Read the number of test cases
    
    while(t--)
    {
        string s;
        cin>>n>>s; // Read the value of n and the large number as a string
        
        p=0; // Initialize the remainder
        
        if(n==0)
        {
            cout<<s<<endl; // If n is 0, the remainder is the same as the large number
            continue;
        }
        
        // Calculate the remainder step by step using the property of GCD: gcd(A,B)=gcd(B, A%B)
        for(size_t i=0;i<s.length();i++)
        {
            x=s[i]-48; // Convert the character to an integer
            p=((p*10) + x%n)%n; // Calculate the remainder step by step using the previous value
        }
        
        cout<<gcd(n,p)<<endl; // Print the greatest common divisor (GCD) of n and p
    }
    
    return 0;
}
