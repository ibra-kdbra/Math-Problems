"""Descriptions without a test vector here, compared with word-level reference implementations
written directly from the specifications on random states (round keys and constants zero), and
properties of the diffusion matrices."""

import random

import pytest

from solvatore.ciphers import arx, spn, stream
from solvatore.layers import gf_matrix_power, gf_multiply, is_mds, serial_matrix
from solvatore.primitive import bits_of, value_of

RNG = random.Random(20261201)


def one_round(primitive, value):
    return value_of(primitive.evaluate_round(bits_of(value, primitive.size)))


def nibbles(value, count):
    return [(value >> (4 * i)) & 0xF for i in range(count)]


def from_nibbles(cells):
    return sum(v << (4 * i) for i, v in enumerate(cells))


def rectangle_reference(value):
    rows = [(value >> (16 * r)) & 0xFFFF for r in range(4)]
    out = [0, 0, 0, 0]
    for j in range(16):
        column = sum(((rows[r] >> j) & 1) << r for r in range(4))
        y = spn.RECTANGLE_SBOX[column]
        for r in range(4):
            out[r] |= ((y >> r) & 1) << j
    rol = lambda x, s: ((x << s) | (x >> (16 - s))) & 0xFFFF
    out = [out[0], rol(out[1], 1), rol(out[2], 12), rol(out[3], 13)]
    return sum(w << (16 * r) for r, w in enumerate(out))


def midori64_reference(value):
    cells = [spn.MIDORI_SBOX[c] for c in nibbles(value, 16)]
    cells = [cells[spn.MIDORI_SHUFFLE[i]] for i in range(16)]
    mixed = []
    for column in range(4):
        group = cells[4 * column:4 * column + 4]
        mixed += [group[(r + 1) % 4] ^ group[(r + 2) % 4] ^ group[(r + 3) % 4] for r in range(4)]
    return from_nibbles(mixed)


def mantis_reference(value):
    cells = [spn.MIDORI_SBOX[c] for c in nibbles(value, 16)]
    cells = [cells[spn.MANTIS_PERMUTATION[i]] for i in range(16)]
    out = cells[:]
    for c in range(4):
        column = [cells[c + 4 * r] for r in range(4)]
        for r in range(4):
            out[c + 4 * r] = column[(r + 1) % 4] ^ column[(r + 2) % 4] ^ column[(r + 3) % 4]
    return from_nibbles(out)


def photon100_reference(value):
    """AddConstants left out; MixColumnsSerial applied as five steps of the serial matrix."""
    d, row = 5, (1, 2, 9, 9, 2)
    cells = [spn.PRESENT_SBOX[c] for c in nibbles(value, 25)]
    grid = [[cells[d * r + c] for c in range(d)] for r in range(d)]
    grid = [[grid[r][(c + r) % d] for c in range(d)] for r in range(d)]
    for c in range(d):
        column = [grid[r][c] for r in range(d)]
        for _ in range(d):
            last = 0
            for z, x in zip(row, column, strict=False):
                last ^= gf_multiply(z, x, 0x13)
            column = column[1:] + [last]
        for r in range(d):
            grid[r][c] = column[r]
    return from_nibbles([grid[r][c] for r in range(d) for c in range(d)])


def spongent88_reference(value):
    state = from_nibbles([spn.SPONGENT_SBOX[c] for c in nibbles(value, 22)])
    out = 0
    for j in range(88):
        target = 87 if j == 87 else j * 22 % 87
        out |= ((state >> j) & 1) << target
    return out


@pytest.mark.parametrize("build,reference", [
    (spn.rectangle, rectangle_reference),
    (spn.midori64, midori64_reference),
    (spn.mantis_round, mantis_reference),
    (lambda: spn.photon(100), photon100_reference),
    (lambda: spn.spongent(88), spongent88_reference),
])
def test_spn_round_matches_reference(build, reference):
    primitive = build()
    for _ in range(20):
        value = RNG.getrandbits(primitive.size)
        assert one_round(primitive, value) == reference(value)


def words(value, count, width):
    return [(value >> (width * i)) & ((1 << width) - 1) for i in range(count)]


def join(ws, width):
    return sum(w << (width * i) for i, w in enumerate(ws))


def norx_reference(value, w):
    mask = (1 << w) - 1
    r0, r1, r2, r3 = arx.NORX_ROTATIONS[w]
    ror = lambda x, r: ((x >> r) | (x << (w - r))) & mask
    h = lambda x, y: (x ^ y) ^ (((x & y) << 1) & mask)
    s = words(value, 16, w)
    for a, b, c, d in arx.CHACHA_COLUMNS + arx.CHACHA_DIAGONALS:
        s[a] = h(s[a], s[b])
        s[d] = ror(s[a] ^ s[d], r0)
        s[c] = h(s[c], s[d])
        s[b] = ror(s[b] ^ s[c], r1)
        s[a] = h(s[a], s[b])
        s[d] = ror(s[a] ^ s[d], r2)
        s[c] = h(s[c], s[d])
        s[b] = ror(s[b] ^ s[c], r3)
    return join(s, w)


