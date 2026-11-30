"""Reference minimiser that shares no code with kmap_solver.

It lists every cube over n variables (3**n of them), keeps the implicants
(cubes inside on-set + don't-cares), keeps the maximal ones (the prime
implicants) and then tries every combination of primes, smallest first, to
find all covers with the fewest terms and, among those, the fewest literals.
Only practical for n <= 4.
"""

from itertools import combinations, product


def cube_points(cube):
    """'1-0' -> {0b100, 0b110}"""
    choices = [("0", "1") if bit == "-" else (bit,) for bit in cube]
    return {int("".join(bits), 2) for bits in product(*choices)}


def literals(cube):
    return sum(bit != "-" for bit in cube)


def contains(big, small):
    return all(b == "-" or b == s for b, s in zip(big, small))


def prime_implicants(n, on, dc):
    care = set(on) | set(dc)
    implicants = [
        "".join(cube)
        for cube in product("01-", repeat=n)
        if cube_points("".join(cube)) <= care and care
    ]
    return {
        cube
        for cube in implicants
        if not any(other != cube and contains(other, cube) for other in implicants)
    }


def essential_prime_implicants(n, on, dc):
    primes = prime_implicants(n, on, dc)
    essentials = set()
    for minterm in on:
        covering = [p for p in primes if minterm in cube_points(p)]
        if len(covering) == 1:
            essentials.add(covering[0])
    return essentials


def minimum_covers(n, on, dc):
    """Every cover of `on` by primes with minimum (terms, literals), as frozensets."""
    on = set(on)
    if not on:
        return {frozenset()}, (0, 0)
    primes = sorted(p for p in prime_implicants(n, on, dc) if cube_points(p) & on)
    points = {p: cube_points(p) & on for p in primes}
    for size in range(1, len(primes) + 1):
        covers = [
            combo
            for combo in combinations(primes, size)
            if set().union(*(points[p] for p in combo)) == on
        ]
        if covers:
            best = min(sum(map(literals, combo)) for combo in covers)
            return (
                {frozenset(c) for c in covers if sum(map(literals, c)) == best},
                (size, best),
            )
    raise AssertionError("the primes always cover the on-set")


def cost(sop):
    return (len(sop), sum(map(literals, sop)))
