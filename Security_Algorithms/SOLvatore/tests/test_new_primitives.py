"""QARMA-64, ACORN and the toy cipher."""

import random

import pytest

from solvatore.ciphers import get, spn, stream
from solvatore.layers import apply_columns, cell_mapping, rotation_circulant_rows
from solvatore.primitive import Primitive, bits_of, value_of

# ---------------------------------------------------------------------------------------------
# QARMA-64 against the test vectors of the specification (QARMA5, i.e. r = 5)
# ---------------------------------------------------------------------------------------------

H = (6, 5, 14, 15, 0, 1, 2, 3, 7, 12, 13, 4, 8, 9, 10, 11)
CONSTANTS = (0x0000000000000000, 0x13198A2E03707344, 0xA4093822299F31D0, 0x082EFA98EC4E6C89,
             0x452821E638D01377, 0xBE5466CF34E90C6C, 0xC0AC29B7C97C50DD, 0x3F84D5B5B5470917)
ALPHA = 0xC0AC29B7C97C50DD


def to_cells(word):
    """Specification word (cell 0 printed first, most significant) -> list of cells."""
    return [(word >> (60 - 4 * i)) & 0xF for i in range(16)]


def to_word(cells):
    return sum(c << (60 - 4 * i) for i, c in enumerate(cells))


def to_state(word):
    """Specification word -> integer state of the primitive (cell j at positions 4j..4j+3)."""
    return sum(c << (4 * i) for i, c in enumerate(to_cells(word)))


def from_state(state):
    return to_word([(state >> (4 * i)) & 0xF for i in range(16)])


def lfsr(x):
    return (x >> 1) | (((x ^ (x >> 1)) & 1) << 3)


def update_tweak(tweak):
    cells = [to_cells(tweak)[H[i]] for i in range(16)]
    for i in (0, 1, 3, 4, 8, 11, 13):
        cells[i] = lfsr(cells[i])
    return to_word(cells)


def qarma64(plaintext, tweak, w0, k0, rounds, sigma):
    """QARMA-64 whose full rounds (shuffle, mix, sub) are the description under test."""
    sbox = spn.QARMA_SBOXES[sigma]
    inverse_sbox = [sbox.index(i) for i in range(16)]
    forward = get(f"qarma64-s{sigma}")
    shuffle = Primitive("tau", 64)
    shuffle.permute(cell_mapping(spn.QARMA_TAU, 4))
    inverse_shuffle = Primitive("tau-1", 64)
    inverse_shuffle.permute(cell_mapping([spn.QARMA_TAU.index(i) for i in range(16)], 4))
    mix = Primitive("mix", 64)
    apply_columns(mix, rotation_circulant_rows(spn.QARMA_MIX, 4), spn.ROW_MAJOR_COLUMNS, 4)

    def apply(primitive, word, key=0):
        state = bits_of(to_state(word), 64)
        return from_state(value_of(primitive.evaluate_round(state, bits_of(to_state(key), 64))))

    def sub(word, table):
        return to_word([table[c] for c in to_cells(word)])

    def full_round(word, key):
        return apply(forward, word, key)

    def inverse_full_round(word, key):
        word = sub(word, inverse_sbox)
        return apply(inverse_shuffle, apply(mix, word)) ^ key

    w1 = ((w0 >> 1) | ((w0 & 1) << 63)) ^ (w0 >> 63)
    tweaks = [tweak]
    for _ in range(rounds):
        tweaks.append(update_tweak(tweaks[-1]))
    state = plaintext ^ w0
    for i in range(rounds):
        key = k0 ^ tweaks[i] ^ CONSTANTS[i]
        if i == 0:                                     # the short first round
            state = sub(state ^ key, sbox)
        else:
            state = full_round(state, key)
    state = full_round(state, w1 ^ tweaks[rounds])
    state = apply(inverse_shuffle, apply(mix, apply(shuffle, state)) ^ k0)         # reflector, k1 = k0
    state = inverse_full_round(state, w0 ^ tweaks[rounds])
    for i in range(rounds - 1, -1, -1):
        key = k0 ^ tweaks[i] ^ CONSTANTS[i] ^ ALPHA
        if i == 0:
            state = sub(state, inverse_sbox) ^ key
        else:
            state = inverse_full_round(state, key)
    return state ^ w1


@pytest.mark.parametrize("sigma,ciphertext", [
    (0, 0x3EE99A6C82AF0C38),
    (1, 0x544B0AB95BDA7C3A),
    (2, 0xC003B93999B33765),
])
def test_qarma5_64_test_vectors(sigma, ciphertext):
    plaintext, tweak = 0xFB623599DA6E8127, 0x477D469DEC0B8762
    w0, k0 = 0x84BE85CE9804E94B, 0xEC2802D4E0A488E9
    assert qarma64(plaintext, tweak, w0, k0, 5, sigma) == ciphertext


