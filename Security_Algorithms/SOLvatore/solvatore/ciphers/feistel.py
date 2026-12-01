"""Feistel networks and generalised Feistel networks with S-boxes.

Unless noted, a block made of words ``W_0 || W_1 || ... || W_{k-1}`` (``W_0`` printed first,
most significant) is stored as the integer it denotes: ``W_{k-1}`` in the lowest positions.
"""

from __future__ import annotations

from ..layers import word_rotation_rows
from ..primitive import Primitive, word

# ---------------------------------------------------------------------------------------------
# Simon and Simeck
# ---------------------------------------------------------------------------------------------
# (x, y) -> (y ^ f(x) ^ k, x); x is the left (high) word at positions n..2n-1, y at 0..n-1.

SIMON_VERSIONS = (32, 48, 64, 96, 128)


def _feistel_and_rotate(name: str, n: int, and_rotations: tuple[int, int], xor_rotation: int) -> Primitive:
    """f(x) = (x <<< a) & (x <<< b) ^ (x <<< c), XORed into the right word, then the swap."""
    cipher = Primitive(name, 2 * n)
    left, right = word(n, n), word(0, n)
    a, b = and_rotations
    for i in range(n):
        cipher.and_xor(right[i], left[(i - a) % n], left[(i - b) % n])
        cipher.xor(right[i], left[(i - xor_rotation) % n])
    cipher.add_key(right)
    cipher.swap(left, right)
    # rotating both words together commutes with the round
    cipher.add_symmetry([(i + 1) % n if i < n else n + (i - n + 1) % n for i in range(2 * n)])
    return cipher


