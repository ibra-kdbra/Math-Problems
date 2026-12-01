"""Behaviour of IntegralSearch, and soundness of the SAT model checked by brute force.

Soundness: when the model says that an output bit is balanced, the XOR of that bit over all
inputs of the cube must be 0 for every key. Small toy primitives that use every kind of
operation are evaluated on all inputs of the cube with random round keys.
"""

import random

import pytest

from solvatore import IntegralSearch, Primitive
from solvatore.ciphers import get, spn
from solvatore.primitive import bits_of, value_of


@pytest.fixture(scope="module")
def present9():
    return IntegralSearch(get("present"), 9)


@pytest.mark.parametrize("make_active", [
    lambda bits: bits,
    lambda bits: set(bits),
    lambda bits: tuple(bits),
    lambda bits: map(str, bits),
    lambda bits: (b for b in bits),
])
def test_active_bits_may_be_any_iterable(present9, make_active):
    active = [i for i in range(64) if i != 1]
    assert [b for b in (0, 1, 4, 5) if present9.is_balanced(b, make_active(active), 9)] == [0, 4]
    assert present9.balanced_bits(make_active(active), 9) == [0, 4, 8, 12]


def test_queries_do_not_leave_constraints_behind(present9):
    active = present9.active_bits([1])
    first = present9.balanced_bits(active, 9)
    present9.find_distinguisher(9)
    present9.balanced_bits(present9.active_bits([5]), 7)
    present9.trail_exists(range(64), [3], 4)
    assert present9.balanced_bits(active, 9) == first


def test_fewer_rounds_in_the_same_model_match_a_fresh_model():
    simon = get("simon32")
    deep = IntegralSearch(simon, 12)
    for rounds in (3, 9, 11):
        fresh = IntegralSearch(simon, rounds)
        active = deep.active_bits([16])
        assert deep.balanced_bits(active, rounds) == fresh.balanced_bits(active)


def test_two_searches_are_independent():
    present, simon = IntegralSearch(get("present"), 9), IntegralSearch(get("simon32"), 3)
    assert present.balanced_bits(present.active_bits([1])) == [0, 4, 8, 12]
    assert simon.balanced_bits(range(1, 32)) == IntegralSearch(get("simon32"), 3).balanced_bits(range(1, 32))
    assert present.balanced_bits(present.active_bits([1])) == [0, 4, 8, 12]


def test_rounds_and_bits_outside_the_model_are_rejected():
    search = IntegralSearch(get("present"), 2)
    with pytest.raises(ValueError):
        search.is_balanced(0, range(64), 3)
    with pytest.raises(ValueError):
        search.is_balanced(64, range(64), 2)
    with pytest.raises(ValueError):
        search.balanced_bits([-1], 1)
    with pytest.raises(ValueError):
        IntegralSearch(get("present"), -1)


def test_trail_after_zero_rounds_is_the_identity():
    search = IntegralSearch(get("present"), 1)
    active = list(range(32))
    assert search.trail_exists(active, active, 0)
    assert not search.trail_exists(active[:-1], active, 0)
    assert search.trail_exists(iter(active), iter(active), 0)


def test_more_active_bits_never_lose_balanced_bits(present9):
    """A cube contains the smaller cubes it is made of, so its sums are sums of their sums."""
    fewer = present9.balanced_bits(present9.active_bits([1, 2]), 8)
    more = present9.balanced_bits(present9.active_bits([1]), 8)
    assert set(fewer) <= set(more) and fewer


def test_balanced_bits_agrees_with_bit_by_bit_queries():
    for name, rounds, constant in (("simon32", 10, [16]), ("skinny64", 6, [0]), ("gift64", 8, [3])):
        search = IntegralSearch(get(name), rounds)
        active = search.active_bits(constant)
        assert search.balanced_bits(active) == [b for b in range(search.size) if search.is_balanced(b, active)]


def test_distinguishers_with_two_constant_bits(present9):
    found = list(present9.distinguishers(9, constant_count=2, positions=range(30, 36)))
    assert found and all(len(d.constant) == 2 and set(d.constant) <= set(range(30, 36)) for d in found)
    assert all(d.balanced == tuple(present9.balanced_bits(present9.active_bits(d.constant), 9)) for d in found)


def test_unconsumed_scratch_bits_are_reported():
    cipher = Primitive("leaky", 4)
    temp = cipher.scratch(1)
    cipher.xor(temp[0], 0)
    with pytest.raises(ValueError):
        IntegralSearch(cipher, 1)

