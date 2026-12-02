"""MISTY1: RFC 2994 test vectors through the description, the S-boxes, and a small search."""

import pytest

from solvatore import IntegralSearch
from solvatore.ciphers import get, misty
from solvatore.ciphers.misty_tables import S7, S9
from solvatore.division import algebraic_degree
from solvatore.primitive import bits_of, value_of


def fi(x, key):
    """FI of the RFC, on integers."""
    d9, d7 = x >> 7, x & 0x7F
    d9 = S9[d9] ^ d7
    d7 = (S7[d7] ^ d9) & 0x7F
    d7 ^= key >> 9
    d9 ^= key & 0x1FF
    d9 = S9[d9] ^ d7
    return (d7 << 9) | d9


def expand_key(key_bytes):
    ek = [(key_bytes[2 * i] << 8) | key_bytes[2 * i + 1] for i in range(8)]
    ek += [fi(ek[i], ek[(i + 1) % 8]) for i in range(8)]
    return ek


def fi_material(key):
    return bits_of(key >> 9, 7) + bits_of(key & 0x1FF, 9)


def fo_material(ek, k):
    """EK[k], FI key, EK[k+2], FI key, EK[k+7], FI key, EK[k+4] as the model consumes them."""
    return (bits_of(ek[k], 16) + fi_material(ek[(k + 5) % 8 + 8]) + bits_of(ek[(k + 2) % 8], 16)
            + fi_material(ek[(k + 1) % 8 + 8]) + bits_of(ek[(k + 7) % 8], 16)
            + fi_material(ek[(k + 3) % 8 + 8]) + bits_of(ek[(k + 4) % 8], 16))


