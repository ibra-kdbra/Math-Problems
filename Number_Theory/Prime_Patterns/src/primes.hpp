// Prime numbers: a test for one number, a sieve for many in a row, and a count that needs neither.
#pragma once

#include <algorithm>
#include <array>
#include <cmath>
#include <cstddef>
#include <cstdint>
#include <utility>
#include <vector>

namespace primes {

using u64 = std::uint64_t;
using i64 = std::int64_t;

/// Numbers up to here can be sieved within a moment.
inline constexpr u64 kMostSieved = 1'000'000'000'000;

/// The largest whole number whose square is at most n.
inline u64 root(u64 n) {
    u64 r = static_cast<u64>(std::sqrt(static_cast<double>(n)));
    while (r > 0 && r > n / r) --r;
    while (r + 1 <= n / (r + 1)) ++r;
    return r;
}
inline bool is_square(i64 n) { return n >= 0 && root(static_cast<u64>(n)) * root(static_cast<u64>(n)) == static_cast<u64>(n); }

inline u64 times_mod(u64 a, u64 b, u64 m) {
    __extension__ using wide = unsigned __int128;
    return static_cast<u64>(static_cast<wide>(a) * b % m);
}
inline u64 power_mod(u64 a, u64 e, u64 m) {
    u64 result = 1 % m;
    for (a %= m; e > 0; e >>= 1, a = times_mod(a, a, m))
        if (e & 1) result = times_mod(result, a, m);
    return result;
}

/// The test of Miller and Rabin. With these twelve bases it is never wrong below 2^64.
inline bool is_prime(u64 n) {
    constexpr std::array<u64, 12> bases{2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37};
    if (n < 2) return false;
    for (const u64 p : bases)
        if (n % p == 0) return n == p;
    u64 odd = n - 1;
    int twos = 0;
    for (; odd % 2 == 0; odd /= 2) ++twos;
    for (const u64 a : bases) {
        u64 x = power_mod(a, odd, n);
        if (x == 1 || x == n - 1) continue;
        bool passed = false;
        for (int i = 1; i < twos && !passed; ++i) x = times_mod(x, x, n), passed = x == n - 1;
        if (!passed) return false;
    }
    return true;
}

/// All primes up to n, by the sieve of Eratosthenes on the odd numbers.
inline std::vector<std::uint32_t> primes_up_to(std::uint32_t n) {
    std::vector<std::uint32_t> found;
    if (n >= 2) found.push_back(2);
    std::vector<bool> crossed(n / 2 + 1);  // at i: the number 2i + 1
    for (u64 p = 3; p <= n; p += 2) {
        if (crossed[p / 2]) continue;
        found.push_back(static_cast<std::uint32_t>(p));
        for (u64 m = p * p; m <= n; m += 2 * p) crossed[m / 2] = true;
    }
    return found;
}

/// How many divisors each of `count` numbers from `low` on has. A prime has two.
inline std::vector<std::uint16_t> divisors_in(u64 low, std::size_t count) {
    std::vector<std::uint16_t> divisors(count, 1);
    std::vector<u64> rest(count);
    for (std::size_t i = 0; i < count; ++i) rest[i] = low + i;
    for (const u64 p : primes_up_to(static_cast<std::uint32_t>(root(low + count))))
        for (u64 m = std::max((low + p - 1) / p, u64{1}) * p; m < low + count; m += p) {
            u64& r = rest[m - low];
            int power = 1;
            for (; r % p == 0; r /= p) ++power;
            divisors[m - low] = static_cast<std::uint16_t>(divisors[m - low] * power);
        }
    for (std::size_t i = 0; i < count; ++i) {
        if (rest[i] > 1) divisors[i] = static_cast<std::uint16_t>(2 * divisors[i]);  // one large prime is left
        if (low + i == 0) divisors[i] = 0;
    }
    return divisors;
}

/// The number of primes up to n without finding them: start with all numbers from 2 to v, for every v = n / k, and take
/// away those whose smallest factor is p, one prime after the other (a method of Legendre and Lucy).
inline u64 count_primes(u64 n) {
    if (n < 2) return 0;
    const u64 r = root(n);
    std::vector<u64> small(r + 1), large(r + 1);  // up to v, and up to n / v
    for (u64 v = 1; v <= r; ++v) small[v] = v - 1, large[v] = n / v - 1;
    for (u64 p = 2; p * p <= n; ++p) {
        if (small[p] == small[p - 1]) continue;
        const u64 before = small[p - 1], end = std::min(r, n / (p * p));
        for (u64 k = 1; k <= end; ++k) large[k] -= (k * p <= r ? large[k * p] : small[n / (k * p)]) - before;
        for (u64 v = r; v >= p * p; --v) small[v] -= small[v / p] - before;
    }
    return large[1];
}

}  // namespace primes
