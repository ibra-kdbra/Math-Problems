"""Describe one round of a cryptographic primitive as a list of bit-level operations.

A :class:`Primitive` has ``size`` state bits, numbered ``0 .. size-1``. Some primitives need
scratch bits inside a round (the input of a Feistel F-function, the six expanded bits that enter
a DES S-box, ...). They are allocated with :meth:`Primitive.scratch` and get the positions
``size, size+1, ...``. A scratch bit is zero at the start of every round and must be zero again
(consumed) at its end.

The same description is used in two ways:

* :mod:`solvatore.search` turns it into SAT clauses that propagate the bit-based division
  property through the round, ignoring keys and constants (XOR with a constant does not change
  the division property);
* :meth:`Primitive.evaluate` runs the round on concrete bits, with the key material supplied by
  the caller, so tests can compare a description with reference test vectors.

Conventions:

* a word is a list of bit positions, least significant bit first;
* an S-box reads the integer ``sum(bit[k] << k)`` from its input positions (least significant
  first) and writes its output the same way;
* :meth:`Primitive.permute` takes a mapping ``new_position[old_position]``.
"""

from __future__ import annotations

import random
from collections.abc import Iterable, Sequence
from dataclasses import dataclass

# --------------------------------------------------------------------------------------------
# Operations. Positions refer to state bits (< size) or scratch bits (>= size).
# --------------------------------------------------------------------------------------------

@dataclass(frozen=True)
class SBox:
    """``outputs <- table[inputs]``. The inputs are consumed (read as the last use of their value)
    unless they are also outputs, which is the usual in-place S-box layer."""
    table: tuple[int, ...]
    in_bits: int
    out_bits: int
    inputs: tuple[int, ...]
    outputs: tuple[int, ...]


@dataclass(frozen=True)
class Permutation:
    """Each pair ``(old, new)`` moves the bit at ``old`` to ``new``; the ``old`` and the ``new``
    positions are the same set, so nothing is lost."""
    moves: tuple[tuple[int, int], ...]


@dataclass(frozen=True)
class Clear:
    """The values at ``positions`` are no longer needed; they become zero. A division trail may
    not lose a 1, so the division values there must be 0."""
    positions: tuple[int, ...]


@dataclass(frozen=True)
class Xor:
    """``target ^= sources[0] ^ sources[1] ^ ...``. The sources keep their value, unless
    ``consume`` is set: then they are zero afterwards (used to empty scratch bits)."""
    target: int
    sources: tuple[int, ...]
    consume: bool = False


@dataclass(frozen=True)
class AndXor:
    """``target ^= first & second``."""
    target: int
    first: int
    second: int


@dataclass(frozen=True)
class ModularAdd:
    """``target <- target + source mod 2^w`` on two words of ``w`` bits (least significant first).
    ``source`` keeps its value unless ``consume`` is set."""
    target: tuple[int, ...]
    source: tuple[int, ...]
    consume: bool = False


@dataclass(frozen=True)
class LinearMap:
    """``positions <- M . positions`` over GF(2). ``rows[i]`` is a bit mask: bit ``j`` of
    ``rows[i]`` set means input ``positions[j]`` contributes to output ``positions[i]``."""
    rows: tuple[int, ...]
    positions: tuple[int, ...]


@dataclass(frozen=True)
class AddKey:
    """Key material enters at ``positions``: XORed (no effect on the division property), or added
    modulo ``2^w`` to the word ``positions`` when ``modular`` is set (that addition is non-linear
    and is modelled like a modular addition of a constant word). :meth:`Primitive.evaluate_round`
    takes the material from the caller."""
    positions: tuple[int, ...]
    modular: bool = False


@dataclass(frozen=True)
class LoadKey:
    """Key material is XORed into the (zero) scratch bits ``positions`` so that they can be used as
    the operand of an AND or OR with a key (as in MISTY1's FL). The division property treats
    them as live variables that carry the division value 0, so a product with a key bit passes
    the other operand's division value on."""
    positions: tuple[int, ...]


@dataclass(frozen=True)
class AddConstant:
    """XOR the fixed constant ``value`` into the word ``positions`` (no effect on the division
    property)."""
    positions: tuple[int, ...]
    value: int


Operation = SBox | Permutation | Clear | Xor | AndXor | ModularAdd | LinearMap | AddKey | LoadKey | AddConstant


# --------------------------------------------------------------------------------------------
# Helpers for words and rotations
# --------------------------------------------------------------------------------------------

def word(start: int, width: int) -> list[int]:
    """Positions ``start .. start+width-1`` as a word (least significant bit first)."""
    return list(range(start, start + width))


