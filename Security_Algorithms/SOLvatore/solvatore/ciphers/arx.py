"""Ciphers and permutations built from modular additions, rotations and XOR (ARX), plus BelT,
which mixes modular arithmetic with an 8-bit S-box."""

from __future__ import annotations

from ..layers import word_rotation_rows
from ..primitive import Primitive, word

# ---------------------------------------------------------------------------------------------
# Speck
# ---------------------------------------------------------------------------------------------

SPECK_VERSIONS = (32, 48, 64, 96, 128)


def speck(block: int = 32) -> Primitive:
    """Speck2n: x = (x >>> a) + y; x ^= k; y = (y <<< b) ^ x, with (a, b) = (7, 2) for Speck32
    and (8, 3) otherwise. x is the left (high) word."""
    if block not in SPECK_VERSIONS:
        raise ValueError(f"Speck has block sizes {SPECK_VERSIONS}")
    n = block // 2
    alpha, beta = (7, 2) if n == 16 else (8, 3)
    cipher = Primitive(f"Speck{block}", block)
    x, y = word(n, n), word(0, n)
    cipher.rotate_right(x, alpha)
    cipher.modular_add(x, y)
    cipher.add_key(x)
    cipher.rotate_left(y, beta)
    cipher.xor_word(y, x)
    return cipher

# ---------------------------------------------------------------------------------------------
# LEA and HIGHT
# ---------------------------------------------------------------------------------------------


def lea() -> Primitive:
    """LEA on X[0..3] (X[0] in the lowest 32 bits, as in the little-endian specification):
    X'[0] = ((X[0]^RK0) + (X[1]^RK1)) <<< 9, X'[1] = ((X[1]^RK2) + (X[2]^RK3)) >>> 5,
    X'[2] = ((X[2]^RK4) + (X[3]^RK5)) >>> 3, X'[3] = X[0]."""
    cipher = Primitive("LEA", 128)
    x = [word(32 * i, 32) for i in range(4)]
    sums = [cipher.scratch(32) for _ in range(3)]
    operand = cipher.scratch(32)
    for i in range(3):
        cipher.xor_word(sums[i], x[i])
        cipher.add_key(sums[i])
        cipher.xor_word(operand, x[i + 1])
        cipher.add_key(operand)
        cipher.modular_add(sums[i], operand, consume=True)
    cipher.clear(x[1] + x[2] + x[3])
    cipher.rotate_left(sums[0], 9)
    cipher.rotate_right(sums[1], 5)
    cipher.rotate_right(sums[2], 3)
    cipher.xor_word(x[3], x[0], consume=True)
    for i in range(3):
        cipher.xor_word(x[i], sums[i], consume=True)
    return cipher


HIGHT_F0 = (1, 2, 7)       # F0(x) = x<<<1 ^ x<<<2 ^ x<<<7
HIGHT_F1 = (3, 4, 6)       # F1(x) = x<<<3 ^ x<<<4 ^ x<<<6


def hight() -> Primitive:
    """One HIGHT round on the bytes X_7 .. X_0 (X_j at positions 8j..8j+7):
    X_1 += F1(X_0) ^ SK0, X_3 ^= F0(X_2) + SK1, X_5 += F1(X_4) ^ SK2, X_7 ^= F0(X_6) + SK3,
    then the bytes rotate: new X_j = old X_{j-1}."""
    cipher = Primitive("HIGHT", 64)
    x = [word(8 * j, 8) for j in range(8)]
    temp = cipher.scratch(8)
    for target, source, rotations, additive in ((1, 0, HIGHT_F1, True), (3, 2, HIGHT_F0, False),
                                                (5, 4, HIGHT_F1, True), (7, 6, HIGHT_F0, False)):
        cipher.xor_word(temp, x[source])
        cipher.linear_rows(word_rotation_rows(8, rotations), temp)
        if additive:                       # X += F(x) ^ SK
            cipher.add_key(temp)
            cipher.modular_add(x[target], temp, consume=True)
        else:                              # X ^= F(x) + SK
            cipher.add_key(temp, modular=True)
            cipher.xor_word(x[target], temp, consume=True)
    cipher.permute({8 * j + k: (8 * (j + 1) + k) % 64 for j in range(8) for k in range(8)})
    return cipher