def chaskey_reference(value):
    m = 0xFFFFFFFF
    rol = lambda x, r: ((x << r) | (x >> (32 - r))) & m
    v0, v1, v2, v3 = words(value, 4, 32)
    v0 = (v0 + v1) & m
    v1 = rol(v1, 5)
    v1 ^= v0
    v0 = rol(v0, 16)
    v2 = (v2 + v3) & m
    v3 = rol(v3, 8)
    v3 ^= v2
    v0 = (v0 + v3) & m
    v3 = rol(v3, 13)
    v3 ^= v0
    v2 = (v2 + v1) & m
    v1 = rol(v1, 7)
    v1 ^= v2
    v2 = rol(v2, 16)
    return join([v0, v1, v2, v3], 32)


@pytest.mark.parametrize("w", [32, 64])
def test_norx_round_matches_reference(w):
    primitive = arx.norx(w)
    for _ in range(5):
        value = RNG.getrandbits(primitive.size)
        assert one_round(primitive, value) == norx_reference(value, w)


def test_chaskey_round_matches_reference():
    primitive = arx.chaskey()
    for _ in range(20):
        value = RNG.getrandbits(128)
        assert one_round(primitive, value) == chaskey_reference(value)


def trivium_reference(s, kind):
    """s[1..n] as a list with a dummy s[0]; kind is 'trivium', 'bivium' or 'kreyvium'."""
    s = s[:]
    if kind == "bivium":
        t1 = s[66] ^ s[93] ^ (s[91] & s[92]) ^ s[171]
        t2 = s[162] ^ s[177] ^ (s[175] & s[176]) ^ s[69]
        return [0, t2] + s[1:93] + [t1] + s[94:177]
    key, iv = (s[289:417], s[417:545]) if kind == "kreyvium" else ([0], [0])
    t1 = s[66] ^ s[93] ^ (s[91] & s[92]) ^ s[171] ^ iv[0]
    t2 = s[162] ^ s[177] ^ (s[175] & s[176]) ^ s[264]
    t3 = s[243] ^ s[288] ^ (s[286] & s[287]) ^ s[69] ^ key[0]
    out = [0, t3] + s[1:93] + [t1] + s[94:177] + [t2] + s[178:288]
    if kind == "kreyvium":
        out += key[1:] + key[:1] + iv[1:] + iv[:1]
    return out


@pytest.mark.parametrize("kind,build", [("trivium", stream.trivium), ("bivium", stream.bivium),
                                        ("kreyvium", stream.kreyvium)])
def test_trivium_family_clock_matches_reference(kind, build):
    primitive = build()
    for _ in range(20):
        bits = [RNG.getrandbits(1) for _ in range(primitive.size)]
        expected = trivium_reference([0] + bits, kind)[1:]
        assert primitive.evaluate_round(bits) == expected


def grain128a_reference(b, s):
    y = (b[12] & s[8]) ^ (s[13] & s[20]) ^ (b[95] & s[42]) ^ (s[60] & s[79]) ^ (b[12] & b[95] & s[94])
    y ^= s[93]
    for j in stream.GRAIN_LINEAR_NFSR:
        y ^= b[j]
    f = s[0] ^ s[7] ^ s[38] ^ s[70] ^ s[81] ^ s[96]
    g = (s[0] ^ b[0] ^ b[26] ^ b[56] ^ b[91] ^ b[96] ^ (b[3] & b[67]) ^ (b[11] & b[13]) ^ (b[17] & b[18]) ^
         (b[27] & b[59]) ^ (b[40] & b[48]) ^ (b[61] & b[65]) ^ (b[68] & b[84]) ^ (b[22] & b[24] & b[25]) ^
         (b[70] & b[78] & b[82]) ^ (b[88] & b[92] & b[93] & b[95]))
    return b[1:] + [g ^ y], s[1:] + [f ^ y]


def test_grain128a_clock_matches_reference():
    primitive = stream.grain128a()
    for _ in range(50):
        bits = [RNG.getrandbits(1) for _ in range(256)]
        b, s = grain128a_reference(bits[:128], bits[128:])
        assert primitive.evaluate_round(bits) == b + s


def test_led_and_photon_matrices_are_mds():
    led = gf_matrix_power(serial_matrix(spn.LED_ROW), 4, 0x13)
    assert led == [[4, 1, 2, 2], [8, 6, 5, 6], [0xB, 0xE, 0xA, 9], [2, 2, 0xF, 0xB]]
    assert is_mds(led, 0x13)
    for d, s, row in spn.PHOTON_VERSIONS.values():
        assert is_mds(gf_matrix_power(serial_matrix(row), d, 0x13 if s == 4 else 0x11B), 0x13 if s == 4 else 0x11B)


def test_aes_mixcolumns_is_mds():
    assert is_mds(spn.AES_MIX, 0x11B)
