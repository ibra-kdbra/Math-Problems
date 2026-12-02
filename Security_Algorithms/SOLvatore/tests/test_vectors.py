"""The cipher descriptions, run on concrete bits, reproduce published test vectors.

Each test supplies what the descriptions leave out on purpose (key schedule, round constants,
whitening, the special first or last round) and drives the description's own round function
through ``Primitive.evaluate``. A wrong S-box entry, bit order or rotation would change the
ciphertext.
"""

import hashlib

import pytest

from solvatore.ciphers import arx, feistel, permutations, spn
from solvatore.primitive import bits_of, value_of

M16, M32 = 0xFFFF, 0xFFFFFFFF


def run(primitive, value, keys):
    """Apply len(keys) rounds; keys[r] is the integer whose bits (least significant first) feed
    the key operations of round r in order."""
    width = primitive.key_bits_per_round()
    state = primitive.evaluate(bits_of(value, primitive.size), len(keys), [bits_of(k, width) for k in keys])
    return value_of(state)


def lfsr6(state):
    """The 6-bit round-constant LFSR of SKINNY, GIFT and LED: shift left, feed rc5 ^ rc4 ^ 1."""
    return ((state << 1) | (((state >> 5) ^ (state >> 4) ^ 1) & 1)) & 0x3F


def nibble_reverse(value, count=16):
    return sum(((value >> (4 * (count - 1 - i))) & 0xF) << (4 * i) for i in range(count))

# ---------------------------------------------------------------------------------------------
# SPN
# ---------------------------------------------------------------------------------------------


def present80(plaintext, key):
    round_keys = []
    for i in range(1, 33):
        round_keys.append(key >> 16)
        key = ((key << 61) | (key >> 19)) & ((1 << 80) - 1)
        key = (spn.PRESENT_SBOX[key >> 76] << 76) | (key & ((1 << 76) - 1))
        key ^= i << 15
    return run(spn.present(), plaintext, round_keys[:31]) ^ round_keys[31]


@pytest.mark.parametrize("plaintext,key,ciphertext", [
    (0, 0, 0x5579C1387B228445),
    ((1 << 64) - 1, (1 << 80) - 1, 0x3333DCD3213210D2),
])
def test_present(plaintext, key, ciphertext):
    assert present80(plaintext, key) == ciphertext


