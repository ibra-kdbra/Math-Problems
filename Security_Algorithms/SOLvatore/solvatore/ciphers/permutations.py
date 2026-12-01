"""Permutations of sponge constructions: Keccak-f, Ascon and Gimli."""

from __future__ import annotations

from ..layers import word_rotation_rows
from ..primitive import Primitive, word

# ---------------------------------------------------------------------------------------------
# Keccak-f[b]
# ---------------------------------------------------------------------------------------------
# Lane (x, y) is stored at positions w*(x + 5y) .. w*(x + 5y) + w - 1, bit z of the lane at
# offset z: the byte order of the FIPS 202 state string.

KECCAK_WIDTHS = (25, 50, 100, 200, 400, 800, 1600)


def keccak_rho_offsets() -> dict[tuple[int, int], int]:
    """Rotation offsets of rho: walk (x, y) <- (y, 2x + 3y) from (1, 0) with offsets (t+1)(t+2)/2."""
    offsets = {(0, 0): 0}
    x, y = 1, 0
    for t in range(24):
        offsets[(x, y)] = (t + 1) * (t + 2) // 2
        x, y = y, (2 * x + 3 * y) % 5
    return offsets


def _chi_table() -> tuple[int, ...]:
    """chi on one row of five bits: a_i ^= (NOT a_{i+1}) AND a_{i+2}."""
    table = []
    for row in range(32):
        a = [(row >> i) & 1 for i in range(5)]
        table.append(sum((a[i] ^ ((1 ^ a[(i + 1) % 5]) & a[(i + 2) % 5])) << i for i in range(5)))
    return tuple(table)


KECCAK_CHI = _chi_table()


def keccak(size: int = 1600) -> Primitive:
    """One round of Keccak-f[b]: theta (as one linear map), rho and pi (a bit permutation), chi
    (a 5-bit S-box on every row) and iota (the round constant on lane (0, 0), key material)."""
    if size not in KECCAK_WIDTHS:
        raise ValueError(f"Keccak-f widths are {KECCAK_WIDTHS}")
    w = size // 25

    def position(x: int, y: int, z: int) -> int:
        return w * ((x % 5) + 5 * (y % 5)) + z % w

    cipher = Primitive(f"Keccak-f[{size}]", size)
    # theta: a[x][y][z] ^= sum_y' a[x-1][y'][z] ^ sum_y' a[x+1][y'][z-1]
    rows = [0] * size
    for x in range(5):
        for y in range(5):
            for z in range(w):
                mask = 1 << position(x, y, z)
                for other in range(5):
                    mask ^= 1 << position(x - 1, other, z)
                    mask ^= 1 << position(x + 1, other, z - 1)
                rows[position(x, y, z)] = mask
    cipher.linear_rows(rows, range(size))
    # rho and pi: lane (x, y) rotated by r[x, y] moves to (y, 2x + 3y)
    offsets = keccak_rho_offsets()
    cipher.permute({position(x, y, z): position(y, 2 * x + 3 * y, z + offsets[(x, y)])
                    for x in range(5) for y in range(5) for z in range(w)})
    for y in range(5):
        for z in range(w):
            cipher.sbox(KECCAK_CHI, [position(x, y, z) for x in range(5)])
    cipher.add_key(word(0, w))
    # rotating every lane by one bit commutes with the round (the constant is key material here)
    cipher.add_symmetry([position(x, y, z + 1) for y in range(5) for x in range(5) for z in range(w)])
    return cipher

# ---------------------------------------------------------------------------------------------
# Ascon
# ---------------------------------------------------------------------------------------------
# Words x0..x4 of 64 bits, x_i at positions 64i..64i+63.

ASCON_SBOX = (0x04, 0x0B, 0x1F, 0x14, 0x1A, 0x15, 0x09, 0x02, 0x1B, 0x05, 0x08, 0x12, 0x1D, 0x03, 0x06, 0x1C,
              0x1E, 0x13, 0x07, 0x0E, 0x00, 0x0D, 0x11, 0x18, 0x10, 0x0C, 0x01, 0x19, 0x16, 0x0A, 0x0F, 0x17)
