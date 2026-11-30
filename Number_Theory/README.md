# Number Theory Explorer

A Qt 6 / QML desktop application that runs classic number theory algorithms and shows how each
result is reached: the division chain of Euclid's algorithm, the Bezout coefficients behind a
modular inverse, the bits of square-and-multiply, the companion matrix of a recurrence, the
divisors of n. Next to it, [`algorithms/`](algorithms) holds 23 standalone C++ programs (textbook
algorithms and competitive-programming solutions) that read standard input and are checked against
sample input and output.

![Number Theory Explorer: the steps of the extended Euclidean algorithm for 99 and 78](imgs/number_theory.png)

## Algorithms in the application

All inputs are signed 64-bit integers. The text of each field is parsed in C++, so values above
2^53 stay exact; an empty or non-numeric field, or a value outside the algorithm's domain, is
reported instead of being replaced by a default.

| Algorithm | Computes | Method | Cost |
|---|---|---|---|
| GCD | gcd(a, b) >= 0 | Euclid: gcd(a, b) = gcd(b, a mod b) | O(log min(a, b)) |
| Extended GCD | gcd(a, b) and x, y with ax + by = gcd(a, b) | extended Euclid, 128-bit intermediates | O(log min(a, b)) |
| Modular inverse | x with ax = 1 (mod m), m > 0 | Bezout coefficient of a, reduced into [0, m) | O(log m) |
| Modular exponentiation | b^e mod m | square-and-multiply, 128-bit products | O(log e) |
| Primality test | whether n is prime, and its smallest factor | trial division by 2, 3 and 6k +- 1 up to sqrt(n) | O(sqrt n) |
| Prime sieve | all primes <= limit (limit <= 10^7) | sieve of Eratosthenes from p^2 | O(n log log n) |
| Euler's totient | phi(n) = n prod (1 - 1/p) | factorisation by trial division | O(sqrt n) |
| Matrix exponentiation | a(n) for a(i) = c1 a(i-1) + ... + ck a(i-k), k <= 10, optionally mod m | power of the k x k companion matrix | O(k^3 log n) |
| Cube-free check | whether some k^3 > 1 divides n | test k = 2, 3, ... while k^3 <= n | O(n^(1/3)) |
| Divisor function | d(n) = prod (e_i + 1), and the divisors | factorisation | O(sqrt n) |
| LCM sum | sum of lcm(i, n) for i = 1..n | n/2 (1 + sum over d dividing n of d phi(d)) | O(sqrt n) |

Every computation records its steps (shown in the Steps tab, at most 200 per run) and has a
visualization. A result can be exported as a PDF, a Markdown report or JSON (inputs, result and
steps). Results that do not fit in 64 bits, such as F(93) or the LCM sum of a large n, are reported
as errors; for large terms of a recurrence, enter a modulus.

## Build and run

Ubuntu 24.04 (Qt 6.4 or newer):

```bash
sudo apt install cmake ninja-build g++ qt6-base-dev qt6-declarative-dev \
    qml6-module-qtqml qml6-module-qtqml-models qml6-module-qtqml-workerscript qml6-module-qtquick \
    qml6-module-qtquick-templates qml6-module-qtquick-controls qml6-module-qtquick-layouts \
    qml6-module-qtquick-window qml6-module-qtquick-dialogs qml6-module-qt-labs-folderlistmodel
cmake -S . -B build -G Ninja
cmake --build build
./build/NumberTheoryGUI
```

The `qml6-module-*` packages are needed at run time only: without them the window does not open
(`module "QtQuick" is not installed`), and without `qml6-module-qt-labs-folderlistmodel` the export
dialog cannot open. On other systems, install Qt 6 with the Qt Quick, Qt Quick Controls and Qt Quick
Dialogs modules and pass its location to CMake, e.g. `-DCMAKE_PREFIX_PATH=~/Qt/6.8.0/gcc_64`.

Tests:

```bash
ctest --test-dir build --output-on-failure
```

`ctest` runs the engine's QtTest suite ([`tests/test_engine.cpp`](tests/test_engine.cpp): known
values, brute-force comparisons, input parsing, recorded steps, export) and one sample-I/O test for
every case in [`algorithms/tests/`](algorithms/tests). Without a display, run the application with
`xvfb-run -a ./build/NumberTheoryGUI`.