def gift(size, plaintext, key):
    rounds = 28 if size == 64 else 40
    k = [(key >> (16 * i)) & M16 for i in range(8)]
    ror = lambda x, r: ((x >> r) | (x << (16 - r))) & M16
    cipher, state, constant = spn.gift(size), plaintext, 0
    for _ in range(rounds):
        constant = lfsr6(constant)
        material = 0
        if size == 64:
            u, v, u_at, v_at = k[1], k[0], 1, 0
        else:
            u, v, u_at, v_at = k[5] << 16 | k[4], k[1] << 16 | k[0], 2, 1
        for i in range(size // 4):
            material |= ((u >> i) & 1) << (4 * i + u_at) | ((v >> i) & 1) << (4 * i + v_at)
        for i in range(6):
            material |= ((constant >> i) & 1) << (4 * i + 3)
        material |= 1 << (size - 1)
        state = run(cipher, state, [material])
        k = k[2:] + [ror(k[0], 12), ror(k[1], 2)]
    return state


def test_gift64():
    assert gift(64, 0, 0) == 0xF62BC3EF34F775AC


def test_gift128():
    assert gift(128, 0, 0) == 0xCD0BD738388AD3F668B15A36CEB6FF92


SKINNY_TWEAKEY_PERMUTATION = [9, 15, 8, 13, 10, 14, 12, 11, 0, 1, 2, 3, 4, 5, 6, 7]


def skinny(size, plaintext_hex, key_hex):
    """SKINNY-64-64 (32 rounds) or SKINNY-128-128 (40 rounds); cell 0 is printed first."""
    if size == 64:
        cells = [int(c, 16) for c in plaintext_hex]
        tweakey = [int(c, 16) for c in key_hex]
        rounds, b = 32, 4
    else:
        cells, tweakey, rounds, b = list(bytes.fromhex(plaintext_hex)), list(bytes.fromhex(key_hex)), 40, 8
    state = sum(v << (b * i) for i, v in enumerate(cells))
    cipher, constant = spn.skinny(size), 0
    for _ in range(rounds):
        constant = lfsr6(constant)
        material = tweakey[:8] + [0] * 8
        material[0] ^= constant & 0xF
        material[4] ^= constant >> 4
        material[8] ^= 0x2
        state = run(cipher, state, [sum(v << (b * i) for i, v in enumerate(material))])
        tweakey = [tweakey[SKINNY_TWEAKEY_PERMUTATION[i]] for i in range(16)]
    out = [(state >> (b * i)) & ((1 << b) - 1) for i in range(16)]
    return "".join(f"{v:x}" for v in out) if b == 4 else bytes(out).hex()


def test_skinny64():
    assert skinny(64, "06034f957724d19d", "f5269826fc681238") == "bb39dfb2429b8ac7"


def test_skinny128():
    assert skinny(128, "f20adb0eb08b648a3b2eeed1f0adda14", "4f55cfb0520cac52fd92c15f37073e93") == \
        "22ff30d498ea62d7e45b476e33675b74"


def led64(plaintext, key):
    """LED-64: 8 steps of 4 rounds, the key added before every step and at the end."""
    state, k = nibble_reverse(plaintext), nibble_reverse(key)
    cipher, constant = spn.led(), 0
    state ^= k
    for _ in range(8):
        for _ in range(4):
            constant = lfsr6(constant)
            material = 0
            for row, first in enumerate((4, 5, 2, 3)):     # key size 64 = 0x40 in column 0
                second = (constant >> 3) & 7 if row % 2 == 0 else constant & 7
                material |= first << (16 * row) | second << (16 * row + 4)
            state = run(cipher, state, [material])
        state ^= k
    return nibble_reverse(state)


@pytest.mark.parametrize("plaintext,key,ciphertext", [
    (0, 0, 0x39C2401003A0C798),
    (0x0123456789ABCDEF, 0x0123456789ABCDEF, 0xA003551E3893FC58),
])
def test_led(plaintext, key, ciphertext):
    assert led64(plaintext, key) == ciphertext


PRINCE_CONSTANTS = [
    0x0000000000000000, 0x13198A2E03707344, 0xA4093822299F31D0, 0x082EFA98EC4E6C89, 0x452821E638D01377,
    0xBE5466CF34E90C6C, 0x7EF84F78FD955CB1, 0x85840851F1AC43AA, 0xC882D32F25323C54, 0x64A51195E0E3610D,
    0xD3B5A399CA0C2399, 0xC0AC29B7C97C50DD,
]


@pytest.mark.parametrize("plaintext,k0,k1,ciphertext", [
    (0, 0, 0, 0x818665AA0D02DFDA),
    ((1 << 64) - 1, 0, 0, 0x604AE6CA03C20ADA),
    (0, (1 << 64) - 1, 0, 0x9FB51935FC3DF524),
    (0, 0, (1 << 64) - 1, 0x78A54CBE737BB7EF),
    (0x0123456789ABCDEF, 0, 0xFEDCBA9876543210, 0xAE25AD3CA8FA9CCF),
])
def test_prince(plaintext, k0, k1, ciphertext):
    k0_prime = (((k0 >> 1) | (k0 << 63)) & ((1 << 64) - 1)) ^ (k0 >> 63)
    material = sum((k1 ^ c) << (64 * i) for i, c in enumerate(PRINCE_CONSTANTS))
    assert run(spn.prince(5, 5), plaintext ^ k0, [material]) ^ k0_prime == ciphertext


def aes128_round_keys(key):
    words = [list(key[4 * i:4 * i + 4]) for i in range(4)]
    rcon = 1
    for i in range(4, 44):
        t = words[i - 1][:]
        if i % 4 == 0:
            t = [spn.AES_SBOX[b] for b in t[1:] + t[:1]]
            t[0] ^= rcon
            rcon = (rcon << 1) ^ (0x11B if rcon & 0x80 else 0)
        words.append([a ^ b for a, b in zip(words[i - 4], t, strict=False)])
    return [int.from_bytes(bytes(sum(words[4 * r:4 * r + 4], [])), "little") for r in range(11)]


def test_aes128_fips197():
    keys = aes128_round_keys(bytes.fromhex("000102030405060708090a0b0c0d0e0f"))
    state = int.from_bytes(bytes.fromhex("00112233445566778899aabbccddeeff"), "little") ^ keys[0]
    state = run(spn.aes(), state, keys[1:10])
    state = run(spn.aes(mix_columns=False), state, keys[10:])
    assert state.to_bytes(16, "little").hex() == "69c4e0d86a7b0430d8cdb78070b4c55a"


def test_skinny128_sbox_starts_as_published():
    assert spn.SKINNY8_SBOX[:16] == (0x65, 0x4C, 0x6A, 0x42, 0x4B, 0x63, 0x43, 0x6B,
                                     0x55, 0x75, 0x5A, 0x7A, 0x53, 0x73, 0x5B, 0x7B)


def test_skinny64_sbox():
    assert spn.SKINNY4_SBOX == tuple(int(c, 16) for c in "c6901a2b385d4e7f")

# ---------------------------------------------------------------------------------------------
# Feistel and ARX
# ---------------------------------------------------------------------------------------------

SIMON_Z = {
    0: "11111010001001010110000111001101111101000100101011000011100110",
    3: "11011011101011000110010111100000010010001010011100110100001111",
}


def simon_round_keys(key_words, n, m, rounds, z):
    ror = lambda x, r: ((x >> r) | (x << (n - r))) & ((1 << n) - 1)
    k = list(key_words)
    for i in range(m, rounds):
        t = ror(k[i - 1], 3)
        if m == 4:
            t ^= k[i - 3]
        t ^= ror(t, 1)
        k.append((~k[i - m] & ((1 << n) - 1)) ^ t ^ int(SIMON_Z[z][(i - m) % 62]) ^ 3)
    return k[:rounds]


def test_simon32_64():
    keys = simon_round_keys([0x0100, 0x0908, 0x1110, 0x1918], 16, 4, 32, 0)
    assert run(feistel.simon(32), 0x65656877, keys) == 0xC69BE9BB


def test_simon64_128():
    keys = simon_round_keys([0x03020100, 0x0B0A0908, 0x13121110, 0x1B1A1918], 32, 4, 44, 3)
    assert run(feistel.simon(64), 0x656B696C20646E75, keys) == 0x44C8FC20B9DFA07A


def test_simeck32_64():
    rol = lambda x, r: ((x << r) | (x >> (16 - r))) & M16
    t, k, keys = [0x0908, 0x1110, 0x1918], [0x0100], []
    for i in range(32):
        keys.append(k[i])
        k.append(t[i])
        t.append(k[i] ^ (t[i] & rol(t[i], 5)) ^ rol(t[i], 1) ^ 0xFFFC ^ ((0x9A42BB1F >> i) & 1))
    assert run(feistel.simeck(32), 0x65656877, keys) == 0x770D2C76


def speck_round_keys(k0, l_words, n, rounds, alpha, beta):
    mask = (1 << n) - 1
    k, words = [k0], list(l_words)
    for i in range(rounds - 1):
        words.append(((k[i] + (((words[i] >> alpha) | (words[i] << (n - alpha))) & mask)) & mask) ^ i)
        k.append((((k[i] << beta) | (k[i] >> (n - beta))) & mask) ^ words[-1])
    return k


def test_speck32_64():
    keys = speck_round_keys(0x0100, [0x0908, 0x1110, 0x1918], 16, 22, 7, 2)
    assert run(arx.speck(32), 0x6574694C, keys) == 0xA86842F2


def test_speck64_128():
    keys = speck_round_keys(0x03020100, [0x0B0A0908, 0x13121110, 0x1B1A1918], 32, 27, 8, 3)
    assert run(arx.speck(64), 0x3B7265747475432D, keys) == 0x8C6FA548454E028B


def test_twine80():
    def con(i):
        value = 1
        for _ in range(i - 1):
            value <<= 1
            if value & 0x40:
                value ^= 0x43
        return value

    wk = [(0x00112233445566778899 >> (4 * (19 - i))) & 0xF for i in range(20)]
    sbox, round_keys = feistel.TWINE_SBOX, []
    for i in range(1, 37):
        round_keys.append(sum(wk[j] << (4 * n) for n, j in enumerate((1, 3, 4, 6, 13, 14, 15, 16))))
        c = con(i)
        wk[1] ^= sbox[wk[0]]
        wk[4] ^= sbox[wk[16]]
        wk[7] ^= c >> 3
        wk[19] ^= c & 7
        wk[0:4] = wk[1:4] + wk[0:1]
        wk = wk[4:] + wk[:4]
    state = run(feistel.twine(), nibble_reverse(0x0123456789ABCDEF), round_keys)
    nibbles = [(state >> (4 * h)) & 0xF for h in range(16)]
    nibbles = [nibbles[feistel.TWINE_SHUFFLE[h]] for h in range(16)]   # no shuffle in the last round
    assert sum(v << (4 * (15 - h)) for h, v in enumerate(nibbles)) == 0x7C1F0F80B1DF9C28


@pytest.mark.parametrize("plaintext,key,ciphertext", [
    (0, 0, 0xC218185308E75BCD),
    (0x0123456789ABCDEF, 0x0123456789ABCDEFFEDC, 0x4B7179D8EBEE0C26),
])
def test_lblock(plaintext, key, ciphertext):
    round_keys = []
    for i in range(1, 33):
        round_keys.append(key >> 48)
        key = ((key << 29) | (key >> 51)) & ((1 << 80) - 1)
        top = key >> 72
        top = feistel.LBLOCK_SBOXES[9][top >> 4] << 4 | feistel.LBLOCK_SBOXES[8][top & 0xF]
        key = (top << 72 | (key & ((1 << 72) - 1))) ^ (i << 46)
    state = run(feistel.lblock(), plaintext, round_keys)
    assert (state & M32) << 32 | state >> 32 == ciphertext


DES_IP = [58, 50, 42, 34, 26, 18, 10, 2, 60, 52, 44, 36, 28, 20, 12, 4, 62, 54, 46, 38, 30, 22, 14, 6,
          64, 56, 48, 40, 32, 24, 16, 8, 57, 49, 41, 33, 25, 17, 9, 1, 59, 51, 43, 35, 27, 19, 11, 3,
          61, 53, 45, 37, 29, 21, 13, 5, 63, 55, 47, 39, 31, 23, 15, 7]
DES_PC1 = [57, 49, 41, 33, 25, 17, 9, 1, 58, 50, 42, 34, 26, 18, 10, 2, 59, 51, 43, 35, 27, 19, 11, 3,
           60, 52, 44, 36, 63, 55, 47, 39, 31, 23, 15, 7, 62, 54, 46, 38, 30, 22, 14, 6, 61, 53, 45, 37,
           29, 21, 13, 5, 28, 20, 12, 4]
DES_PC2 = [14, 17, 11, 24, 1, 5, 3, 28, 15, 6, 21, 10, 23, 19, 12, 4, 26, 8, 16, 7, 27, 20, 13, 2,
           41, 52, 31, 37, 47, 55, 30, 40, 51, 45, 33, 48, 44, 49, 39, 56, 34, 53, 46, 42, 50, 36, 29, 32]


def pick_bits(value, table, width):
    """Bit selection with 1-based, most-significant-first indices."""
    out = 0
    for source in table:
        out = out << 1 | (value >> (width - source)) & 1
    return out


def test_des():
    cd = pick_bits(0x133457799BBCDFF1, DES_PC1, 64)
    c, d, round_keys = cd >> 28, cd & 0xFFFFFFF, []
    for shift in (1, 1, 2, 2, 2, 2, 2, 2, 1, 2, 2, 2, 2, 2, 2, 1):
        c = ((c << shift) | (c >> (28 - shift))) & 0xFFFFFFF
        d = ((d << shift) | (d >> (28 - shift))) & 0xFFFFFFF
        round_keys.append(pick_bits(c << 28 | d, DES_PC2, 56))
    state = run(feistel.des(), pick_bits(0x0123456789ABCDEF, DES_IP, 64), round_keys)
    state = (state & M32) << 32 | state >> 32                     # no swap after round 16
    final = [DES_IP.index(i) + 1 for i in range(1, 65)]
    assert pick_bits(state, final, 64) == 0x85E813540F0AB405


def test_sm4():
    rol = lambda x, r: ((x << r) | (x >> (32 - r))) & M32
    tau = lambda a: int.from_bytes(bytes(feistel.SM4_SBOX[b] for b in a.to_bytes(4, "big")), "big")
    value = 0x0123456789ABCDEFFEDCBA9876543210
    fk = [0xA3B1BAC6, 0x56AA3350, 0x677D9197, 0xB27022DC]
    ck = [int.from_bytes(bytes((4 * i + j) * 7 % 256 for j in range(4)), "big") for i in range(32)]
    k = [((value >> (96 - 32 * i)) & M32) ^ fk[i] for i in range(4)]
    for i in range(32):
        b = tau(k[i + 1] ^ k[i + 2] ^ k[i + 3] ^ ck[i])
        k.append(k[i] ^ b ^ rol(b, 13) ^ rol(b, 23))
    state = run(feistel.sm4(), value, k[4:])
    words = [(state >> (96 - 32 * i)) & M32 for i in range(4)]
    assert words[::-1] == [0x681EDF34, 0xD206965E, 0x86B3E94F, 0x536E4246]


def test_skipjack():
    cv = bytes.fromhex("00998877665544332211")
    rule_a, rule_b = feistel.skipjack("A"), feistel.skipjack("B")
    state = 0x33221100DDCCBBAA
    for k in range(32):
        g = sum(cv[(4 * k + i) % 10] << (8 * i) for i in range(4))
        counter = k + 1
        if (k // 8) % 2 == 0:
            state = run(rule_a, state, [g | counter << 32])
        else:
            state = run(rule_b, state, [counter | g << 16])
    assert state == 0x2587CAE27A12D300


def test_belt():
    key = bytes.fromhex("e9dee72c8f0c0fa62ddb49f46f73964706075316ed247a3739cba38303a98bf6")
    theta = [int.from_bytes(key[4 * i:4 * i + 4], "little") for i in range(8)]
    k = lambda i: theta[(i - 1) % 8]
    state = int.from_bytes(bytes.fromhex("b194bac80a08f53b366d008e584a5de4"), "little")
    for i in range(1, 9):
        words = [k(7 * i - 6), k(7 * i - 5), k(7 * i - 4), k(7 * i - 3), i, k(7 * i - 2), k(7 * i - 1), k(7 * i)]
        state = run(arx.belt(), state, [sum(w << (32 * j) for j, w in enumerate(words))])
    a, b, c, d = ((state >> (32 * j)) & M32 for j in range(4))
    output = b"".join(w.to_bytes(4, "little") for w in (b, d, a, c))
    assert output.hex() == "69cca1c93557c9e3d66bc3e0fa88fa6e"


def test_hight():
    master = list(reversed(bytes.fromhex("00112233445566778899aabbccddeeff")))      # MK_0 .. MK_15
    whitening = [master[i + 12] for i in range(4)] + [master[i - 4] for i in range(4, 8)]
    s = [(0x5A >> i) & 1 for i in range(7)]
    for i in range(7, 135):
        s.append(s[i - 4] ^ s[i - 7])
    delta = [sum(s[i + j] << j for j in range(7)) for i in range(128)]
    sub = [0] * 128
    for i in range(8):
        for j in range(8):
            sub[16 * i + j] = (master[(j - i) % 8] + delta[16 * i + j]) & 0xFF
            sub[16 * i + j + 8] = (master[(j - i) % 8 + 8] + delta[16 * i + j + 8]) & 0xFF
    p = [0] * 8                                                                    # P_0 .. P_7
    x = p[:]
    x[0], x[2] = (p[0] + whitening[0]) & 0xFF, p[2] ^ whitening[1]
    x[4], x[6] = (p[4] + whitening[2]) & 0xFF, p[6] ^ whitening[3]
    state = sum(v << (8 * j) for j, v in enumerate(x))
    for r in range(32):
        state = run(arx.hight(), state, [sum(v << (8 * j) for j, v in enumerate(sub[4 * r:4 * r + 4]))])
    x = [(state >> (8 * j)) & 0xFF for j in range(8)]
    x = x[1:] + x[:1]                                                              # last round: no rotation
    c = x[:]
    c[0], c[2] = (x[0] + whitening[4]) & 0xFF, x[2] ^ whitening[5]
    c[4], c[6] = (x[4] + whitening[6]) & 0xFF, x[6] ^ whitening[7]
    assert bytes(reversed(c)).hex() == "00f418aed94f03f2"


def test_lea128():
    rol = lambda x, r: ((x << (r % 32)) | (x >> ((32 - r) % 32))) & M32
    delta = [0xC3EFE9DB, 0x44626B02, 0x79E27C8A, 0x78DF30EC]
    key = bytes.fromhex("0f1e2d3c4b5a69788796a5b4c3d2e1f0")
    t = [int.from_bytes(key[4 * i:4 * i + 4], "little") for i in range(4)]
    round_keys = []
    for i in range(24):
        d = delta[i % 4]
        t = [rol((t[j] + rol(d, i + j)) & M32, (1, 3, 6, 11)[j]) for j in range(4)]
        round_keys.append(sum(v << (32 * j) for j, v in enumerate((t[0], t[1], t[2], t[1], t[3], t[1]))))
    state = run(arx.lea(), int.from_bytes(bytes.fromhex("101112131415161718191a1b1c1d1e1f"), "little"), round_keys)
    assert [(state >> (32 * j)) & M32 for j in range(4)] == [0x354EC89F, 0x18C6C628, 0xA7C73255, 0xFD8B6404]


def test_chacha20_block_rfc7539():
    key, nonce = bytes(range(32)), bytes.fromhex("000000090000004a00000000")
    initial = ([0x61707865, 0x3320646E, 0x79622D32, 0x6B206574] +
               [int.from_bytes(key[4 * i:4 * i + 4], "little") for i in range(8)] + [1] +
               [int.from_bytes(nonce[4 * i:4 * i + 4], "little") for i in range(3)])
    state = run(arx.chacha(20), sum(w << (32 * i) for i, w in enumerate(initial)), [0])
    out = [(((state >> (32 * i)) & M32) + initial[i]) & M32 for i in range(16)]
    assert out == [0xE4E7F110, 0x15593BD1, 0x1FDD0F50, 0xC47120A3, 0xC7F4D1C7, 0x0368C033, 0x9AAA2204, 0x4E6CD4C3,
                   0x466482D2, 0x09AA9F07, 0x05D7C214, 0xA2028BD9, 0xD19C12B5, 0xB94E16DE, 0xE883D0CB, 0x4E3C50A2]


@pytest.mark.parametrize("inputs,outputs", [
    ((1, 0, 0, 0), (0x08008145, 0x00000080, 0x00010200, 0x20500000)),
    ((0, 1, 0, 0), (0x88000100, 0x00000001, 0x00000200, 0x00402000)),
    ((0xE7E8C006, 0xC4F9417D, 0x6479B4B2, 0x68C67137), (0xE876D72B, 0x9361DFD5, 0xF1460244, 0x948541A3)),
])
def test_salsa20_quarterround(inputs, outputs):
    # a column round on a state whose only non-zero words are 0, 4, 8, 12 is one quarterround
    words = [0] * 16
    words[0], words[4], words[8], words[12] = inputs
    state = run(arx.salsa20(1), sum(w << (32 * i) for i, w in enumerate(words)), [0])
    assert tuple((state >> (32 * i)) & M32 for i in (0, 4, 8, 12)) == outputs

# ---------------------------------------------------------------------------------------------
# Permutations
# ---------------------------------------------------------------------------------------------


def keccak_round_constants():
    def rc(t):
        r = 1
        for _ in range(t % 255):
            r <<= 1
            if r & 0x100:
                r ^= 0x171
        return r & 1
    return [sum(rc(j + 7 * i) << ((1 << j) - 1) for j in range(7)) for i in range(24)]


@pytest.mark.parametrize("message", [b"", b"abc", bytes(range(200))], ids=["empty", "abc", "two-blocks"])
def test_keccak_f1600_gives_sha3_256(message):
    rate = 136
    padded = bytearray(message + b"\x06" + bytes(-(len(message) + 1) % rate))
    padded[-1] |= 0x80
    state, cipher, constants = 0, permutations.keccak(1600), keccak_round_constants()
    for start in range(0, len(padded), rate):
        state ^= int.from_bytes(padded[start:start + rate], "little")
        state = run(cipher, state, constants)
    assert state.to_bytes(200, "little")[:32] == hashlib.sha3_256(message).digest()


def test_ascon_hash_initial_state():
    constants = [((0xF - r) << 4) | r for r in range(12)]
    state = run(permutations.ascon(), 0x00400C0000000100, constants)
    assert [(state >> (64 * i)) & ((1 << 64) - 1) for i in range(5)] == [
        0xEE9398AADB67F03D, 0x8BB21831C60F1002, 0xB48A92DB98D5DA62, 0x43189921B8F8E3E8, 0x348FA5C9D525E140]


def test_gimli_reference_vector():
    words = [(i * i * i + i * 0x9E3779B9) & M32 for i in range(12)]
    constants = sum((0x9E377900 ^ r) << (32 * k) for k, r in enumerate(range(24, 0, -4)))
    state = run(permutations.gimli(24, 24), sum(w << (32 * i) for i, w in enumerate(words)), [constants])
    assert [(state >> (32 * i)) & M32 for i in range(12)] == [
        0xBA11C85A, 0x91BAD119, 0x380CE880, 0xD24C2C68, 0x3ECEFFEA, 0x277A921C,
        0x4F73A0BD, 0xDA5A9CD8, 0x84B673F0, 0x34E52FF7, 0x9E2BEF49, 0xF41BB8D6]
