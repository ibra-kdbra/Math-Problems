"""Behaviour of the Solvatore API itself."""

import pytest

from cipher_description import CipherDescription
from ciphers import present, simon
from solvatore import Solvatore


def present_solver(rounds):
    solver = Solvatore()
    solver.load_cipher(present.present)
    solver.set_rounds(rounds)
    return solver


@pytest.mark.parametrize("make_active", [
    lambda bits: bits,                    # list
    lambda bits: set(bits),
    lambda bits: tuple(bits),
    lambda bits: map(str, bits),          # one-shot iterator of strings
    lambda bits: (b for b in bits),       # generator
])
def test_active_bits_may_be_any_iterable(make_active):
    solver = present_solver(9)
    active = [i for i in range(64) if i != 1]
    balanced = [bit for bit in (0, 1, 4, 5) if solver.is_bit_balanced(bit, 9, make_active(active))]
    assert balanced == [0, 4]


def _fresh_simon(rounds, bit, active):
    solver = Solvatore()
    solver.load_cipher(simon.simon32_64)
    solver.set_rounds(rounds)
    return solver.is_bit_balanced(bit, rounds, active)


def test_loading_another_cipher_resets_the_model():
    solver = present_solver(9)
    active = [i for i in range(64) if i != 1]
    assert solver.is_bit_balanced(0, 9, active)
    assert len(solver.round_states) == 10

    # round_states used to keep the previous cipher's rounds, so this queried the wrong variables
    solver.load_cipher(simon.simon32_64)
    solver.set_rounds(3)
    for bit in (0, 16, 31):
        assert solver.is_bit_balanced(bit, 3, range(1, 32)) == _fresh_simon(3, bit, range(1, 32))
    assert len(solver.round_states) == 4

    solver.load_cipher(present.present)
    solver.set_rounds(9)
    assert solver.is_bit_balanced(0, 9, active)
    assert len(solver.round_states) == 10


def test_rounds_outside_the_model_are_rejected():
    solver = present_solver(2)
    with pytest.raises(ValueError):
        solver.is_bit_balanced(0, 3, range(64))
    with pytest.raises(ValueError):
        solver.is_bit_balanced(64, 2, range(64))


def test_distinguisher_exists_finds_the_nine_round_distinguisher():
    exists, where = present_solver(9).distinguisher_exists(9)
    assert exists
    constant_bit, balanced_bit = where
    assert (constant_bit, balanced_bit) == (0, 0)


def test_distinguisher_exists_leaves_the_model_usable():
    solver = present_solver(9)
    solver.distinguisher_exists(9)
    # the old implementation added permanent clauses here, which broke later queries
    active = [i for i in range(64) if i != 1]
    assert [bit for bit in range(16) if solver.is_bit_balanced(bit, 9, active)] == [0, 4, 8, 12]


def test_is_reachable_after_zero_rounds():
    solver = present_solver(1)
    active = list(range(32))
    assert solver.is_reachable(active, 0, active)
    assert not solver.is_reachable(active[:-1], 0, active)
    assert solver.is_reachable(iter(active), 0, iter(active))


def simulate(cipher, size):
    """Apply the permutations of a cipher description to a list of labels."""
    state = list(range(size))
    for step in cipher.transition:
        assert step[-1] == "PERM"
        permutation = [int(bit[1:]) for bit in step[0]]
        tmp = state[permutation[-1]]
        for position in permutation:
            state[position], tmp = tmp, state[position]
    return state


def test_testcipher_shuffle_matches_midori_shufflecell():
    # Midori's ShuffleCell: new cell i = old cell shuffle[i]; shufflewords(..., rev=1) must do that
    shuffle = [0, 10, 5, 15, 14, 4, 11, 1, 9, 3, 12, 6, 7, 13, 2, 8]
    cipher = CipherDescription(64)
    cipher.shufflewords(shuffle, 4, 1)
    state = simulate(cipher, 64)
    for cell in range(16):
        for bit in range(4):
            assert state[4 * cell + bit] == 4 * shuffle[cell] + bit