ASCON_ROTATIONS = ((19, 28), (61, 39), (1, 6), (10, 17), (7, 41))   # right rotations of Sigma_i


def ascon() -> Primitive:
    """One round of the Ascon permutation: the round constant on x2 (key material), the 5-bit
    S-box on every bit slice (x0 is the most significant input bit) and the linear layers
    x_i ^= (x_i >>> r1) ^ (x_i >>> r2)."""
    cipher = Primitive("Ascon", 320)
    x = [word(64 * i, 64) for i in range(5)]
    cipher.add_key(x[2])
    for j in range(64):
        cipher.sbox(ASCON_SBOX, [x[4 - k][j] for k in range(5)])       # least significant: x4
    for i, (r1, r2) in enumerate(ASCON_ROTATIONS):
        cipher.linear_rows(word_rotation_rows(64, (64 - r1, 64 - r2), keep=True), x[i])
    cipher.add_symmetry([64 * i + (j + 1) % 64 for i in range(5) for j in range(64)])   # slices rotate together
    return cipher

# ---------------------------------------------------------------------------------------------
# Gimli
# ---------------------------------------------------------------------------------------------
# 3 x 4 words of 32 bits; word s[row][column] at positions 32*(4*row + column) (the order of the
# reference implementation's uint32_t state[12]).


def _gimli_spbox(cipher: Primitive, column: int, scratch: list[list[int]]) -> None:
    """x = s0 <<< 24, y = s1 <<< 9, z = s2;
    s2 = x ^ (z << 1) ^ ((y & z) << 2);  s1 = y ^ x ^ ((x | z) << 1);  s0 = z ^ y ^ ((x & y) << 3)."""
    s0, s1, s2 = (word(32 * (4 * row + column), 32) for row in range(3))
    new0, new1, new2 = scratch
    cipher.rotate_left(s0, 24)                      # s0 now holds x
    cipher.rotate_left(s1, 9)                       # s1 now holds y
    x, y, z = s0, s1, s2
    for i in range(32):
        cipher.xor(new2[i], x[i])
        if i >= 1:
            cipher.xor(new2[i], z[i - 1])
        if i >= 2:
            cipher.and_xor(new2[i], y[i - 2], z[i - 2])
        cipher.xor(new1[i], y[i], x[i])
        if i >= 1:                                   # (x | z) = x ^ z ^ (x & z)
            cipher.xor(new1[i], x[i - 1], z[i - 1])
            cipher.and_xor(new1[i], x[i - 1], z[i - 1])
        cipher.xor(new0[i], z[i], y[i])
        if i >= 3:
            cipher.and_xor(new0[i], x[i - 3], y[i - 3])
    cipher.clear(s0 + s1 + s2)
    for old, new in ((s0, new0), (s1, new1), (s2, new2)):
        cipher.xor_word(old, new, consume=True)


def gimli(rounds: int = 4, first_round: int = 24) -> Primitive:
    """Gimli rounds ``first_round``, ``first_round - 1``, ... (``rounds`` of them) as one step.
    Every round applies the SP-box to the four columns; when the round number is 0 mod 4 the
    small swap follows (and the round constant, key material here), when it is 2 mod 4 the big
    swap. Four rounds starting from a multiple of 4 repeat with period four."""
    cipher = Primitive(f"Gimli-{rounds}r", 384)
    scratch = [cipher.scratch(32) for _ in range(3)]
    s = [[word(32 * (4 * row + column), 32) for column in range(4)] for row in range(3)]
    for number in range(first_round, first_round - rounds, -1):
        for column in range(4):
            _gimli_spbox(cipher, column, scratch)
        if number % 4 == 0:
            cipher.swap(s[0][0], s[0][1])
            cipher.swap(s[0][2], s[0][3])
            cipher.add_key(s[0][0])
        elif number % 4 == 2:
            cipher.swap(s[0][0], s[0][2])
            cipher.swap(s[0][1], s[0][3])
    return cipher