# ---------------------------------------------------------------------------------------------
# ARX permutations: Chaskey, ChaCha, Salsa20, NORX
# ---------------------------------------------------------------------------------------------


def chaskey() -> Primitive:
    """One round of the Chaskey permutation on v0..v3 (v_i at positions 32i..32i+31)."""
    cipher = Primitive("Chaskey", 128)
    v0, v1, v2, v3 = (word(32 * i, 32) for i in range(4))
    cipher.modular_add(v0, v1)
    cipher.rotate_left(v1, 5)
    cipher.xor_word(v1, v0)
    cipher.rotate_left(v0, 16)
    cipher.modular_add(v2, v3)
    cipher.rotate_left(v3, 8)
    cipher.xor_word(v3, v2)
    cipher.modular_add(v0, v3)
    cipher.rotate_left(v3, 13)
    cipher.xor_word(v3, v0)
    cipher.modular_add(v2, v1)
    cipher.rotate_left(v1, 7)
    cipher.xor_word(v1, v2)
    cipher.rotate_left(v2, 16)
    return cipher


CHACHA_COLUMNS = ((0, 4, 8, 12), (1, 5, 9, 13), (2, 6, 10, 14), (3, 7, 11, 15))
CHACHA_DIAGONALS = ((0, 5, 10, 15), (1, 6, 11, 12), (2, 7, 8, 13), (3, 4, 9, 14))


def _chacha_quarter_round(cipher: Primitive, a: list[int], b: list[int], c: list[int], d: list[int]) -> None:
    for first, second, third, amount in ((a, b, d, 16), (c, d, b, 12), (a, b, d, 8), (c, d, b, 7)):
        cipher.modular_add(first, second)
        cipher.xor_word(third, first)
        cipher.rotate_left(third, amount)


def chacha(rounds: int = 2) -> Primitive:
    """``rounds`` ChaCha rounds (column rounds and diagonal rounds alternate, starting with a
    column round) on the 16 words (word i at positions 32i..32i+31). The default is one double
    round, the natural unit to iterate; ChaCha20 is ten of them."""
    cipher = Primitive(f"ChaCha-{rounds}r", 512)
    words = [word(32 * i, 32) for i in range(16)]
    for r in range(rounds):
        for group in (CHACHA_COLUMNS if r % 2 == 0 else CHACHA_DIAGONALS):
            _chacha_quarter_round(cipher, *(words[i] for i in group))
    return cipher


SALSA_COLUMNS = ((0, 4, 8, 12), (5, 9, 13, 1), (10, 14, 2, 6), (15, 3, 7, 11))
SALSA_ROWS = ((0, 1, 2, 3), (5, 6, 7, 4), (10, 11, 8, 9), (15, 12, 13, 14))


def _salsa_quarter_round(cipher: Primitive, y0: list[int], y1: list[int], y2: list[int], y3: list[int]) -> None:
    temp = cipher.scratch(32)
    for target, first, second, amount in ((y1, y0, y3, 7), (y2, y1, y0, 9), (y3, y2, y1, 13), (y0, y3, y2, 18)):
        cipher.xor_word(temp, first)              # temp = first
        cipher.modular_add(temp, second)          # temp = first + second
        cipher.rotate_left(temp, amount)
        cipher.xor_word(target, temp, consume=True)


def salsa20(rounds: int = 2) -> Primitive:
    """``rounds`` Salsa20 rounds (column rounds and row rounds alternate); one double round by
    default. Word i is at positions 32i..32i+31."""
    cipher = Primitive(f"Salsa20-{rounds}r", 512)
    words = [word(32 * i, 32) for i in range(16)]
    for r in range(rounds):
        for group in (SALSA_COLUMNS if r % 2 == 0 else SALSA_ROWS):
            _salsa_quarter_round(cipher, *(words[i] for i in group))
    return cipher


NORX_ROTATIONS = {32: (8, 11, 16, 31), 64: (8, 19, 40, 63)}


def _norx_h(cipher: Primitive, x: list[int], y: list[int]) -> None:
    """x <- x ^ y ^ ((x & y) << 1), the non-linear replacement of an addition."""
    for i in range(len(x) - 1, 0, -1):            # high bits first: x[i-1] is still the old value
        cipher.and_xor(x[i], x[i - 1], y[i - 1])
    cipher.xor_word(x, y)


