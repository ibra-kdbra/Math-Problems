"""Substitution-permutation networks.

Every function returns a fresh :class:`~solvatore.primitive.Primitive` describing one round
(or, where noted, a fixed sequence of rounds). Unless stated otherwise cell ``j`` of a state made
of ``b``-bit cells occupies the positions ``b*j .. b*j + b - 1`` (least significant bit first),
so the state as an integer has cell 0 in its lowest bits; specifications that print cell 0
first (most significant) are converted by the tests.
"""

from __future__ import annotations

from ..layers import (
    apply_columns,
    binary_rows,
    cell_mapping,
    gf_inverse,
    gf_matrix_power,
    rotation_circulant_rows,
    serial_matrix,
)
from ..primitive import Primitive

# ---------------------------------------------------------------------------------------------
# S-boxes
# ---------------------------------------------------------------------------------------------

PRESENT_SBOX = (0xC, 0x5, 0x6, 0xB, 0x9, 0x0, 0xA, 0xD, 0x3, 0xE, 0xF, 0x8, 0x4, 0x7, 0x1, 0x2)
GIFT_SBOX = (0x1, 0xA, 0x4, 0xC, 0x6, 0xF, 0x3, 0x9, 0x2, 0xD, 0xB, 0x7, 0x5, 0x0, 0x8, 0xE)
RECTANGLE_SBOX = (0x6, 0x5, 0xC, 0xA, 0x1, 0xE, 0x7, 0x9, 0xB, 0x0, 0x3, 0xD, 0x8, 0xF, 0x4, 0x2)
MIDORI_SBOX = (0xC, 0xA, 0xD, 0x3, 0xE, 0xB, 0xF, 0x7, 0x8, 0x9, 0x1, 0x5, 0x0, 0x2, 0x4, 0x6)
PRINCE_SBOX = (0xB, 0xF, 0x3, 0x2, 0xA, 0xC, 0x9, 0x1, 0x6, 0x7, 0x8, 0x0, 0xE, 0x5, 0xD, 0x4)
SPONGENT_SBOX = (0xE, 0xD, 0xB, 0x0, 0x2, 0x1, 0x4, 0xF, 0x7, 0xA, 0x8, 0x5, 0x9, 0xC, 0x3, 0x6)


def _inverse(table: tuple[int, ...]) -> tuple[int, ...]:
    inverse = [0] * len(table)
    for x, y in enumerate(table):
        inverse[y] = x
    return tuple(inverse)


def _nor_feistel_sbox(width: int, taps: list[tuple[int, int, int]], wiring: list[int],
                      last_wiring: list[int]) -> tuple[int, ...]:
    """S-boxes of SKINNY: ``rounds`` times "bit t ^= NOT(bit a OR bit b)" for each tap, followed by
    a bit wiring (new bit i = old bit ``wiring[i]``); the last iteration uses ``last_wiring``."""
    table = []
    for x in range(1 << width):
        bits = [(x >> i) & 1 for i in range(width)]
        for step in range(4):
            for target, a, b in taps:
                bits[target] ^= 1 ^ (bits[a] | bits[b])
            order = wiring if step < 3 else last_wiring
            bits = [bits[order[i]] for i in range(width)]
        table.append(sum(bit << i for i, bit in enumerate(bits)))
    return tuple(table)


SKINNY4_SBOX = _nor_feistel_sbox(4, [(0, 3, 2)], [3, 0, 1, 2], [0, 1, 2, 3])
SKINNY8_SBOX = _nor_feistel_sbox(8, [(4, 7, 6), (0, 3, 2)], [5, 3, 0, 4, 6, 7, 1, 2], [0, 2, 1, 3, 4, 5, 6, 7])


def _aes_sbox() -> tuple[int, ...]:
    """Inversion in GF(2^8) followed by the affine map b ^ b<<<1 ^ b<<<2 ^ b<<<3 ^ b<<<4 ^ 0x63."""
    def rotl(b: int, r: int) -> int:
        return ((b << r) | (b >> (8 - r))) & 0xFF
    table = []
    for x in range(256):
        b = gf_inverse(x, 0x11B)
        table.append(b ^ rotl(b, 1) ^ rotl(b, 2) ^ rotl(b, 3) ^ rotl(b, 4) ^ 0x63)
    return tuple(table)


AES_SBOX = _aes_sbox()

