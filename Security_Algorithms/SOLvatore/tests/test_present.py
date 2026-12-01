"""Integral distinguishers of PRESENT found with the bit-based division property.

PRESENT has a 9-round integral distinguisher and none over 10 rounds (the README's example and
"Finding Integral Distinguishers with Ease", reference [1] there). With one constant input bit
the balanced output bits after 9 rounds are pinned below; before the Python 3 fix of
is_bit_balanced() every bit came out unbalanced.
"""

import pytest

from ciphers import present
from solvatore import Solvatore

# PRESENT S-box from the specification (Bogdanov et al., CHES 2007), as a hex string
PRESENT_SBOX_SPEC = "C56B90AD3EF84712"

BALANCED_9_ROUNDS = {
    0: [0, 1, 2, 3, 4, 8, 12, 16, 17, 18, 19, 20, 24, 28, 32, 33, 34, 35, 36, 40, 44, 48, 49, 50, 51,
        52, 56, 60],
    1: [0, 4, 8, 12],
}


def balanced_bits(rounds, constant_bit):
    solver = Solvatore()
    solver.load_cipher(present.present)
    solver.set_rounds(rounds)
    active = [i for i in range(64) if i != constant_bit]
    return [bit for bit in range(64) if solver.is_bit_balanced(bit, rounds, active)]


def test_sbox_matches_specification():
    assert present.present_sbox == [int(c, 16) for c in PRESENT_SBOX_SPEC]
    assert present.present.sboxes["S-box"] == present.present_sbox


@pytest.mark.parametrize("constant_bit", sorted(BALANCED_9_ROUNDS))
def test_nine_round_distinguisher(constant_bit):
    assert balanced_bits(9, constant_bit) == BALANCED_9_ROUNDS[constant_bit]


@pytest.mark.parametrize("constant_bit", [0, 1])
def test_no_ten_round_distinguisher(constant_bit):
    assert balanced_bits(10, constant_bit) == []


@pytest.mark.slow
def test_no_ten_round_distinguisher_for_any_constant_bit():
    solver = Solvatore()
    solver.load_cipher(present.present)
    solver.set_rounds(10)
    assert solver.distinguisher_exists(10) == (False, None)


# constant-bit positions for which analysis_present.py reports a 9-round distinguisher
NINE_ROUND_CONSTANT_BITS = list(range(20)) + [32, 33, 34, 35, 48, 49, 50, 51]


@pytest.mark.slow
def test_which_constant_bits_give_a_nine_round_distinguisher():
    found = [constant_bit for constant_bit in range(64) if balanced_bits(9, constant_bit)]
    assert found == NINE_ROUND_CONSTANT_BITS