def rotation(width: int, amount: int, offset: int = 0) -> dict[int, int]:
    """Mapping of a left rotation by ``amount`` of the word ``offset .. offset+width-1``."""
    return {offset + i: offset + (i + amount) % width for i in range(width)}


def bits_of(value: int, width: int) -> list[int]:
    """The ``width`` low bits of ``value``, least significant first."""
    return [(value >> i) & 1 for i in range(width)]


def value_of(bits: Sequence[int]) -> int:
    """Inverse of :func:`bits_of`."""
    return sum(bit << i for i, bit in enumerate(bits))


# --------------------------------------------------------------------------------------------
# The description
# --------------------------------------------------------------------------------------------

class Primitive:
    """One round of a primitive over ``size`` state bits.

    Build it with the methods below; each appends an operation to :attr:`operations`.
    """

    def __init__(self, name: str, size: int) -> None:
        if size <= 0:
            raise ValueError("a primitive needs at least one state bit")
        self.name = name
        self.size = size
        self.scratch_size = 0
        self.operations: list[Operation] = []
        self.symmetries: list[tuple[int, ...]] = []

    # -- allocation ------------------------------------------------------------------------

    @property
    def width(self) -> int:
        """State bits plus scratch bits."""
        return self.size + self.scratch_size

    def scratch(self, count: int) -> list[int]:
        """Allocate ``count`` new scratch bits and return their positions."""
        start = self.width
        self.scratch_size += count
        return list(range(start, start + count))

    def _check(self, positions: Iterable[int]) -> tuple[int, ...]:
        positions = tuple(int(p) for p in positions)
        for p in positions:
            if not 0 <= p < self.width:
                raise ValueError(f"{self.name}: bit position {p} outside 0..{self.width - 1}")
        return positions

    # -- non-linear layers -------------------------------------------------------------------

    def sbox(self, table: Sequence[int], inputs: Sequence[int], outputs: Sequence[int] | None = None) -> None:
        """Apply an S-box (``len(table) == 2**len(inputs)``), in place unless ``outputs`` is given."""
        inputs = self._check(inputs)
        outputs = inputs if outputs is None else self._check(outputs)
        if len(table) != 1 << len(inputs):
            raise ValueError(f"{self.name}: S-box with {len(table)} entries on {len(inputs)} bits")
        if max(table) >= 1 << len(outputs):
            raise ValueError(f"{self.name}: S-box values do not fit in {len(outputs)} bits")
        if len(set(inputs)) != len(inputs) or len(set(outputs)) != len(outputs):
            raise ValueError(f"{self.name}: repeated bit in an S-box")
        self.operations.append(SBox(tuple(table), len(inputs), len(outputs), inputs, outputs))

    def sbox_layer(self, table: Sequence[int], bits_per_box: int, positions: Sequence[int] | None = None) -> None:
        """Apply the same S-box to consecutive groups of ``bits_per_box`` positions."""
        positions = list(range(self.size)) if positions is None else list(positions)
        if len(positions) % bits_per_box:
            raise ValueError(f"{self.name}: {len(positions)} bits do not split into {bits_per_box}-bit boxes")
        for start in range(0, len(positions), bits_per_box):
            self.sbox(table, positions[start:start + bits_per_box])

    def and_xor(self, target: int, first: int, second: int) -> None:
        """``target ^= first & second``."""
        target, first, second = self._check((target, first, second))
        if len({target, first, second}) != 3:
            raise ValueError(f"{self.name}: AND needs three different bits")
        self.operations.append(AndXor(target, first, second))

    def modular_add(self, target: Sequence[int], source: Sequence[int], consume: bool = False) -> None:
        """``target <- target + source mod 2^w`` (words least significant bit first); with
        ``consume`` the source word is zero afterwards (scratch bits)."""
        target, source = self._check(target), self._check(source)
        if len(target) != len(source) or set(target) & set(source):
            raise ValueError(f"{self.name}: modular addition needs two disjoint words of the same width")
        self.operations.append(ModularAdd(target, source, consume))

    def modular_subtract(self, target: Sequence[int], source: Sequence[int], consume: bool = False) -> None:
        """``target <- target - source mod 2^w``, computed as ``~(~target + source)``."""
        ones = (1 << len(target)) - 1
        self.add_constant(target, ones)
        self.modular_add(target, source, consume)
        self.add_constant(target, ones)

    # -- linear layers -----------------------------------------------------------------------

    def permute(self, mapping: Sequence[int] | dict[int, int]) -> None:
        """Move bit ``i`` to ``mapping[i]``. A sequence covers the state bits ``0 .. size-1``;
        a dict moves only the (state or scratch) bits it names, onto the same set of positions."""
        if not isinstance(mapping, dict):
            if len(mapping) != self.size:
                raise ValueError(f"{self.name}: a permutation list needs {self.size} entries")
            mapping = dict(enumerate(mapping))
        moves = tuple((int(old), int(new)) for old, new in mapping.items() if old != new)
        olds = self._check(old for old, _ in moves)
        news = self._check(new for _, new in moves)
        if len(set(olds)) != len(olds) or set(olds) != set(news):
            raise ValueError(f"{self.name}: the mapping is not a permutation")
        if moves:
            self.operations.append(Permutation(moves))

    def clear(self, positions: Sequence[int]) -> None:
        """Discard the values at ``positions`` (they become zero)."""
        self.operations.append(Clear(self._check(positions)))

    def rotate_left(self, positions: Sequence[int], amount: int) -> None:
        """Rotate the word stored in ``positions`` (least significant bit first) left."""
        positions = list(positions)
        width = len(positions)
        mapping = {positions[i]: positions[(i + amount) % width] for i in range(width)}
        self.permute(mapping)

    def rotate_right(self, positions: Sequence[int], amount: int) -> None:
        self.rotate_left(positions, -amount)

    def swap(self, first: Sequence[int], second: Sequence[int]) -> None:
        """Exchange two words of the same width."""
        mapping = {}
        for a, b in zip(first, second, strict=True):
            mapping[a], mapping[b] = b, a
        self.permute(mapping)

    def xor(self, target: int, *sources: int, consume: bool = False) -> None:
        """``target ^= sources``; with ``consume`` the sources become zero (scratch bits)."""
        checked = self._check((target, *sources))
        target, sources = checked[0], checked[1:]
        if target in sources or len(set(sources)) != len(sources):
            raise ValueError(f"{self.name}: XOR with a repeated bit")
        if sources:
            self.operations.append(Xor(target, sources, consume))

    def xor_word(self, target: Sequence[int], source: Sequence[int], consume: bool = False) -> None:
        """Bitwise ``target ^= source`` for two words of the same width."""
        for t, s in zip(target, source, strict=True):
            self.xor(t, s, consume=consume)

    def linear(self, matrix: Sequence[Sequence[int]], positions: Sequence[int]) -> None:
        """``positions <- matrix . positions`` over GF(2); ``matrix`` is a list of 0/1 rows."""
        positions = self._check(positions)
        if len(matrix) != len(positions) or any(len(row) != len(positions) for row in matrix):
            raise ValueError(f"{self.name}: matrix shape does not match {len(positions)} bits")
        rows = tuple(sum(1 << j for j, entry in enumerate(row) if entry & 1) for row in matrix)
        self.linear_rows(rows, positions)

    def linear_rows(self, rows: Sequence[int], positions: Sequence[int]) -> None:
        """Like :meth:`linear` with each row given as a bit mask over ``positions``."""
        positions = self._check(positions)
        rows = tuple(rows)
        if len(rows) != len(positions):
            raise ValueError(f"{self.name}: {len(rows)} rows for {len(positions)} bits")
        if len(positions) <= 256 and _rank(rows, len(positions)) != len(positions):
            raise ValueError(f"{self.name}: the linear map is not invertible")
        self.operations.append(LinearMap(rows, positions))

    def add_key(self, positions: Sequence[int] | None = None, modular: bool = False) -> None:
        """XOR round-key bits into ``positions`` (default: the whole state), or add a key word
        modulo ``2^w`` when ``modular`` is set."""
        positions = self._check(range(self.size) if positions is None else positions)
        self.operations.append(AddKey(positions, modular))

    def load_key(self, positions: Sequence[int]) -> None:
        """Put key material into the scratch bits ``positions`` (zero before): a key operand for
        :meth:`and_xor`. Discard the bits with :meth:`clear` when they are no longer needed."""
        self.operations.append(LoadKey(self._check(positions)))

    def add_constant(self, positions: Sequence[int], value: int) -> None:
        """XOR a fixed constant into a word (least significant bit first)."""
        positions = self._check(positions)
        if value:
            self.operations.append(AddConstant(positions, value))

    # -- symmetries --------------------------------------------------------------------------

    def add_symmetry(self, mapping: Sequence[int], trials: int = 16) -> None:
        """Declare that the round commutes with the bit permutation ``mapping`` (bit ``i`` moves
        to ``mapping[i]``) when keys and constants are ignored, as for the simultaneous rotation
        of all words of Simon or all lanes of Keccak. The division property of the round is then
        invariant too, and searches over input sets may try one set per orbit. The declaration is
        checked on ``trials`` pseudo-random states."""
        mapping = tuple(int(m) for m in mapping)
        if sorted(mapping) != list(range(self.size)):
            raise ValueError(f"{self.name}: a symmetry must permute the {self.size} state bits")
        rng = random.Random(0x5EED)
        for _ in range(trials):
            state = [rng.getrandbits(1) for _ in range(self.size)]
            moved = [0] * self.size
            for i, bit in enumerate(state):
                moved[mapping[i]] = bit
            image = self.evaluate_round(moved)
            expected = [0] * self.size
            for i, bit in enumerate(self.evaluate_round(state)):
                expected[mapping[i]] = bit
            if image != expected:
                raise ValueError(f"{self.name}: the round does not commute with the given permutation")
        if mapping != tuple(range(self.size)) and mapping not in self.symmetries:
            self.symmetries.append(mapping)

    # -- checks and concrete evaluation ------------------------------------------------------

    def key_bits_per_round(self) -> int:
        """How many key/constant bits one call of :meth:`evaluate_round` consumes."""
        return sum(len(op.positions) for op in self.operations if isinstance(op, AddKey | LoadKey))

    def evaluate_round(self, state: Sequence[int], key: Sequence[int] = ()) -> list[int]:
        """Apply the round to a list of ``size`` bits. ``key`` supplies the bits for the
        :meth:`add_key` operations, in order (missing bits count as zero)."""
        if len(state) != self.size:
            raise ValueError(f"{self.name}: expected {self.size} state bits, got {len(state)}")
        bits = [int(b) & 1 for b in state] + [0] * self.scratch_size
        key = list(key)
        used = 0
        for op in self.operations:
            if isinstance(op, SBox):
                value = self._read(bits, op.inputs)
                for p in op.inputs:
                    bits[p] = 0
                result = op.table[value]
                for k, p in enumerate(op.outputs):
                    bits[p] = (result >> k) & 1
            elif isinstance(op, Permutation):
                moved = bits[:]
                for old, new in op.moves:
                    moved[new] = bits[old]
                bits = moved
            elif isinstance(op, Clear):
                for p in op.positions:
                    bits[p] = 0
            elif isinstance(op, Xor):
                for s in op.sources:
                    bits[op.target] ^= bits[s]
                    if op.consume:
                        bits[s] = 0
            elif isinstance(op, AndXor):
                bits[op.target] ^= bits[op.first] & bits[op.second]
            elif isinstance(op, ModularAdd):
                total = self._read(bits, op.target) + self._read(bits, op.source)
                for k, p in enumerate(op.target):
                    bits[p] = (total >> k) & 1
                if op.consume:
                    for p in op.source:
                        bits[p] = 0
            elif isinstance(op, LinearMap):
                packed = self._read(bits, op.positions)
                for i, row in enumerate(op.rows):
                    bits[op.positions[i]] = (row & packed).bit_count() & 1
            elif isinstance(op, LoadKey):
                for p in op.positions:
                    bits[p] ^= key[used] if used < len(key) else 0
                    used += 1
            elif isinstance(op, AddKey):
                material = [key[used + k] if used + k < len(key) else 0 for k in range(len(op.positions))]
                used += len(op.positions)
                if op.modular:
                    total = self._read(bits, op.positions) + value_of(material)
                    for k, p in enumerate(op.positions):
                        bits[p] = (total >> k) & 1
                else:
                    for k, p in enumerate(op.positions):
                        bits[p] ^= material[k]
            elif isinstance(op, AddConstant):
                for k, p in enumerate(op.positions):
                    bits[p] ^= (op.value >> k) & 1
        if any(bits[self.size:]):
            raise RuntimeError(f"{self.name}: a scratch bit is not zero at the end of the round")
        return bits[:self.size]

    def evaluate(self, state: Sequence[int], rounds: int, keys: Sequence[Sequence[int]] = ()) -> list[int]:
        """Apply ``rounds`` rounds; ``keys[r]`` is the key material of round ``r``."""
        for r in range(rounds):
            state = self.evaluate_round(state, keys[r] if r < len(keys) else ())
        return list(state)

    @staticmethod
    def _read(bits: Sequence[int], positions: Sequence[int]) -> int:
        return sum(bits[p] << k for k, p in enumerate(positions))

    def __repr__(self) -> str:
        return f"Primitive({self.name!r}, {self.size} bits, {len(self.operations)} operations)"


def _rank(rows: Sequence[int], width: int) -> int:
    """Rank over GF(2) of a matrix given as row bit masks."""
    rows = list(rows)
    rank = 0
    for column in range(width):
        pivot = next((i for i in range(rank, len(rows)) if rows[i] >> column & 1), None)
        if pivot is None:
            continue
        rows[rank], rows[pivot] = rows[pivot], rows[rank]
        for i in range(len(rows)):
            if i != rank and rows[i] >> column & 1:
                rows[i] ^= rows[rank]
        rank += 1
    return rank