# ---------------------------------------------------------------------------------------------
# Bit-permutation ciphers
# ---------------------------------------------------------------------------------------------


def present() -> Primitive:
    """PRESENT (64-bit). State bit ``i`` is ``b_i`` of the specification; the S-box acts on the
    nibbles ``b_{4j+3}..b_{4j}`` and the pLayer moves bit ``i`` to ``16 i mod 63`` (bit 63 stays)."""
    cipher = Primitive("PRESENT", 64)
    cipher.add_key()
    cipher.sbox_layer(PRESENT_SBOX, 4)
    cipher.permute([63 if i == 63 else 16 * i % 63 for i in range(64)])
    return cipher


def gift(size: int = 64) -> Primitive:
    """GIFT-64 or GIFT-128: SubCells, PermBits, AddRoundKey (the key enters the state bits
    ``4i`` and ``4i+1`` for GIFT-64, ``4i+1`` and ``4i+2`` for GIFT-128; constants ``4i+3`` and
    the top bit, all supplied as key material here)."""
    if size not in (64, 128):
        raise ValueError("GIFT has 64- and 128-bit versions")
    quarter = size // 4

    def destination(i: int) -> int:
        j = i % 16
        return 4 * (i // 16) + quarter * ((3 * (j // 4) + (j % 4)) % 4) + (i % 4)

    cipher = Primitive(f"GIFT-{size}", size)
    cipher.sbox_layer(GIFT_SBOX, 4)
    cipher.permute([destination(i) for i in range(size)])
    cipher.add_key()
    return cipher


def rectangle() -> Primitive:
    """RECTANGLE (64-bit): a 4x16 array of bits, row ``r`` at positions ``16r .. 16r+15``. The
    S-box acts on columns (row 0 is the least significant input bit); ShiftRow rotates rows 1, 2
    and 3 left by 1, 12 and 13."""
    cipher = Primitive("RECTANGLE", 64)
    cipher.add_key()
    for column in range(16):
        cipher.sbox(RECTANGLE_SBOX, [column + 16 * row for row in range(4)])
    for row, amount in ((1, 1), (2, 12), (3, 13)):
        cipher.rotate_left(range(16 * row, 16 * row + 16), amount)
    return cipher


def spongent(size: int = 88) -> Primitive:
    """The SPONGENT permutation pi_b for b in {88, 136, 176, 240, 272}: S-box layer on nibbles and
    the bit permutation ``j -> j*b/4 mod (b-1)`` (the last bit stays). The round counters are
    XORed into the state (key material here)."""
    if size not in (88, 136, 176, 240, 272):
        raise ValueError("SPONGENT permutations have b = 88, 136, 176, 240 or 272")
    cipher = Primitive(f"SPONGENT-pi{size}", size)
    cipher.add_key()
    cipher.sbox_layer(SPONGENT_SBOX, 4)
    cipher.permute([size - 1 if j == size - 1 else j * size // 4 % (size - 1) for j in range(size)])
    return cipher

# ---------------------------------------------------------------------------------------------
# Cell-oriented ciphers with a 4x4 state
# ---------------------------------------------------------------------------------------------

ROW_MAJOR_COLUMNS = [[c, c + 4, c + 8, c + 12] for c in range(4)]       # cell = 4*row + column
COLUMN_MAJOR_COLUMNS = [[4 * c, 4 * c + 1, 4 * c + 2, 4 * c + 3] for c in range(4)]  # cell = row + 4*column

SKINNY_SHIFT_ROWS = [0, 1, 2, 3, 7, 4, 5, 6, 10, 11, 8, 9, 13, 14, 15, 12]     # new cell i = old cell P[i]
SKINNY_MIX = [[1, 0, 1, 1], [1, 0, 0, 0], [0, 1, 1, 0], [1, 0, 1, 0]]
MIDORI_SHUFFLE = [0, 10, 5, 15, 14, 4, 11, 1, 9, 3, 12, 6, 7, 13, 2, 8]
MANTIS_PERMUTATION = [0, 11, 6, 13, 10, 1, 12, 7, 5, 14, 3, 8, 15, 4, 9, 2]
ALMOST_MDS = [[0, 1, 1, 1], [1, 0, 1, 1], [1, 1, 0, 1], [1, 1, 1, 0]]


def skinny(size: int = 64) -> Primitive:
    """SKINNY-64 or SKINNY-128 (cells numbered row by row, cell 0 top left): SubCells,
    AddConstants and AddRoundTweakey (key material), ShiftRows (row r rotates right by r),
    MixColumns with the binary matrix [[1,0,1,1],[1,0,0,0],[0,1,1,0],[1,0,1,0]]."""
    if size not in (64, 128):
        raise ValueError("SKINNY has 64- and 128-bit blocks")
    b = size // 16
    cipher = Primitive(f"SKINNY-{size}", size)
    cipher.sbox_layer(SKINNY4_SBOX if b == 4 else SKINNY8_SBOX, b)
    cipher.add_key()
    cipher.permute(cell_mapping(SKINNY_SHIFT_ROWS, b))
    apply_columns(cipher, binary_rows(SKINNY_MIX, b, None), ROW_MAJOR_COLUMNS, b)
    return cipher


def midori64() -> Primitive:
    """Midori64 (cells numbered column by column): SubCell with Sb0, ShuffleCell (new cell i is
    old cell ``MIDORI_SHUFFLE[i]``), MixColumn with the almost-MDS binary matrix, KeyAdd."""
    cipher = Primitive("Midori64", 64)
    cipher.sbox_layer(MIDORI_SBOX, 4)
    cipher.permute(cell_mapping(MIDORI_SHUFFLE, 4))
    apply_columns(cipher, binary_rows(ALMOST_MDS, 4, None), COLUMN_MAJOR_COLUMNS, 4)
    cipher.add_key()
    return cipher


def mantis_round() -> Primitive:
    """One forward round of MANTIS (cells row by row): SubCells (Midori Sb0), AddConstant and
    AddRoundTweakey (key material), PermuteCells, MixColumns (almost-MDS binary matrix)."""
    cipher = Primitive("MANTIS-round", 64)
    _mantis_forward(cipher)
    return cipher


def _mantis_forward(cipher: Primitive) -> None:
    cipher.sbox_layer(MIDORI_SBOX, 4)
    cipher.add_key()
    cipher.permute(cell_mapping(MANTIS_PERMUTATION, 4))
    apply_columns(cipher, binary_rows(ALMOST_MDS, 4, None), ROW_MAJOR_COLUMNS, 4)


def mantis(rounds: int) -> Primitive:
    """The whole of MANTIS_r as one step: r forward rounds, the middle layer (S, M, S^-1) and r
    backward rounds. Query it with one round."""
    cipher = Primitive(f"MANTIS{rounds}", 64)
    inverse_permutation = [MANTIS_PERMUTATION.index(i) for i in range(16)]
    mix = binary_rows(ALMOST_MDS, 4, None)
    for _ in range(rounds):
        _mantis_forward(cipher)
    cipher.sbox_layer(MIDORI_SBOX, 4)
    apply_columns(cipher, mix, ROW_MAJOR_COLUMNS, 4)
    cipher.sbox_layer(MIDORI_SBOX, 4)                  # Sb0 is an involution
    for _ in range(rounds):
        apply_columns(cipher, mix, ROW_MAJOR_COLUMNS, 4)  # the matrix is an involution
        cipher.permute(cell_mapping(inverse_permutation, 4))
        cipher.add_key()
        cipher.sbox_layer(MIDORI_SBOX, 4)
    return cipher


LED_ROW = (4, 1, 2, 2)            # last row of the serial matrix A; MixColumnsSerial is A^4
GF16 = 0x13                       # x^4 + x + 1


def led() -> Primitive:
    """One round of LED (cells row by row): AddConstants (key material), SubCells with the
    PRESENT S-box, ShiftRows (row r rotates left by r) and MixColumnsSerial (A^4 over GF(16))."""
    cipher = Primitive("LED", 64)
    cipher.add_key()
    cipher.sbox_layer(PRESENT_SBOX, 4)
    cipher.permute(cell_mapping([4 * r + (c + r) % 4 for r in range(4) for c in range(4)], 4))
    mix = gf_matrix_power(serial_matrix(LED_ROW), 4, GF16)
    apply_columns(cipher, binary_rows(mix, 4, GF16), ROW_MAJOR_COLUMNS, 4)
    return cipher


# PHOTON-n/r/r': state of d x d cells of s bits, last row of the serial matrix A_t
PHOTON_VERSIONS = {
    100: (5, 4, (1, 2, 9, 9, 2)),
    144: (6, 4, (1, 2, 8, 5, 8, 2)),
    196: (7, 4, (1, 4, 6, 1, 1, 6, 4)),
    256: (8, 4, (2, 4, 2, 11, 2, 8, 5, 6)),
    288: (6, 8, (2, 3, 1, 2, 1, 4)),
}


def photon(size: int = 100) -> Primitive:
    """The PHOTON permutation P_t (t = 100, 144, 196, 256, 288): AddConstants (key material),
    SubCells (PRESENT S-box, AES S-box for t = 288), ShiftRows (row r rotates left by r) and
    MixColumnsSerial (A_t^d). Cells are numbered row by row."""
    if size not in PHOTON_VERSIONS:
        raise ValueError(f"PHOTON permutations have t in {sorted(PHOTON_VERSIONS)}")
    d, s, last_row = PHOTON_VERSIONS[size]
    modulus = GF16 if s == 4 else 0x11B
    cipher = Primitive(f"PHOTON-P{size}", size)
    cipher.add_key()
    cipher.sbox_layer(PRESENT_SBOX if s == 4 else AES_SBOX, s)
    cipher.permute(cell_mapping([d * r + (c + r) % d for r in range(d) for c in range(d)], s))
    mix = gf_matrix_power(serial_matrix(last_row), d, modulus)
    apply_columns(cipher, binary_rows(mix, s, modulus), [[c + d * r for r in range(d)] for c in range(d)], s)
    return cipher


AES_MIX = [[2, 3, 1, 1], [1, 2, 3, 1], [1, 1, 2, 3], [3, 1, 1, 2]]


def aes(mix_columns: bool = True) -> Primitive:
    """One AES round (byte ``i`` is row ``i mod 4``, column ``i div 4``, as in FIPS 197):
    SubBytes, ShiftRows, MixColumns (left out for the last round), AddRoundKey."""
    cipher = Primitive("AES" if mix_columns else "AES-last-round", 128)
    cipher.sbox_layer(AES_SBOX, 8)
    # new byte (r, c) = old byte (r, c + r)
    cipher.permute(cell_mapping([r + 4 * ((c + r) % 4) for c in range(4) for r in range(4)], 8))
    if mix_columns:
        apply_columns(cipher, binary_rows(AES_MIX, 8, 0x11B), COLUMN_MAJOR_COLUMNS, 8)
    cipher.add_key()
    return cipher

# ---------------------------------------------------------------------------------------------
# PRINCE
# ---------------------------------------------------------------------------------------------
# PRINCE numbers bits from the most significant end. Here the state is the 64-bit integer, so
# specification bit k (0 = most significant) is position 63 - k, and nibble n (0 = most
# significant) holds positions 60 - 4n .. 63 - 4n.

PRINCE_SHIFT_ROWS = [0, 5, 10, 15, 4, 9, 14, 3, 8, 13, 2, 7, 12, 1, 6, 11]   # new nibble i = old SR[i]


def _prince_block(first: int) -> list[list[int]]:
    """M_hat^(0) (first = 0) or M_hat^(1) (first = 1) as a 16x16 binary matrix, MSB-first."""
    def m(k: int) -> list[list[int]]:           # identity with entry k cleared
        return [[int(i == j and i != k) for j in range(4)] for i in range(4)]
    blocks = [[m((first + i + j) % 4) for j in range(4)] for i in range(4)]
    return [[blocks[i // 4][j // 4][i % 4][j % 4] for j in range(16)] for i in range(16)]


def _prince_m_prime_rows() -> list[int]:
    """M' = diag(M_hat0, M_hat1, M_hat1, M_hat0) as row masks over positions 0..63."""
    rows = [0] * 64
    for chunk, first in enumerate((0, 1, 1, 0)):
        block = _prince_block(first)
        for i in range(16):
            for j in range(16):
                if block[i][j]:
                    rows[63 - (16 * chunk + i)] |= 1 << (63 - (16 * chunk + j))
    return rows


def _prince_nibbles(order: list[int]) -> dict[int, int]:
    """Nibble permutation in specification numbering (new nibble i = old nibble order[i])."""
    mapping = {}
    for new, old in enumerate(order):
        for k in range(4):
            mapping[60 - 4 * old + k] = 60 - 4 * new + k
    return mapping


def prince(forward: int = 5, backward: int = 5) -> Primitive:
    """PRINCEcore with ``forward`` rounds R_i = (S, M', SR, key), the middle layer (S, M', S^-1)
    and ``backward`` rounds (key, SR^-1, M', S^-1), as one step (query it with one round).
    PRINCE itself has 5 + 5."""
    cipher = Primitive(f"PRINCE-{forward}+{backward}", 64)
    m_prime = _prince_m_prime_rows()
    inverse_sbox = _inverse(PRINCE_SBOX)
    inverse_shift = [PRINCE_SHIFT_ROWS.index(i) for i in range(16)]
    cipher.add_key()
    for _ in range(forward):
        cipher.sbox_layer(PRINCE_SBOX, 4)
        cipher.linear_rows(m_prime, range(64))
        cipher.permute(_prince_nibbles(PRINCE_SHIFT_ROWS))
        cipher.add_key()
    cipher.sbox_layer(PRINCE_SBOX, 4)
    cipher.linear_rows(m_prime, range(64))
    cipher.sbox_layer(inverse_sbox, 4)
    for _ in range(backward):
        cipher.add_key()
        cipher.permute(_prince_nibbles(inverse_shift))
        cipher.linear_rows(m_prime, range(64))
        cipher.sbox_layer(inverse_sbox, 4)
    cipher.add_key()
    return cipher


def prince_round() -> Primitive:
    """The forward PRINCE round R_i on its own, for iterating."""
    cipher = Primitive("PRINCE-round", 64)
    cipher.sbox_layer(PRINCE_SBOX, 4)
    cipher.linear_rows(_prince_m_prime_rows(), range(64))
    cipher.permute(_prince_nibbles(PRINCE_SHIFT_ROWS))
    cipher.add_key()
    return cipher


# ---------------------------------------------------------------------------------------------
# QARMA-64
# ---------------------------------------------------------------------------------------------

QARMA_SBOXES = {
    0: (0, 14, 2, 10, 9, 15, 8, 11, 6, 4, 3, 7, 13, 12, 1, 5),
    1: (10, 13, 14, 6, 15, 7, 3, 5, 9, 8, 0, 12, 11, 1, 2, 4),
    2: (11, 6, 8, 15, 12, 0, 9, 14, 3, 7, 4, 5, 13, 2, 1, 10),
}
QARMA_TAU = (0, 11, 6, 13, 10, 1, 12, 7, 5, 14, 3, 8, 15, 4, 9, 2)   # new cell i = old cell tau[i]
QARMA_MIX = (0, 1, 2, 1)       # M = Q = circ(0, rho, rho^2, rho); rho rotates a cell left by one bit


def qarma(sigma: int = 1) -> Primitive:
    """One full forward round of QARMA-64 with the S-box sigma_0, sigma_1 or sigma_2: AddRoundTweakey
    (key, tweak and constant material), ShuffleCells tau, MixColumns with M = circ(0, rho, rho^2, rho)
    and SubCells. Cell ``j`` is the ``j``-th nibble printed (cell 0 is the most significant) at
    positions 4j..4j+3, the cells form a 4x4 matrix row by row. The short first round of the cipher
    (without shuffle and mix) and the central reflector are not part of the iterated round."""
    if sigma not in QARMA_SBOXES:
        raise ValueError("QARMA has the S-boxes sigma_0, sigma_1 and sigma_2")
    cipher = Primitive(f"QARMA-64-sigma{sigma}", 64)
    cipher.add_key()
    cipher.permute(cell_mapping(QARMA_TAU, 4))
    apply_columns(cipher, rotation_circulant_rows(QARMA_MIX, 4), ROW_MAJOR_COLUMNS, 4)
    cipher.sbox_layer(QARMA_SBOXES[sigma], 4)
    return cipher


def toy() -> Primitive:
    """A 16-bit example cipher for the documentation and the tests: SubCells (PRESENT S-box on the
    four nibbles), a nibble shuffle (new nibble i = old nibble ``[0, 2, 1, 3][i]``), MixColumn
    (every nibble becomes the XOR of the other three) and a key addition."""
    cipher = Primitive("Toy", 16)
    cipher.sbox_layer(PRESENT_SBOX, 4)
    cipher.permute(cell_mapping([0, 2, 1, 3], 4))
    apply_columns(cipher, binary_rows(ALMOST_MDS, 4, None), [[0, 1, 2, 3]], 4)
    cipher.add_key()
    return cipher
