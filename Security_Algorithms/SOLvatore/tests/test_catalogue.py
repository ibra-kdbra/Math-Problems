"""Every description in the catalogue builds, and the SAT model of one round can be queried."""

import pytest

from solvatore import IntegralSearch
from solvatore.ciphers import CATALOGUE, get, names
from solvatore.division import is_permutation
from solvatore.primitive import SBox, bits_of


def test_catalogue_size():
    assert len(CATALOGUE) == 61
    assert names() == sorted(names())


@pytest.mark.parametrize("name", names())
def test_one_round_model(name):
    primitive = get(name)
    search = IntegralSearch(primitive, 1)
    assert isinstance(search.is_balanced(0, range(1, primitive.size), 1), bool)
    # with every bit active the whole codebook is summed: every output bit is balanced
    assert search.trail_exists(range(primitive.size), range(primitive.size), 1)


@pytest.mark.parametrize("name", names())
def test_square_sboxes_are_permutations(name):
    for op in get(name).operations:
        if isinstance(op, SBox) and op.in_bits == op.out_bits:
            assert is_permutation(op.table)


@pytest.mark.parametrize("name", names())
def test_round_runs_on_concrete_bits(name):
    primitive = get(name)
    state = bits_of(0x0123456789ABCDEF * 7919, primitive.size)
    out = primitive.evaluate(state, 2)
    assert len(out) == primitive.size and out != state


def test_get_caches_and_rejects_unknown_names():
    assert get("present") is get("PRESENT")
    with pytest.raises(KeyError):
        get("no-such-cipher")
