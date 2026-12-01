"""Script-style interface: ``CipherDescription`` and ``Solvatore``.

This is a thin layer over :class:`~solvatore.primitive.Primitive` and
:class:`~solvatore.search.IntegralSearch` for scripts that name state bits ``"s0"`` ... ``"sN"`` and
describe a cipher with named S-boxes and permutations in cycle notation::

    from solvatore.compat import CipherDescription, Solvatore

    present = CipherDescription(64)
    present.add_sbox("S-box", SBOX)
    for i in range(16):
        bits = [f"s{4 * i + k}" for k in range(4)]
        present.apply_sbox("S-box", bits, bits)
    present.apply_permutation(["s1", "s16", "s4"])      # s1 -> s16 -> s4 -> s1
    ...

    solver = Solvatore()
    solver.load_cipher(present)
    solver.set_rounds(9)
    solver.is_bit_balanced(0, 9, {i for i in range(64) if i != 1})

S-box inputs are listed least significant bit first.
"""

from __future__ import annotations

import re
from collections.abc import Iterable, Sequence

from .primitive import Primitive
from .search import Distinguisher, IntegralSearch


def _position(name: str | int, size: int) -> int:
    """``"s17"`` or ``17`` -> 17, checked against the state size."""
    if isinstance(name, str):
        match = re.fullmatch(r"s(\d+)", name.strip())
        if match is None:
            raise ValueError(f"not a state bit name: {name!r} (expected 's0' ... 's{size - 1}')")
        value = int(match.group(1))
    else:
        value = int(name)
    if not 0 <= value < size:
        raise ValueError(f"bit {name!r} is outside the state (0..{size - 1})")
    return value


class CipherDescription:
    """Describe one round with named S-boxes and permutations; see the module documentation."""

    def __init__(self, state_size: int, name: str = "cipher") -> None:
        self.state_size = state_size
        self.primitive = Primitive(name, state_size)
        self._sboxes: dict[str, tuple[int, ...]] = {}

    def add_sbox(self, name: str, table: Sequence[int]) -> None:
        """Register an S-box under ``name`` (a table with ``2**n`` entries)."""
        table = tuple(int(v) for v in table)
        if len(table) < 2 or len(table) & (len(table) - 1):
            raise ValueError("an S-box table needs a power of two entries")
        self._sboxes[name] = table

    def apply_sbox(self, name: str, in_bits: Iterable[str | int], out_bits: Iterable[str | int]) -> None:
        """Apply the S-box ``name`` to the listed state bits, writing the result to ``out_bits``."""
        if name not in self._sboxes:
            raise KeyError(f"unknown S-box {name!r}; add it with add_sbox first")
        inputs = [_position(b, self.state_size) for b in in_bits]
        outputs = [_position(b, self.state_size) for b in out_bits]
        self.primitive.sbox(self._sboxes[name], inputs, outputs)

    def apply_permutation(self, cycle: Sequence[str | int]) -> None:
        """Move every bit of the cycle to the next one (the last to the first)."""
        positions = [_position(b, self.state_size) for b in cycle]
        self.primitive.permute({positions[i]: positions[(i + 1) % len(positions)] for i in range(len(positions))})

    def apply_xor(self, target: str | int, *sources: str | int) -> None:
        """``target ^= sources`` (the sources keep their value)."""
        self.primitive.xor(_position(target, self.state_size), *(_position(s, self.state_size) for s in sources))


class Solvatore:
    """Load a description, set the number of rounds, ask which bits are balanced."""

    def __init__(self, threads: int = 1) -> None:
        self.threads = threads
        self.cipher: Primitive | None = None
        self.rounds = 0
        self._search: IntegralSearch | None = None

    def load_cipher(self, cipher: CipherDescription | Primitive) -> None:
        self.cipher = cipher.primitive if isinstance(cipher, CipherDescription) else cipher
        self._search = None
        if self.rounds:
            self.set_rounds(self.rounds)

    def set_rounds(self, rounds: int) -> None:
        if self.cipher is None:
            raise RuntimeError("load a cipher first")
        self.rounds = rounds
        self._search = IntegralSearch(self.cipher, rounds, self.threads)

    def _model(self) -> IntegralSearch:
        if self._search is None:
            raise RuntimeError("load a cipher and set the number of rounds first")
        return self._search

    def is_bit_balanced(self, bit: int, rounds: int, active_bits: Iterable[int]) -> bool:
        """Is output ``bit`` balanced after ``rounds`` rounds when ``active_bits`` take all values?"""
        return self._model().is_balanced(bit, active_bits, rounds)

    def is_reachable(self, start_bits: Iterable[int], end_bits: Iterable[int], rounds: int) -> bool:
        """Is there a division trail from the vector with ones at ``start_bits`` to the vector with
        ones at ``end_bits`` after ``rounds`` rounds?"""
        return self._model().trail_exists(start_bits, end_bits, rounds)

    def distinguisher_exists(self, rounds: int | None = None) -> tuple[bool, tuple[int, int] | None]:
        """Try every choice of one constant bit: ``(True, (constant_bit, balanced_bit))`` for the
        first distinguisher, ``(False, None)`` when there is none."""
        found: Distinguisher | None = self._model().find_distinguisher(rounds)
        if found is None:
            return False, None
        return True, (found.constant[0], found.balanced[0])
