"""Integral distinguishers of PRESENT with the conventional bit-based division property.

With 63 active input bits PRESENT has a 9-round distinguisher and none over 10 rounds. The
balanced bits for one constant input bit are pinned below; bit i is b_i of the specification.
"""

import pytest

from solvatore import IntegralSearch
from solvatore.ciphers import get, spn

BALANCED_9_ROUNDS = {
    0: [0, 1, 2, 3, 4, 8, 12, 16, 17, 18, 19, 20, 24, 28, 32, 33, 34, 35, 36, 40, 44, 48, 49, 50, 51,
        52, 56, 60],
    1: [0, 4, 8, 12],
}

# constant-bit positions that give a 9-round distinguisher
NINE_ROUND_CONSTANT_BITS = list(range(20)) + [32, 33, 34, 35, 48, 49, 50, 51]


@pytest.fixture(scope="module")
def search():
    return IntegralSearch(get("present"), 10)


def test_sbox_matches_specification():
    assert spn.PRESENT_SBOX == tuple(int(c, 16) for c in "C56B90AD3EF84712")


@pytest.mark.parametrize("constant_bit", sorted(BALANCED_9_ROUNDS))
def test_nine_round_distinguisher(search, constant_bit):
    assert search.balanced_bits(search.active_bits([constant_bit]), 9) == BALANCED_9_ROUNDS[constant_bit]


@pytest.mark.parametrize("constant_bit", sorted(BALANCED_9_ROUNDS))
def test_bit_by_bit_queries_agree(search, constant_bit):
    active = search.active_bits([constant_bit])
    assert [b for b in range(64) if search.is_balanced(b, active, 9)] == BALANCED_9_ROUNDS[constant_bit]


def test_no_ten_round_distinguisher_for_any_constant_bit(search):
    assert search.find_distinguisher(10) is None


def test_full_codebook_is_balanced_everywhere(search):
    # all 2^64 inputs: every output bit of a permutation XORs to zero, and the model knows it
    assert search.balanced_bits(range(64), 10) == list(range(64))


def test_first_distinguisher(search):
    found = search.find_distinguisher(9)
    assert found.constant == (0,) and list(found.balanced) == BALANCED_9_ROUNDS[0]


@pytest.mark.slow
def test_which_constant_bits_give_a_nine_round_distinguisher(search):
    assert [d.constant[0] for d in search.distinguishers(9)] == NINE_ROUND_CONSTANT_BITS