def test_qarma_sboxes_are_permutations_and_mix_is_an_involution():
    for table in spn.QARMA_SBOXES.values():
        assert sorted(table) == list(range(16))
    assert sorted(spn.QARMA_TAU) == list(range(16))
    mix = Primitive("mix", 64)
    apply_columns(mix, rotation_circulant_rows(spn.QARMA_MIX, 4), spn.ROW_MAJOR_COLUMNS, 4)
    state = bits_of(0x0123456789ABCDEF, 64)
    assert mix.evaluate(state, 2) == state


def test_qarma_rejects_unknown_sbox():
    with pytest.raises(ValueError):
        spn.qarma(3)

# ---------------------------------------------------------------------------------------------
# ACORN: the step written out on the register
# ---------------------------------------------------------------------------------------------


def maj(x, y, z):
    return (x & y) ^ (x & z) ^ (y & z)


def ch(x, y, z):
    return (x & y) ^ ((x ^ 1) & z)


def acorn_step(s, m):
    """One step of ACORN v3 with ca = cb = 1, straight from the specification."""
    s = list(s)
    s[289] ^= s[235] ^ s[230]
    s[230] ^= s[196] ^ s[193]
    s[193] ^= s[160] ^ s[154]
    s[154] ^= s[111] ^ s[107]
    s[107] ^= s[66] ^ s[61]
    s[61] ^= s[23] ^ s[0]
    ks = s[12] ^ s[154] ^ maj(s[235], s[61], s[193]) ^ ch(s[230], s[111], s[66])
    f = s[0] ^ s[107] ^ 1 ^ maj(s[244], s[23], s[160]) ^ s[196] ^ ks
    return s[1:] + [f ^ m], ks


def test_acorn_step_matches_the_specification():
    rng = random.Random(7)
    primitive = get("acorn")
    for _ in range(20):
        state = [rng.getrandbits(1) for _ in range(293)]
        m = rng.getrandbits(1)
        expected, _ = acorn_step(state, m)
        # the NOT of S_107 is a constant: the description leaves constants out, so compare modulo it
        got = primitive.evaluate_round(state, [m])
        assert got[:292] == expected[:292]
        assert got[292] ^ expected[292] == 1


def test_acorn_keeps_the_register_length():
    primitive = get("acorn")
    assert primitive.size == 293 and primitive.scratch_size == 2

# ---------------------------------------------------------------------------------------------
# The toy cipher
# ---------------------------------------------------------------------------------------------


def toy_round(value):
    cells = [spn.PRESENT_SBOX[(value >> (4 * i)) & 0xF] for i in range(4)]
    cells = [cells[[0, 2, 1, 3][i]] for i in range(4)]
    mixed = [cells[(i + 1) % 4] ^ cells[(i + 2) % 4] ^ cells[(i + 3) % 4] for i in range(4)]
    return sum(c << (4 * i) for i, c in enumerate(mixed))


@pytest.mark.parametrize("value", [0, 1, 0x1234, 0xFFFF, 0xA5C3])
def test_toy_round(value):
    primitive = get("toy")
    assert value_of(primitive.evaluate_round(bits_of(value, 16))) == toy_round(value)


def test_aliases():
    assert get("testcipher") is get("toy")
    assert get("qarma") is get("qarma64-s1")
    assert get("acorn") is get("ACORN")
    assert stream.acorn().size == 293


def test_acorn_iv_step_loads_the_register_bit():
    rng = random.Random(11)
    primitive = get("acorn-iv")
    assert primitive.size == 293 + 128
    for _ in range(10):
        state = [rng.getrandbits(1) for _ in range(293)]
        iv = [rng.getrandbits(1) for _ in range(128)]
        expected, _ = acorn_step(state, iv[0])
        got = primitive.evaluate_round(state + iv)
        assert got[:292] == expected[:292] and got[292] ^ expected[292] == 1
        assert got[293:] == iv[1:] + [0]


def test_acorn_iv_bits_can_be_active():
    from solvatore import IntegralSearch
    search = IntegralSearch(get("acorn-iv"), 1)
    assert not search.is_balanced(292, [293], 1)       # S_292 = f + IV_0: the active bit IV_0 reaches it
    assert search.is_balanced(0, [293], 1)             # S_0 of the next state is S_1: no IV involved
    assert search.trail_exists([293], [292], 1)
    # with the whole register active the sum over 2^128 IV values of S_292 is zero
    assert search.is_balanced(292, range(293, 293 + 128), 1)
