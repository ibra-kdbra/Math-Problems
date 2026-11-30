/* SPOJ CUBEFR - Cube Free Numbers: https://www.spoj.com/problems/CUBEFR/
   A number is cube-free if no cube k^3 with k > 1 divides it.
   For each query m (1 <= m <= 10^6), print the position of m in the sequence
   of cube-free numbers, or "Not Cube Free".
   The sieve marks every multiple of a cube, then numbers the cube-free values in order. */

#include <iostream>
#include <vector>
using namespace std;

const int N = 1000000;

int main()
{
    // Mark all multiples of cubes as non-cube-free numbers
    vector<bool> notCubeFree(N + 1, false);
    for (long long i = 2; i * i * i <= N; i++)
    {
        const long long cube = i * i * i;
        for (long long j = cube; j <= N; j += cube)
            notCubeFree[j] = true;
    }

    // Assign consecutive positions to the cube-free numbers
    vector<int> position(N + 1, -1);
    int k = 1;
    for (int i = 1; i <= N; i++)
        if (!notCubeFree[i])
            position[i] = k++;

    // Process each test case
    long long t, m;
    cin >> t;
    for (long long i = 1; i <= t && cin >> m; i++)
    {
        if (m < 1 || m > N)
            cout << "Case " << i << ": out of range" << '\n';
        else if (position[m] == -1)
            cout << "Case " << i << ": Not Cube Free" << '\n';
        else
            cout << "Case " << i << ": " << position[m] << '\n';
    }
    return 0;
}
