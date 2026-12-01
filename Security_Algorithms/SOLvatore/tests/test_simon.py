"""Simon32 and the precision of the SAT model.

The model follows the two-subset bit-based division property exactly, one round at a time: for a
small Simon-like round the SAT model gives the same balanced bits as the transitions of the
whole round computed from its algebraic normal form. For Simon32 itself it finds 12 rounds with
every output bit balanced and 13 rounds with the right word balanced (one constant bit in the
left word). An exhaustive computation over the 2^31 inputs (with random keys) shows that
a 14-round distinguisher exists, for example bits 3, 5, 10, 12 and 25 for the constant bit 20;
the two-subset propagation cannot see it (the literature reaches 14 rounds with extra
techniques), so these tests pin the 12/13 round results of the model.
"""

import pytest

from solvatore import IntegralSearch
from solvatore.ciphers import feistel, get
from solvatore.primitive import bits_of, value_of


def exact_round_relation(primitive):
    """reach[u] = the vectors v with u -> v for the whole round, from the ANF of every product of
    output bits: u -> v when some monomial of the product is >= u."""
    n = primitive.size
    size = 1 << n
    outputs = [value_of(primitive.evaluate_round(bits_of(x, n))) for x in range(size)]
    reach = [[] for _ in range(size)]
    for v in range(size):
        monomials = [int(outputs[x] & v == v) for x in range(size)]
        for bit in range(n):                               # Moebius transform: ANF coefficients
            step = 1 << bit
            for x in range(size):
                if x & step:
                    monomials[x] ^= monomials[x ^ step]
        for bit in range(n):                               # u <= some monomial w
            step = 1 << bit
            for x in range(size):
                if not x & step and monomials[x | step]:
                    monomials[x] = 1
        for u in range(size):
            if monomials[u]:
                reach[u].append(v)
    return reach


@pytest.mark.parametrize("rotations", [(1, 3), (1, 2)])
def test_model_equals_the_exact_round_relation(rotations):
    primitive = feistel._feistel_and_rotate("mini", 4, rotations, 2 if rotations == (1, 3) else 3)
    reach = exact_round_relation(primitive)
    rounds = 8
    search = IntegralSearch(primitive, rounds)
    for constant in range(primitive.size):
        current = {(1 << primitive.size) - 1 - (1 << constant)}
        for r in range(1, rounds + 1):
            current = {v for u in current for v in reach[u]}
            exact = [i for i in range(primitive.size) if (1 << i) not in current]
            assert search.balanced_bits(search.active_bits([constant]), r) == exact, (constant, r)


def test_simon32_twelve_rounds_left_constant_bit():
    search = IntegralSearch(get("simon32"), 12)
    assert search.balanced_bits(search.active_bits([20]), 12) == list(range(32))


@pytest.mark.slow
def test_simon32_thirteen_rounds_and_no_fourteen():
    search = IntegralSearch(get("simon32"), 14)
    active = search.active_bits([20])
    assert search.balanced_bits(active, 13) == list(range(16))
    assert search.balanced_bits(active, 14) == []


@pytest.mark.slow
def test_simon32_longest_distinguisher_with_one_constant_bit():
    search = IntegralSearch(get("simon32"), 14)
    assert search.find_distinguisher(13) is not None
    assert search.find_distinguisher(14) is None


def test_model_is_a_lower_bound_on_a_small_simon_like_round():
    """For a Simon-like round with 4-bit words (rotations 1 and 3, XOR rotation 2) and bit 0 constant,
    all eight output bits XOR to zero after 5 and 6 rounds for 200 random keys, but the division
    property only certifies some of them: the same kind of gap as for Simon32 at 14 rounds."""
    import random
    n, mask = 4, 15
    primitive = feistel._feistel_and_rotate("mini", n, (1, 3), 2)
    search = IntegralSearch(primitive, 6)

    def rol(x, r):
        return ((x << r) | (x >> (n - r))) & mask

    rng = random.Random(5)
    inputs = [x for x in range(1 << 8) if not x & 1]
    always_zero = [0xFF] * 6
    for _ in range(200):
        keys = [rng.getrandbits(n) for _ in range(6)]
        sums = [0] * 6
        for x in inputs:
            left, right = x >> n, x & mask
            for r in range(6):
                left, right = right ^ (rol(left, 1) & rol(left, 3)) ^ rol(left, 2) ^ keys[r], left
                sums[r] ^= (left << n) | right
        always_zero = [z & ~s & 0xFF for z, s in zip(always_zero, sums, strict=True)]
    for rounds in range(1, 7):
        certified = set(search.balanced_bits(search.active_bits([0]), rounds))
        truly = {b for b in range(8) if always_zero[rounds - 1] >> b & 1}
        assert certified <= truly                      # sound
        if rounds >= 5:
            assert certified < truly == set(range(8))  # but not tight
