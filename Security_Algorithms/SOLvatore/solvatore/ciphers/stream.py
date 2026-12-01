"""Stream ciphers built from shift registers. One "round" is one clock of the initialisation,
where the keystream bit is fed back; a cube attack chooses some IV positions as active bits and
asks which state bits are balanced after a number of clocks.

Register bits are numbered as in the specifications, starting from position 0 for s_1 (Trivium
family) or b_0 (Grain).
"""

from __future__ import annotations

from ..primitive import Primitive


def _shift_by_one(cipher: Primitive, positions: range) -> None:
    """Every register bit moves one place up; the last one wraps to the first position (it holds
    the freshly computed feedback bit at that point)."""
    positions = list(positions)
    cipher.permute({p: positions[(i + 1) % len(positions)] for i, p in enumerate(positions)})


def trivium() -> Primitive:
    """One Trivium clock on s_1..s_288 (s_k at position k-1). With t1 = s66+s93+s91 s92+s171,
    t2 = s162+s177+s175 s176+s264, t3 = s243+s288+s286 s287+s69 the registers shift and take
    t3, t1, t2 as their new first bits. The three feedback values are accumulated in s93, s177 and
    s288, which leave the registers, so the shift is a rotation of all 288 positions."""
    cipher = Primitive("Trivium", 288)

    def s(k: int) -> int:
        return k - 1

    cipher.xor(s(93), s(66), s(171))
    cipher.and_xor(s(93), s(91), s(92))
    cipher.xor(s(177), s(162), s(264))
    cipher.and_xor(s(177), s(175), s(176))
    cipher.xor(s(288), s(243), s(69))
    cipher.and_xor(s(288), s(286), s(287))
    _shift_by_one(cipher, range(288))
    return cipher


def bivium() -> Primitive:
    """One clock of Bivium B on s_1..s_177: t1 = s66+s93+s91 s92+s171 enters s_94 and
    t2 = s162+s177+s175 s176+s69 enters s_1."""
    cipher = Primitive("Bivium", 177)

    def s(k: int) -> int:
        return k - 1

    cipher.xor(s(93), s(66), s(171))
    cipher.and_xor(s(93), s(91), s(92))
    cipher.xor(s(177), s(162), s(69))
    cipher.and_xor(s(177), s(175), s(176))
    _shift_by_one(cipher, range(177))
    return cipher


def kreyvium() -> Primitive:
    """One Kreyvium clock: Trivium on s_1..s_288 plus the key register K* (positions 288..415,
    K*_i at 288+i) and the IV register IV* (positions 416..543). K*_0 enters t3 and IV*_0 enters t1;
    both registers rotate by one (K*_0 becomes K*_127)."""
    cipher = Primitive("Kreyvium", 544)

    def s(k: int) -> int:
        return k - 1

    key, iv = range(288, 416), range(416, 544)
    cipher.xor(s(93), s(66), s(171), iv[0])
    cipher.and_xor(s(93), s(91), s(92))
    cipher.xor(s(177), s(162), s(264))
    cipher.and_xor(s(177), s(175), s(176))
    cipher.xor(s(288), s(243), s(69), key[0])
    cipher.and_xor(s(288), s(286), s(287))
    _shift_by_one(cipher, range(288))
    for register in (key, iv):
        cipher.rotate_right(register, 1)
    return cipher


GRAIN_LINEAR_NFSR = (2, 15, 36, 45, 64, 73, 89)