def simon(block: int = 32) -> Primitive:
    """Simon2n: f(x) = (x <<< 1) & (x <<< 8) ^ (x <<< 2)."""
    if block not in SIMON_VERSIONS:
        raise ValueError(f"Simon has block sizes {SIMON_VERSIONS}")
    return _feistel_and_rotate(f"Simon{block}", block // 2, (1, 8), 2)


def simeck(block: int = 32) -> Primitive:
    """Simeck2n: f(x) = x & (x <<< 5) ^ (x <<< 1)."""
    if block not in (32, 48, 64):
        raise ValueError("Simeck has block sizes 32, 48 and 64")
    return _feistel_and_rotate(f"Simeck{block}", block // 2, (0, 5), 1)

# ---------------------------------------------------------------------------------------------
# Generalised Feistel networks with 4-bit S-boxes
# ---------------------------------------------------------------------------------------------

TWINE_SBOX = (0xC, 0x0, 0xF, 0xA, 0x2, 0xB, 0x9, 0x5, 0x8, 0x3, 0xD, 0x7, 0x1, 0xE, 0x6, 0x4)
TWINE_SHUFFLE = (5, 0, 1, 4, 7, 12, 3, 8, 13, 6, 9, 2, 15, 10, 11, 14)   # nibble h moves to pi[h]


def twine() -> Primitive:
    """TWINE: nibbles X_0 .. X_15 with X_h at positions 4h..4h+3 (X_0 lowest). For j = 0..7,
    X_{2j+1} ^= S(X_{2j} ^ RK_j); then nibble h moves to position pi[h]."""
    cipher = Primitive("TWINE", 64)
    temp = cipher.scratch(4)
    for j in range(8):
        even, odd = word(8 * j, 4), word(8 * j + 4, 4)
        cipher.xor_word(temp, even)
        cipher.add_key(temp)
        cipher.sbox(TWINE_SBOX, temp)
        cipher.xor_word(odd, temp, consume=True)
    cipher.permute({4 * h + k: 4 * TWINE_SHUFFLE[h] + k for h in range(16) for k in range(4)})
    return cipher


LBLOCK_SBOXES = (
    (14, 9, 15, 0, 13, 4, 10, 11, 1, 2, 8, 3, 7, 6, 12, 5),
    (4, 11, 14, 9, 15, 13, 0, 10, 7, 12, 5, 6, 2, 8, 1, 3),
    (1, 14, 7, 12, 15, 13, 0, 6, 11, 5, 9, 3, 2, 4, 8, 10),
    (7, 6, 8, 11, 0, 15, 3, 14, 9, 10, 12, 13, 5, 2, 4, 1),
    (14, 5, 15, 0, 7, 2, 12, 13, 1, 8, 4, 9, 11, 10, 6, 3),
    (2, 13, 11, 12, 15, 14, 0, 9, 7, 10, 6, 3, 1, 8, 4, 5),
    (11, 9, 4, 14, 0, 15, 10, 13, 6, 12, 5, 7, 3, 8, 1, 2),
    (13, 10, 15, 0, 14, 4, 9, 11, 2, 1, 8, 3, 7, 5, 12, 6),
    (8, 7, 14, 5, 15, 13, 0, 6, 11, 12, 9, 10, 2, 4, 1, 3),
    (11, 5, 15, 0, 7, 2, 9, 13, 4, 8, 1, 12, 14, 10, 3, 6),
)
# P of the F function: output nibble U_i is input nibble Z_{LBLOCK_P[i]} (nibble 0 lowest)
LBLOCK_P = (1, 3, 0, 2, 5, 7, 4, 6)


def lblock() -> Primitive:
    """LBlock: the state is X_i (high 32 bits) || X_{i-1}. X_{i+1} = P(S(X_i ^ K_i)) ^ (X_{i-1} <<< 8),
    with S-box s_j on nibble j of X_i, and the new state is X_{i+1} || X_i."""
    cipher = Primitive("LBlock", 64)
    left, right = word(32, 32), word(0, 32)
    temp = cipher.scratch(32)
    cipher.rotate_left(right, 8)
    cipher.xor_word(temp, left)
    cipher.add_key(temp)
    for j in range(8):
        cipher.sbox(LBLOCK_SBOXES[j], temp[4 * j:4 * j + 4])
    cipher.permute({temp[4 * LBLOCK_P[i] + k]: temp[4 * i + k] for i in range(8) for k in range(4)})
    cipher.xor_word(right, temp, consume=True)
    cipher.swap(left, right)
    return cipher

# ---------------------------------------------------------------------------------------------
# DES
# ---------------------------------------------------------------------------------------------
# DES numbers the bits of a word from 1 (most significant). Bit k of the 32-bit half R is
# position 32 - k; the 64-bit block after the initial permutation is L || R, L at 32..63.

DES_EXPANSION = (32, 1, 2, 3, 4, 5, 4, 5, 6, 7, 8, 9, 8, 9, 10, 11, 12, 13, 12, 13, 14, 15, 16, 17,
                 16, 17, 18, 19, 20, 21, 20, 21, 22, 23, 24, 25, 24, 25, 26, 27, 28, 29, 28, 29, 30, 31, 32, 1)
DES_P = (16, 7, 20, 21, 29, 12, 28, 17, 1, 15, 23, 26, 5, 18, 31, 10,
         2, 8, 24, 14, 32, 27, 3, 9, 19, 13, 30, 6, 22, 11, 4, 25)
DES_SBOXES = (
    ((14, 4, 13, 1, 2, 15, 11, 8, 3, 10, 6, 12, 5, 9, 0, 7),
     (0, 15, 7, 4, 14, 2, 13, 1, 10, 6, 12, 11, 9, 5, 3, 8),
     (4, 1, 14, 8, 13, 6, 2, 11, 15, 12, 9, 7, 3, 10, 5, 0),
     (15, 12, 8, 2, 4, 9, 1, 7, 5, 11, 3, 14, 10, 0, 6, 13)),
    ((15, 1, 8, 14, 6, 11, 3, 4, 9, 7, 2, 13, 12, 0, 5, 10),
     (3, 13, 4, 7, 15, 2, 8, 14, 12, 0, 1, 10, 6, 9, 11, 5),
     (0, 14, 7, 11, 10, 4, 13, 1, 5, 8, 12, 6, 9, 3, 2, 15),
     (13, 8, 10, 1, 3, 15, 4, 2, 11, 6, 7, 12, 0, 5, 14, 9)),
    ((10, 0, 9, 14, 6, 3, 15, 5, 1, 13, 12, 7, 11, 4, 2, 8),
     (13, 7, 0, 9, 3, 4, 6, 10, 2, 8, 5, 14, 12, 11, 15, 1),
     (13, 6, 4, 9, 8, 15, 3, 0, 11, 1, 2, 12, 5, 10, 14, 7),
     (1, 10, 13, 0, 6, 9, 8, 7, 4, 15, 14, 3, 11, 5, 2, 12)),
    ((7, 13, 14, 3, 0, 6, 9, 10, 1, 2, 8, 5, 11, 12, 4, 15),
     (13, 8, 11, 5, 6, 15, 0, 3, 4, 7, 2, 12, 1, 10, 14, 9),
     (10, 6, 9, 0, 12, 11, 7, 13, 15, 1, 3, 14, 5, 2, 8, 4),
     (3, 15, 0, 6, 10, 1, 13, 8, 9, 4, 5, 11, 12, 7, 2, 14)),
    ((2, 12, 4, 1, 7, 10, 11, 6, 8, 5, 3, 15, 13, 0, 14, 9),
     (14, 11, 2, 12, 4, 7, 13, 1, 5, 0, 15, 10, 3, 9, 8, 6),
     (4, 2, 1, 11, 10, 13, 7, 8, 15, 9, 12, 5, 6, 3, 0, 14),
     (11, 8, 12, 7, 1, 14, 2, 13, 6, 15, 0, 9, 10, 4, 5, 3)),
    ((12, 1, 10, 15, 9, 2, 6, 8, 0, 13, 3, 4, 14, 7, 5, 11),
     (10, 15, 4, 2, 7, 12, 9, 5, 6, 1, 13, 14, 0, 11, 3, 8),
     (9, 14, 15, 5, 2, 8, 12, 3, 7, 0, 4, 10, 1, 13, 11, 6),
     (4, 3, 2, 12, 9, 5, 15, 10, 11, 14, 1, 7, 6, 0, 8, 13)),
    ((4, 11, 2, 14, 15, 0, 8, 13, 3, 12, 9, 7, 5, 10, 6, 1),
     (13, 0, 11, 7, 4, 9, 1, 10, 14, 3, 5, 12, 2, 15, 8, 6),
     (1, 4, 11, 13, 12, 3, 7, 14, 10, 15, 6, 8, 0, 5, 9, 2),
     (6, 11, 13, 8, 1, 4, 10, 7, 9, 5, 0, 15, 14, 2, 3, 12)),
    ((13, 2, 8, 4, 6, 15, 11, 1, 10, 9, 3, 14, 5, 0, 12, 7),
     (1, 15, 13, 8, 10, 3, 7, 4, 12, 5, 6, 11, 0, 14, 9, 2),
     (7, 11, 4, 1, 9, 12, 14, 2, 0, 6, 10, 13, 15, 3, 5, 8),
     (2, 1, 14, 7, 4, 10, 8, 13, 15, 12, 9, 0, 3, 5, 6, 11)),
)


def des_sbox_table(box: int) -> tuple[int, ...]:
    """S-box ``box`` (0..7) as a 64-entry table indexed least significant bit first.

    The six input bits b1..b6 (b1 first) select row b1 b6 and column b2 b3 b4 b5; the four
    output bits are printed most significant first. Index bit 5 - k here is b_{k+1}, so the
    index read from scratch positions in DES order is the usual 6-bit number b1 b2 b3 b4 b5 b6.
    """
    rows = DES_SBOXES[box]
    table = []
    for x in range(64):
        b = [(x >> (5 - k)) & 1 for k in range(6)]     # b[0] = b1 (most significant)
        table.append(rows[2 * b[0] + b[5]][8 * b[1] + 4 * b[2] + 2 * b[3] + b[4]])
    return tuple(table)


def des() -> Primitive:
    """One DES round on L || R (after the initial permutation): L ^= P(S(E(R) ^ K)), then swap."""
    cipher = Primitive("DES", 64)
    left, right = word(32, 32), word(0, 32)
    expanded = cipher.scratch(48)
    # DES bit k of the 48-bit word (1 = most significant) is expanded[48 - k]
    for k, source in enumerate(DES_EXPANSION, start=1):
        cipher.xor(expanded[48 - k], right[32 - source])
    cipher.add_key(expanded)
    for box in range(8):
        # bits 6*box+1 .. 6*box+6 in DES order; least significant first for the S-box
        inputs = [expanded[48 - (6 * box + 6 - j)] for j in range(6)]
        cipher.sbox(des_sbox_table(box), inputs, inputs[:4])
    # the S-box outputs form the 32-bit word S1..S8 (S1 most significant), positions:
    sbox_word = {32 - (4 * box + 4 - j): expanded[48 - (6 * box + 6 - j)] for box in range(8) for j in range(4)}
    for k, source in enumerate(DES_P, start=1):            # output bit k of P is input bit P[k]
        cipher.xor(left[32 - k], sbox_word[32 - source], consume=True)
    cipher.swap(left, right)
    return cipher

# ---------------------------------------------------------------------------------------------
# SM4
# ---------------------------------------------------------------------------------------------

SM4_SBOX = bytes.fromhex(
    "d690e9fecce13db716b614c228fb2c052b679a762abe04c3aa441326498606999c4250f491ef987a33540b43edcfac62"
    "e4b31ca9c908e89580df94fa758f3fa64707a7fcf37317ba83593c19e6854fa8686b81b27164da8bf8eb0f4b70569d35"
    "1e240e5e6358d1a225227c3b01217887d40046579fd327524c3602e7a0c4c89eeabf8ad240c738b5a3f7f2cef96115a1"
    "e0ae5da49b341a55ad933230f58cb1e31df6e22e8266ca60c02923ab0d534e6fd5db3745defd8e2f03ff6a726d6c5b51"
    "8d1baf92bbddbc7f11d95c411f105ad80ac13188a5cd7bbd2d74d012b8e5b4b08969974a0c96777e65b9f109c56ec684"
    "18f07dec3adc4d2079ee5f3ed7cb3948")


def sm4() -> Primitive:
    """SM4 on X_0 || X_1 || X_2 || X_3 (X_0 at positions 96..127):
    X_4 = X_0 ^ L(tau(X_1 ^ X_2 ^ X_3 ^ rk)), tau = four S-boxes,
    L(B) = B ^ B<<<2 ^ B<<<10 ^ B<<<18 ^ B<<<24; the new state is X_1 || X_2 || X_3 || X_4."""
    cipher = Primitive("SM4", 128)
    x = [word(96 - 32 * i, 32) for i in range(4)]
    temp = cipher.scratch(32)
    for i in (1, 2, 3):
        cipher.xor_word(temp, x[i])
    cipher.add_key(temp)
    cipher.sbox_layer(tuple(SM4_SBOX), 8, temp)
    cipher.linear_rows(word_rotation_rows(32, (2, 10, 18, 24), keep=True), temp)
    cipher.xor_word(x[0], temp, consume=True)
    # (X0, X1, X2, X3) -> (X1, X2, X3, X0)
    cipher.permute({x[i][k]: x[(i - 1) % 4][k] for i in range(4) for k in range(32)})
    return cipher

# ---------------------------------------------------------------------------------------------
# Skipjack
# ---------------------------------------------------------------------------------------------

SKIPJACK_F = bytes.fromhex(
    "a3d70983f848f6f4b321157899b1aff9e72d4d8ace4cca2e5295d91e4e3844280adf02a017f1606812b77ac3e9fa3d53"
    "96846bbaf2639a197caee5f5f7166aa239b67b0fc193811beeb41aead0912fb855b9da853f41bfe05a58805f660bd8"
    "9035d5c0a733066569450094566d989b7697fcb2c2b0fedb20e1ebd6e4dd474a1d42ed9e6e493ccd4327d207d4dec7"
    "671889cb301f8dc68faac874dcc95d5c31a47088612c9f0d2b8750825464267d0340344b1c73d1c4fd3bccfb7fabe6"
    "3e5ba5ad04239c145122f02979717eff8c0ee20cefbc72756f37a1ecd38e628b8610e8087711be924f24c532369dcf"
    "f3a6bbac5e6ca9135725b5e3bda83a0105592a46")


def _skipjack_g(cipher: Primitive, w: list[int]) -> None:
    """The G permutation on the 16-bit word ``w`` (high byte g1, low byte g2): four Feistel rounds
    g_{i+2} = F(g_{i+1} ^ cv) ^ g_i."""
    high, low = w[8:], w[:8]
    temp = cipher.scratch(8)
    for step in range(4):
        source, target = (low, high) if step % 2 == 0 else (high, low)
        cipher.xor_word(temp, source)
        cipher.add_key(temp)
        cipher.sbox(tuple(SKIPJACK_F), temp)
        cipher.xor_word(target, temp, consume=True)
    # high = g5 and low = g6 now: G(w) = g5 || g6


def skipjack(rule: str = "A") -> Primitive:
    """One Skipjack round, rule A or B, on w1 || w2 || w3 || w4 (w1 at positions 48..63).
    A: (w1, w2, w3, w4) -> (G(w1) ^ w4 ^ counter, G(w1), w2, w3)
    B: (w1, w2, w3, w4) -> (w4, G(w1), w1 ^ w2 ^ counter, w3)
    The counter is XORed in as key material. Skipjack runs 8 A, 8 B, 8 A, 8 B."""
    if rule not in ("A", "B"):
        raise ValueError("Skipjack rounds follow rule A or rule B")
    cipher = Primitive(f"Skipjack-{rule}", 64)
    w1, w2, w3, w4 = (word(48 - 16 * i, 16) for i in range(4))
    if rule == "A":
        _skipjack_g(cipher, w1)
        cipher.xor_word(w4, w1)
        cipher.add_key(w4)
        new_order = (w4, w1, w2, w3)
    else:
        cipher.xor_word(w2, w1)
        cipher.add_key(w2)
        _skipjack_g(cipher, w1)
        new_order = (w4, w1, w2, w3)
    destination = (w1, w2, w3, w4)
    cipher.permute({old[k]: new[k] for old, new in zip(new_order, destination, strict=False) for k in range(16)})
    return cipher