`./deploy.sh` builds a Release, runs the tests and writes a tarball (and, when
[linuxdeploy](https://github.com/linuxdeploy/linuxdeploy) with its Qt plugin is installed, an
AppImage with Qt bundled) to `build/dist/`. It writes nothing outside `build/`.

## Layout

```
src/main.cpp                    starts the QML application
src/core/NumberTheoryEngine.*   the algorithms, input parsing, background execution, export
src/core/AlgorithmResult.*      a result: inputs, value, steps, details; JSON and Markdown output
resources/qml/                  the user interface (main.qml, InputPanel, InputWorkspace, ResultsLaboratory)
tests/test_engine.cpp           QtTest suite for the engine
algorithms/                     standalone programs, with CMakeLists.txt and tests/ (sample I/O)
deploy.sh                       release build and Linux packaging
```

## The standalone programs (`algorithms/`)

Each program is a single C++17 file that reads standard input. They are built by the top-level
CMake project (option `NUMBER_THEORY_ALGORITHMS`, on by default) with AddressSanitizer and UBSan
(option `NUMBER_THEORY_SANITIZE`), or on their own, without Qt:

```bash
cmake -S algorithms -B build-algorithms
cmake --build build-algorithms
ctest --test-dir build-algorithms --output-on-failure
```

or one at a time:

```bash
g++ -std=c++17 -O2 algorithms/problems/SPOJ_LcmSum.cpp -o lcmsum
./lcmsum < algorithms/tests/SPOJ_LcmSum.sample.in
```

A test is a pair `tests/<program>.<case>.in` / `.expected`; adding a pair adds a test.

| File | Computes | Input | Cost |
|---|---|---|---|
| [gcd_euclid.cpp](algorithms/gcd_euclid.cpp) | gcd(a, b) | pairs `a b` | O(log min) |
| [gcd_extended_euclid.cpp](algorithms/gcd_extended_euclid.cpp) | gcd and Bezout coefficients | `a b` | O(log min) |
| [multiplicative_modulo_inverse.cpp](algorithms/multiplicative_modulo_inverse.cpp) | a^-1 mod m by extended Euclid | pairs `a m` | O(log m) |
| [Inverse_from_fermat.cpp](algorithms/Inverse_from_fermat.cpp) | a^-1 = a^(phi(m)-1) mod m (Fermat for prime m) | pairs `a m` | O(sqrt m) |
| [modular_exponentiation.cpp](algorithms/modular_exponentiation.cpp) | a^b mod c | triples `a b c` | O(log b) |
| [Prime.cpp](algorithms/Prime.cpp) | pi(n) by trial division | `n` | O(n sqrt n) |
| [PrimesSieve.cpp](algorithms/PrimesSieve.cpp) | pi(n) by the sieve of Eratosthenes | `n` | O(n log log n) |
| [SegmentedSieve.cpp](algorithms/SegmentedSieve.cpp) | the primes in [l, r] | `t`, then `l r` | O((r-l) log log r) |
| [Sieve_function.cpp](algorithms/Sieve_function.cpp) | the number of primes in [a, b] | pairs `a b` | O((b-a) log log b) |
| [Euler_totient.cpp](algorithms/Euler_totient.cpp) | phi(1), ..., phi(n) by a sieve | `n` | O(n log log n) |
| [fibonacci_matrix_power.cpp](algorithms/fibonacci_matrix_power.cpp) | F(n), n <= 92, by 2x2 matrix powers | values `n` | O(log n) |
| [linear_recurrence_matrix_power.cpp](algorithms/linear_recurrence_matrix_power.cpp) | k-term recurrence mod 10^9 ([SPOJ SEQ](https://www.spoj.com/problems/SEQ/)) | see file | O(k^3 log n) |

Competitive-programming solutions in [`algorithms/problems/`](algorithms/problems); each file starts
with the problem statement, its input format and the method:

| File | Problem | Idea |
|---|---|---|
| [GCD2.cpp](algorithms/problems/GCD2.cpp) | [SPOJ GCD2](https://www.spoj.com/problems/GCD2/) | gcd(A, B mod A) with B up to 250 digits |
| [GCD_Extreme.cpp](algorithms/problems/GCD_Extreme.cpp) | [SPOJ GCDEX](https://www.spoj.com/problems/GCDEX/) | sum of gcd(i, j) via d phi(j/d) |
| [N-Factorful.cpp](algorithms/problems/N-Factorful.cpp) | [SPOJ NFACTOR](https://www.spoj.com/problems/NFACTOR/) | count distinct prime factors by sieve, prefix sums |
| [SPOJ_LcmSum.cpp](algorithms/problems/SPOJ_LcmSum.cpp) | [SPOJ LCMSUM](https://www.spoj.com/problems/LCMSUM/) | n/2 (1 + sum of d phi(d)) |
| [SPOJ_Prime1.cpp](algorithms/problems/SPOJ_Prime1.cpp) | [SPOJ PRIME1](https://www.spoj.com/problems/PRIME1/) | segmented sieve |
| [cubefr.cpp](algorithms/problems/cubefr.cpp) | [SPOJ CUBEFR](https://www.spoj.com/problems/CUBEFR/) | sieve out multiples of cubes |
| [divfact.cpp](algorithms/problems/divfact.cpp) | [SPOJ DIVFACT](https://www.spoj.com/problems/DIVFACT/) | Legendre's formula for the exponents in N! |
| [StrangeOrder.cpp](algorithms/problems/StrangeOrder.cpp) | HackerEarth "Strange order" | least-prime-factor sieve |
| [innocent_swaps.cpp](algorithms/problems/innocent_swaps.cpp) | [HackerEarth "Innocent Swaps and His Emotions"](https://www.hackerearth.com/practice/math/combinatorics/basics-of-combinatorics/practice-problems/algorithm/innocent-swaps-and-his-emotions-1/) | C(N, K) 2^K mod p with Fermat inverses |
| [fantastic_sets.cpp](algorithms/problems/fantastic_sets.cpp) | source not recorded: counts divisibility chains | DP over multiples |
| [ibra_nuclear_reactor.cpp](algorithms/problems/ibra_nuclear_reactor.cpp) | source not recorded: product of 1..n without multiples of a prime m, mod m | Wilson's theorem |

## Licence

MIT, like the rest of the repository.