# ---------------------------------------------------------------------------------------------
# Soundness by brute force
# ---------------------------------------------------------------------------------------------


def toy_spn() -> Primitive:
    """12 bits: key, three PRESENT S-boxes, a bit permutation, a binary matrix on nibble 0."""
    cipher = Primitive("toy-spn", 12)
    cipher.add_key()
    cipher.sbox_layer(spn.PRESENT_SBOX, 4)
    cipher.permute([(5 * i + 3) % 12 for i in range(12)])
    cipher.linear([[1, 1, 0, 0], [0, 1, 1, 0], [0, 0, 1, 1], [0, 0, 0, 1]], [0, 1, 2, 3])
    return cipher


def toy_arx() -> Primitive:
    """Three 4-bit words: modular addition, modular key addition, rotation, XOR and an AND."""
    cipher = Primitive("toy-arx", 12)
    a, b, c = [0, 1, 2, 3], [4, 5, 6, 7], [8, 9, 10, 11]
    cipher.modular_add(a, b)
    cipher.add_key(c, modular=True)
    cipher.rotate_left(b, 1)
    cipher.xor_word(b, a)
    cipher.and_xor(c[0], a[1], b[2])
    cipher.xor_word(c, b)
    cipher.add_key(a)
    cipher.permute({p: q for p, q in zip(a + b + c, b + c + a, strict=False)})
    return cipher


def toy_feistel() -> Primitive:
    """8 bits: right ^= S(left ^ k) through a scratch register, a 3->2 S-box, then the swap."""
    cipher = Primitive("toy-feistel", 8)
    left, right = [4, 5, 6, 7], [0, 1, 2, 3]
    temp = cipher.scratch(4)
    cipher.xor_word(temp, left)
    cipher.add_key(temp)
    cipher.sbox(spn.GIFT_SBOX, temp)
    cipher.sbox((3, 1, 0, 2, 1, 3, 2, 0), temp[:3], temp[:2])
    cipher.modular_subtract(right[:2], temp[:2], consume=True)
    cipher.xor(right[2], temp[3])
    cipher.clear(temp[3:])
    cipher.xor(right[3], left[0])
    cipher.swap(left, right)
    return cipher


@pytest.mark.parametrize("build,rounds", [(toy_spn, 2), (toy_spn, 3), (toy_arx, 3), (toy_arx, 4),
                                          (toy_feistel, 4), (toy_feistel, 6)])
def test_balanced_bits_are_balanced_for_random_keys(build, rounds):
    cipher = build()
    search = IntegralSearch(cipher, rounds)
    rng = random.Random(f"{cipher.name}/{rounds}")
    width = cipher.key_bits_per_round()
    checked = 0
    for _ in range(6):
        active = sorted(rng.sample(range(cipher.size), rng.randint(2, cipher.size - 1)))
        balanced = search.balanced_bits(active, rounds)
        constant_values = rng.getrandbits(cipher.size)
        for _ in range(3):
            keys = [bits_of(rng.getrandbits(width), width) for _ in range(rounds)]
            total = 0
            for x in range(1 << len(active)):
                state = constant_values
                for k, bit in enumerate(active):
                    state = state & ~(1 << bit) | ((x >> k) & 1) << bit
                total ^= value_of(cipher.evaluate(bits_of(state, cipher.size), rounds, keys))
            assert all(not total >> b & 1 for b in balanced), (active, balanced, bin(total))
            checked += len(balanced)
    assert checked > 0


def test_incremental_and_fresh_solvers_agree():
    for name, rounds, constant in (("simon32", 9, 16), ("present", 5, 1), ("toy", 3, 0), ("speck32", 4, 3)):
        search = IntegralSearch(get(name), rounds)
        active = search.active_bits([constant])
        assert search.balanced_bits(active, rounds, fresh=True) == search.balanced_bits(active, rounds, fresh=False)
        # a mixture of both kinds of queries on one object stays consistent
        assert search.balanced_bits(active, rounds) == search.balanced_bits(active, rounds, fresh=False)


def test_and_with_a_known_zero_bit_cannot_swallow_a_one():
    """target ^= a & s with the scratch bit s zero: the product is the zero function, so a division
    value 1 at a must stay in a (it cannot vanish into the AND)."""
    cipher = Primitive("zero-and", 2)
    scratch = cipher.scratch(1)[0]
    cipher.and_xor(1, 0, scratch)
    search = IntegralSearch(cipher, 1)
    assert search.trail_exists([0], [0], 1)
    assert not search.trail_exists([0], [], 1)
    assert not search.trail_exists([0], [1], 1)