def grain128a() -> Primitive:
    """One initialisation clock of Grain-128a: NFSR b_0..b_127 at positions 0..127, LFSR s_0..s_127
    at 128..255. The pre-output y = h + s93 + sum b_j (j in 2, 15, 36, 45, 64, 73, 89) with
    h = b12 s8 + s13 s20 + b95 s42 + s60 s79 + b12 b95 s94 is fed back into both registers:
    s_128 = s0+s7+s38+s70+s81+s96 + y and b_128 = s0 + g(b) + y."""
    cipher = Primitive("Grain-128a", 256)

    def b(k: int) -> int:
        return k

    def s(k: int) -> int:
        return 128 + k

    product, quad, y = cipher.scratch(3)

    def add_triple(target: int, first: int, second: int, third: int) -> None:
        """target ^= first * second * third, with the partial product in a scratch bit."""
        cipher.and_xor(product, first, second)
        cipher.and_xor(target, product, third)
        cipher.clear([product])

    # g: b_128 = s0 + b0 + b26 + b56 + b91 + b96 + b3 b67 + b11 b13 + b17 b18 + b27 b59
    #           + b40 b48 + b61 b65 + b68 b84 + b22 b24 b25 + b70 b78 b82 + b88 b92 b93 b95
    cipher.xor(b(0), s(0), b(26), b(56), b(91), b(96))
    for pair in ((3, 67), (11, 13), (17, 18), (27, 59), (40, 48), (61, 65), (68, 84)):
        cipher.and_xor(b(0), b(pair[0]), b(pair[1]))
    add_triple(b(0), b(22), b(24), b(25))
    add_triple(b(0), b(70), b(78), b(82))
    # b88 b92 b93 b95 = (b88 b92) (b93 b95): two partial products
    cipher.and_xor(product, b(88), b(92))
    cipher.and_xor(quad, b(93), b(95))
    cipher.and_xor(b(0), product, quad)
    cipher.clear([product, quad])
    # f: s_128 = s0 + s7 + s38 + s70 + s81 + s96
    cipher.xor(s(0), s(7), s(38), s(70), s(81), s(96))
    # y = h + s93 + sum of the linear NFSR taps
    cipher.xor(y, s(93), *(b(j) for j in GRAIN_LINEAR_NFSR))
    for first, second in ((b(12), s(8)), (s(13), s(20)), (b(95), s(42)), (s(60), s(79))):
        cipher.and_xor(y, first, second)
    add_triple(y, b(12), b(95), s(94))
    cipher.xor(b(0), y)
    cipher.xor(s(0), y, consume=True)
    for register in (range(0, 128), range(128, 256)):
        positions = list(register)
        cipher.permute({p: positions[(i - 1) % 128] for i, p in enumerate(positions)})
    return cipher


ACORN_LINEAR = ((289, 235, 230), (230, 196, 193), (193, 160, 154), (154, 111, 107), (107, 66, 61), (61, 23, 0))


def _acorn_step(cipher: Primitive) -> None:
    """The register update of one ACORN step, up to (excluding) the entry of the message bit."""

    def maj(target: int, x: int, y: int, z: int) -> None:
        cipher.and_xor(target, x, y)
        cipher.and_xor(target, x, z)
        cipher.and_xor(target, y, z)

    for target, first, second in ACORN_LINEAR:
        cipher.xor(target, first, second)
    (ks, f) = cipher.scratch(2)
    cipher.xor(ks, 12, 154)
    maj(ks, 235, 61, 193)
    cipher.and_xor(ks, 230, 111)                     # ch = x y + x z + z
    cipher.and_xor(ks, 230, 66)
    cipher.xor(ks, 66)
    cipher.xor(f, 107, 196)
    maj(f, 244, 23, 160)
    cipher.xor(f, ks, consume=True)
    cipher.xor(f, 0, consume=True)
    cipher.permute({j: (j - 1) % 293 for j in range(293)})
    cipher.xor(292, f, consume=True)


def acorn() -> Primitive:
    """One step of ACORN v3 on S_0..S_292 (S_j at position j) with the message/key bit entering
    as key material at S_292. In order: the six linear updates S_t ^= S_a ^ S_b (all on old values),
    ks = S_12 + S_154 + maj(S_235, S_61, S_193) + ch(S_230, S_111, S_66), the feedback
    f = S_0 + NOT S_107 + maj(S_244, S_23, S_160) + ca S_196 + cb ks, and the shift S_j <- S_{j+1},
    S_292 <- f + m. maj(x, y, z) = xy + xz + yz and ch(x, y, z) = xy + (x + 1) z. The constants
    ca and cb are 1 during the initialisation, which is what this description models."""
    cipher = Primitive("ACORN", 293)
    _acorn_step(cipher)
    cipher.add_key([292])
    return cipher


def acorn_iv() -> Primitive:
    """The ACORN step of the phase that loads the IV: like :func:`acorn`, but the message bit is the
    first bit of a 128-bit IV register at positions 293..420 (IV_0 at 293), which is consumed and
    shifts down by one place, so that the IV bits can be made active."""
    cipher = Primitive("ACORN-IV", 293 + 128)
    _acorn_step(cipher)
    cipher.xor(292, 293, consume=True)
    cipher.permute({293 + k: 293 + (k - 1) % 128 for k in range(128)})
    return cipher
