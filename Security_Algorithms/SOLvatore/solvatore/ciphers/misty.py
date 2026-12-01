"""MISTY1 (RFC 2994): the functions FI, FO and FL on bits.

State: the 64-bit plaintext integer ``D0 << 32 | D1``, so ``D1`` is at positions 0..31 and ``D0`` at
32..63 (``D0`` is the leftmost half of the block). Words are stored least significant bit first.

The search iterates one *step* of two rounds of the cipher, preceded by the FL layer that the
cipher applies before every even round:

    D0 = FL(D0); D1 = FL(D1); D1 ^= FO(D0); D0 ^= FO(D1)

Four steps are the eight rounds of MISTY1; the final FL layer after round 8 is
:func:`fl_layer`. The key material of a step, in the order in which the operations consume it:
for each FL (``D0`` first) the AND key and the OR key (16 bits each); then for each FO
(``FO(D0)`` first) ``EK[k]`` (16 bits), the key of the first FI, ``EK[k+2]``, the key of the second FI,
``EK[k+7]``, the key of the third FI and ``EK[k+4]`` (indices as in the RFC). The key of an FI is
given as 7 bits (``key >> 9``, added to ``d7``) followed by 9 bits (``key & 0x1ff``, added to
``d9``), each least significant bit first.

Division property: XOR with key material changes nothing. In FL the key is an operand of an AND
and an OR, so the key bits are live variables of division value 0 (``load_key``): the AND with a key
passes the other operand's division value on, which is what makes FL non-trivial for the property.
"""

from __future__ import annotations

from ..primitive import Primitive, word
from .misty_tables import S7, S9


def _fi(cipher: Primitive, x: list[int]) -> None:
    """FI on the 16-bit word at positions ``x`` (``d7`` = bits 0..6, ``d9`` = bits 7..15 of the
    input); the output word is ``d7 << 9 | d9`` with the new ``d9`` in bits 0..8."""
    d7, d9 = x[:7], x[7:]
    cipher.sbox(S9, d9)
    cipher.xor_word(d9[:7], d7)                      # d9 = S9[d9] ^ d7
    cipher.sbox(S7, d7)
    cipher.xor_word(d7, d9[:7])                      # d7 = S7[d7] ^ (d9 & 0x7f)
    cipher.add_key(d7)                               # d7 ^= key >> 9
    cipher.add_key(d9)                               # d9 ^= key & 0x1ff
    cipher.sbox(S9, d9)
    cipher.xor_word(d9[:7], d7)                      # d9 = S9[d9] ^ d7
    mapping = {d9[j]: x[j] for j in range(9)} | {d7[i]: x[9 + i] for i in range(7)}
    cipher.permute(mapping)                          # output = d7 << 9 | d9


def _fo(cipher: Primitive, source: list[int], target: list[int], scratch: list[int]) -> None:
    """``target ^= FO(source)`` for 32-bit words; ``scratch`` is 32 zero bits."""
    cipher.xor_word(scratch, source)
    t1, t0 = scratch[:16], scratch[16:]
    cipher.add_key(t0)
    _fi(cipher, t0)
    cipher.xor_word(t0, t1)
    cipher.add_key(t1)
    _fi(cipher, t1)
    cipher.xor_word(t1, t0)
    cipher.add_key(t0)
    _fi(cipher, t0)
    cipher.xor_word(t0, t1)
    cipher.add_key(t1)
    # FO_OUT = t1 << 16 | t0: the halves swap places on the way out
    cipher.xor_word(target[:16], t0, consume=True)
    cipher.xor_word(target[16:], t1, consume=True)


def _fl(cipher: Primitive, x: list[int], scratch: list[int]) -> None:
    """FL on the 32-bit word at ``x`` (``d0`` = bits 16..31, ``d1`` = bits 0..15):
    ``d1 ^= d0 & k1; d0 ^= d1 | k2`` where ``a | k = a ^ k ^ (a & k)``. ``scratch`` is 16 zero bits."""
    d1, d0 = x[:16], x[16:]
    cipher.load_key(scratch)
    for i in range(16):
        cipher.and_xor(d1[i], d0[i], scratch[i])
    cipher.clear(scratch)
    cipher.load_key(scratch)
    for i in range(16):
        cipher.xor(d0[i], d1[i], scratch[i])
        cipher.and_xor(d0[i], d1[i], scratch[i])
    cipher.clear(scratch)


def misty1(fl: bool = True) -> Primitive:
    """Two rounds of MISTY1 (see the module documentation), with the FL layer in front when ``fl``."""
    cipher = Primitive("MISTY1" if fl else "MISTY1-FO", 64)
    d1, d0 = word(0, 32), word(32, 32)
    fo_scratch = cipher.scratch(32)
    if fl:
        fl_scratch = cipher.scratch(16)
        _fl(cipher, d0, fl_scratch)
        _fl(cipher, d1, fl_scratch)
    _fo(cipher, d0, d1, fo_scratch)
    _fo(cipher, d1, d0, fo_scratch)
    return cipher


def fl_layer() -> Primitive:
    """The two FL functions on ``D0`` and ``D1`` (the layer after the eighth round)."""
    cipher = Primitive("MISTY1-FL", 64)
    scratch = cipher.scratch(16)
    _fl(cipher, word(32, 32), scratch)
    _fl(cipher, word(0, 32), scratch)
    return cipher