def norx(word_size: int = 64) -> Primitive:
    """One round F of the NORX permutation (column step then diagonal step of G) on 16 words of
    32 or 64 bits."""
    if word_size not in NORX_ROTATIONS:
        raise ValueError("NORX has 32- and 64-bit words")
    r0, r1, r2, r3 = NORX_ROTATIONS[word_size]
    cipher = Primitive(f"NORX{word_size}", 16 * word_size)
    words = [word(word_size * i, word_size) for i in range(16)]
    for group in CHACHA_COLUMNS + CHACHA_DIAGONALS:
        a, b, c, d = (words[i] for i in group)
        for first, second, third, amount in ((a, b, d, r0), (c, d, b, r1), (a, b, d, r2), (c, d, b, r3)):
            _norx_h(cipher, first, second)
            cipher.xor_word(third, first)
            cipher.rotate_right(third, amount)
    return cipher

# ---------------------------------------------------------------------------------------------
# BelT (STB 34.101.31)
# ---------------------------------------------------------------------------------------------

BELT_H = bytes.fromhex(
    "b194bac80a08f53b366d008e584a5de48504fa9d1bb6c7ac252e72c202fdce0d5be3d61217b96181fe6786ad716b890b"
    "5cb0c0ff33c356b835c405aed8e07f99e12bdc1ae28257ec703fccf095ee8df1c1ab76389fe678caf7c6f860d5bb9c4f"
    "f33c657b637c306add4ea7799eb23d313e98b56e27d3bccf591e181f4c5ab793e9dee72c8f0c0fa62ddb49f46f739647"
    "06075316ed247a3739cba38303a98bf692bd9b1ce5d141015445fbc95e4d0ef2682080aa227d642f2687f93490405511"
    "be32971343fc9a48a02a885f194b09a17ecda4d01544af8ca58450bf66d2e88aa2d7465242a8dfb36974c551eb232921"
    "d4efd9b43a622875911410ea776cda1d")


def _belt_g(cipher: Primitive, temp: list[int], rotation: int) -> None:
    """temp <- G_r(temp): the S-box H on each byte, then a left rotation by r bits."""
    cipher.sbox_layer(tuple(BELT_H), 8, temp)
    cipher.rotate_left(temp, rotation)


def belt() -> Primitive:
    """One BelT round on a || b || c || d (32-bit little-endian words; a in the lowest positions,
    the block as the integer of its little-endian bytes). The seven key words enter by modular
    addition inside the G functions; the round number is XORed into e (key material too):

        b ^= G5(a + K1);  c ^= G21(d + K2);  a -= G13(b + K3);  e = G21(b + c + K4) ^ i;
        b += e;  c -= e;  d += G13(c + K5);  b ^= G21(a + K6);  c ^= G5(d + K7);
        a <-> b;  c <-> d;  b <-> c.
    """
    cipher = Primitive("BelT", 128)
    a, b, c, d = (word(32 * i, 32) for i in range(4))
    temp = cipher.scratch(32)

    def g(source: list[int], rotation: int, extra: list[int] | None = None) -> None:
        cipher.xor_word(temp, source)              # temp = source
        if extra is not None:
            cipher.modular_add(temp, extra)        # temp = source + extra
        cipher.add_key(temp, modular=True)         # + K
        _belt_g(cipher, temp, rotation)

    g(a, 5)
    cipher.xor_word(b, temp, consume=True)
    g(d, 21)
    cipher.xor_word(c, temp, consume=True)
    g(b, 13)
    cipher.modular_subtract(a, temp, consume=True)
    g(b, 21, extra=c)
    cipher.add_key(temp)                           # ^ i
    cipher.modular_add(b, temp)
    cipher.modular_subtract(c, temp, consume=True)
    g(c, 13)
    cipher.modular_add(d, temp, consume=True)
    g(a, 21)
    cipher.xor_word(b, temp, consume=True)
    g(d, 5)
    cipher.xor_word(c, temp, consume=True)
    # a <-> b, c <-> d, b <-> c: (a, b, c, d) <- (b, d, a, c)
    moves = ((b, a), (d, b), (a, c), (c, d))
    cipher.permute({p: q for source, target in moves for p, q in zip(source, target, strict=False)})
    return cipher
