"""Division trail tables of S-boxes and their clause encoding."""

import random

import pytest

from solvatore.ciphers import feistel, permutations, spn
from solvatore.division import algebraic_degree, allowed_points, anf, division_table, forbidden_cubes


def evaluate_anf(coefficients, x):
    """Value at x of the polynomial: XOR of the monomials w (bit sets) with w a subset of x."""
    return sum(c for w, c in enumerate(coefficients) if c and w & x == w) & 1


def test_anf_reproduces_the_truth_table():
    rng = random.Random(1)
    for n in range(1, 7):
        table = [rng.randint(0, 1) for _ in range(1 << n)]
        coefficients = anf(table)
        assert [evaluate_anf(coefficients, x) for x in range(1 << n)] == table


def coordinate_degrees(table, bits):
    return [algebraic_degree([(y >> i) & 1 for y in table]) for i in range(bits)]


def test_algebraic_degrees():
    assert max(coordinate_degrees(spn.PRESENT_SBOX, 4)) == 3
    assert coordinate_degrees(spn.AES_SBOX, 8) == [7] * 8
    assert max(coordinate_degrees(permutations.KECCAK_CHI, 5)) == 2


def table_by_definition(sbox, n, m):
    """u -> v when the product of the output bits in v has a monomial w >= u; keep minimal v."""
    result = {}
    for u in range(1 << n):
        reach = []
        for v in range(1 << m):
            coefficients = anf([int(sbox[x] & v == v) for x in range(1 << n)])
            if any(c and w & u == u for w, c in enumerate(coefficients)):
                reach.append(v)
        result[u] = sorted(v for v in reach if not any(o != v and o & v == o for o in reach))
    return result


@pytest.mark.parametrize("seed", range(4))
def test_table_matches_the_definition_for_random_sboxes(seed):
    sbox = list(range(16))
    random.Random(seed).shuffle(sbox)
    assert division_table(tuple(sbox), 4, 4) == table_by_definition(sbox, 4, 4)


def test_table_of_a_non_bijective_sbox():
    table = feistel.des_sbox_table(0)
    assert division_table(table, 6, 4) == table_by_definition(table, 6, 4)


def test_identity_and_extremes():
    identity = tuple(range(16))
    assert division_table(identity, 4, 4) == {u: [u] for u in range(16)}
    table = division_table(spn.PRESENT_SBOX, 4, 4)
    assert table[0] == [0] and table[15] == [15]
    assert table[1] == [1, 2, 4, 8]          # a single active bit reaches every output bit


@pytest.mark.parametrize("sbox,n,m", [
    (spn.PRESENT_SBOX, 4, 4),
    (spn.SKINNY4_SBOX, 4, 4),
    (permutations.KECCAK_CHI, 5, 5),
    (permutations.ASCON_SBOX, 5, 5),
    (feistel.des_sbox_table(4), 6, 4),
    (spn.AES_SBOX, 8, 8),
])
def test_cubes_cover_exactly_the_forbidden_pairs(sbox, n, m):
    allowed = set(allowed_points(sbox, n, m))
    cubes = forbidden_cubes(sbox, n, m)
    for point in range(1 << (n + m)):
        covered = any(point & mask == value for mask, value in cubes)
        assert covered != (point in allowed)