def fl_material(ek, k):
    """The AND key and the OR key of FL(., k)."""
    if k % 2 == 0:
        return bits_of(ek[k // 2], 16) + bits_of(ek[(k // 2 + 6) % 8 + 8], 16)
    return bits_of(ek[((k - 1) // 2 + 2) % 8 + 8], 16) + bits_of(ek[((k - 1) // 2 + 4) % 8], 16)


def encrypt_block(key_bytes, block):
    """Four steps of the description (FL layer and two rounds each) and the final FL layer."""
    ek = expand_key(key_bytes)
    step, last = get("misty1"), misty.fl_layer()
    state = bits_of(int.from_bytes(block, "big"), 64)
    for r in range(4):
        material = (fl_material(ek, 2 * r) + fl_material(ek, 2 * r + 1)
                    + fo_material(ek, 2 * r) + fo_material(ek, 2 * r + 1))
        state = step.evaluate_round(state, material)
    state = last.evaluate_round(state, fl_material(ek, 8) + fl_material(ek, 9))
    value = value_of(state)
    d0, d1 = value >> 32, value & 0xFFFFFFFF
    return ((d1 << 32) | d0).to_bytes(8, "big")                # C = D1 << 32 | D0


KEY = bytes.fromhex("00112233445566778899aabbccddeeff")
PLAINTEXT = bytes.fromhex("0123456789abcdeffedcba9876543210")


def test_rfc2994_ecb_example():
    expected = bytes.fromhex("8b1da5f56ab3d07c04b68240b13be95d")
    got = encrypt_block(KEY, PLAINTEXT[:8]) + encrypt_block(KEY, PLAINTEXT[8:])
    assert got == expected


def test_rfc2994_cbc_example():
    iv = bytes.fromhex("0102030405060708")
    first = encrypt_block(KEY, bytes(a ^ b for a, b in zip(PLAINTEXT[:8], iv, strict=True)))
    second = encrypt_block(KEY, bytes(a ^ b for a, b in zip(PLAINTEXT[8:], first, strict=True)))
    assert first + second == bytes.fromhex("461c1e879c18c27fb9adf2d80c89031f")


def test_fo_only_description_is_two_fo_rounds():
    step = get("misty1-fo")
    ek = expand_key(KEY)
    state = 0x0123456789ABCDEF
    d0, d1 = state >> 32, state & 0xFFFFFFFF

    def fo(value, k):
        t0, t1 = value >> 16, value & 0xFFFF
        t0 = fi(t0 ^ ek[k], ek[(k + 5) % 8 + 8]) ^ t1
        t1 = fi(t1 ^ ek[(k + 2) % 8], ek[(k + 1) % 8 + 8]) ^ t0
        t0 = fi(t0 ^ ek[(k + 7) % 8], ek[(k + 3) % 8 + 8]) ^ t1
        t1 ^= ek[(k + 4) % 8]
        return (t1 << 16) | t0

    d1 ^= fo(d0, 0)
    d0 ^= fo(d1, 1)
    material = fo_material(ek, 0) + fo_material(ek, 1)
    assert value_of(step.evaluate_round(bits_of(state, 64), material)) == (d0 << 32) | d1


def test_sboxes_of_the_rfc():
    assert sorted(S7) == list(range(128)) and sorted(S9) == list(range(512))
    assert S7[:4] == (0x1B, 0x32, 0x33, 0x5A) and S9[:3] == (0x1C3, 0x0CB, 0x153) and S9[-1] == 0x1C2
    for table, bits, degree in ((S7, 7, 3), (S9, 9, 2)):
        assert max(algebraic_degree([(table[x] >> b) & 1 for x in range(1 << bits)]) for b in range(bits)) == degree


@pytest.mark.parametrize("name", ["misty1", "misty1-fo"])
def test_key_material_size(name):
    expected = 288 if name == "misty1" else 224
    assert get(name).key_bits_per_round() == expected


def test_search_on_the_description():
    for name in ("misty1", "misty1-fo"):
        search = IntegralSearch(get(name), 2)
        # with bit 40 constant, four rounds of MISTY1 (two steps) still have every output bit balanced
        assert search.balanced_bits(search.active_bits([40]), 2) == list(range(64))
    # a single active bit reaches itself (the other half of the block is copied unchanged)
    assert not search.is_balanced(32, [32], 1)


def test_keyed_and_or_model_is_sound_by_brute_force():
    """The FL pattern on 3-bit halves: d1 ^= d0 & k1; d0 ^= d1 | k2, two such layers with key-dependent
    S-boxes between them. Every bit the model calls balanced XORs to zero over the cube for random keys."""
    import random

    from solvatore import Primitive

    cipher = Primitive("mini-fl", 6)
    scratch = cipher.scratch(3)
    d1, d0 = [0, 1, 2], [3, 4, 5]
    for _ in range(2):
        cipher.load_key(scratch)
        for i in range(3):
            cipher.and_xor(d1[i], d0[i], scratch[i])
        cipher.clear(scratch)
        cipher.load_key(scratch)
        for i in range(3):
            cipher.xor(d0[i], d1[i], scratch[i])
            cipher.and_xor(d0[i], d1[i], scratch[i])
        cipher.clear(scratch)
        cipher.sbox((0, 3, 5, 6, 7, 4, 2, 1), d0)
        cipher.sbox((0, 3, 5, 6, 7, 4, 2, 1), d1)
        cipher.permute({0: 3, 3: 0})
    rounds = 3
    search = IntegralSearch(cipher, rounds)
    rng = random.Random(4)
    keys = [[[rng.getrandbits(1) for _ in range(cipher.key_bits_per_round())] for _ in range(rounds)] for _ in range(8)]
    for constant in range(6):
        active = [i for i in range(6) if i != constant]
        for r in range(1, rounds + 1):
            balanced = search.balanced_bits(active, r)
            for key in keys:
                total = 0
                for x in range(64):
                    if x >> constant & 1:
                        continue
                    total ^= value_of(cipher.evaluate(bits_of(x, 6), r, key))
                assert all(not total >> b & 1 for b in balanced), (constant, r, balanced)
