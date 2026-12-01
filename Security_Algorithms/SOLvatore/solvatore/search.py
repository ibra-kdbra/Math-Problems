"""Search for integral distinguishers with the bit-based division property and a SAT solver.

Every bit of the state after round ``r`` gets a Boolean variable: its *division value*. A set of
inputs in which the bits of ``A`` take all values and the other bits are constant has the
division property of the vector ``k`` with ``k_i = 1`` exactly for ``i`` in ``A``. A *division
trail* is a sequence of vectors, one per round, in which each step is allowed by the propagation
rules below. Output bit ``i`` is *balanced* after ``R`` rounds (it XORs to zero over the input set,
whatever the key) when no trail leads from ``k`` to the unit vector ``e_i``. The clauses below
allow exactly the trails, so "balanced" is "the SAT problem is unsatisfiable".

Propagation rules (Xiang, Zhang, Bao, Lin 2016; Sun, Wang, Wang 2017):

* COPY ``a -> (b_1, ..., b_k)``: ``a = b_1 + ... + b_k`` (as integers, so at most one ``b_j`` is 1);
* XOR ``(a_1, ..., a_k) -> b``: ``b = a_1 + ... + a_k``;
* AND ``(a_1, a_2) -> b``: ``b = a_1 OR a_2``;
* S-box: the pairs ``(u, v)`` of its division trail table (:mod:`solvatore.division`);
* XOR with a key or a constant: no change.

A linear map ``y = M x`` copies every ``x_j`` to the rows that use it and XORs the copies of each
row; a modular addition is expanded into its ripple-carry circuit of XOR, AND and COPY gates.

The model for ``R`` rounds is built once. The clauses of round ``r`` carry a guard literal, so a
query about ``t <= R`` rounds simply switches the later rounds off with solver assumptions, and
every query is a single incremental ``solve`` call.
"""

from __future__ import annotations

from dataclasses import dataclass
from itertools import combinations
from typing import Iterable, Iterator, Sequence

import pycryptosat

from .division import forbidden_cubes
from .primitive import (AddConstant, AddKey, AndXor, Clear, LinearMap, ModularAdd, Permutation, Primitive,
                        SBox, Xor)


@dataclass(frozen=True)
class Distinguisher:
    """An integral distinguisher: with ``constant`` bits fixed and every other input bit active,
    the ``balanced`` bits of the state after ``rounds`` rounds XOR to zero over all inputs."""
    rounds: int
    constant: tuple[int, ...]
    balanced: tuple[int, ...]


class IntegralSearch:
    """SAT model of ``rounds`` rounds of a :class:`~solvatore.primitive.Primitive`."""

    def __init__(self, primitive: Primitive, rounds: int, threads: int = 1) -> None:
        if rounds < 0:
            raise ValueError("the number of rounds must not be negative")
        self.primitive = primitive
        self.rounds = rounds
        self._solver = pycryptosat.Solver(threads=threads)
        self._variables = 0
        self._guards: list[int] = []                 # guard literal of round r+1 at index r
        self._states: list[list[int]] = [self._new_vars(primitive.size)]
        self._output_selectors: dict[int, int] = {}  # round -> selector of "at most one bit"
        self._guard: int | None = None
        for _ in range(rounds):
            self._build_round()

    # ------------------------------------------------------------------------------------------
    # Public queries
    # ------------------------------------------------------------------------------------------

    @property
    def size(self) -> int:
        return self.primitive.size

    def state_variables(self, round_index: int) -> list[int]:
        """SAT variables of the division values after ``round_index`` rounds (0 = input)."""
        self._check_rounds(round_index)
        return list(self._states[round_index])

    def active_bits(self, constant: Iterable[int]) -> list[int]:
        """All state bits except ``constant``."""
        constant = set(self._bits(constant))
        return [i for i in range(self.size) if i not in constant]

    def is_balanced(self, bit: int, active: Iterable[int], rounds: int | None = None) -> bool:
        """Is output ``bit`` balanced after ``rounds`` rounds (default: all modelled rounds) when
        the ``active`` input bits take all values and the others are constant?"""
        rounds = self._check_rounds(rounds)
        [bit] = self._bits([bit])
        return not self.trail_exists(self._bits(active), [bit], rounds)

    def balanced_bits(self, active: Iterable[int], rounds: int | None = None) -> list[int]:
        """Every balanced output bit, found with one solver call per unbalanced bit plus one.

        Each satisfiable call returns a trail to some unit vector ``e_i`` whose bit is still a
        candidate; that bit is unbalanced and leaves the candidates. When no trail reaches any
        remaining candidate the remaining candidates are exactly the balanced bits.
        """
        rounds = self._check_rounds(rounds)
        inputs = self._input_assumptions(self._bits(active))
        outputs = self._states[rounds]
        selector = self._at_most_one_selector(rounds)
        candidates = set(range(self.size))
        while candidates:
            query = self._new_var()
            self._solver.add_clause([-query] + [outputs[i] for i in sorted(candidates)])
            assumptions = (self._round_assumptions(rounds) + inputs + [selector, query] +
                           [-outputs[i] for i in range(self.size) if i not in candidates])
            satisfiable, solution = self._solver.solve(assumptions)
            self._solver.add_clause([-query])        # retire this query's clause
            if not satisfiable:
                break
            reached = [i for i in candidates if solution[outputs[i]]]
            candidates.difference_update(reached)
        return sorted(candidates)

    def trail_exists(self, start: Iterable[int], end: Iterable[int], rounds: int | None = None) -> bool:
        """Is there a division trail from the vector with ones at ``start`` (input) to the
        vector with ones at ``end`` (after ``rounds`` rounds)?"""
        rounds = self._check_rounds(rounds)
        end = set(self._bits(end))
        outputs = self._states[rounds]
        assumptions = (self._round_assumptions(rounds) + self._input_assumptions(self._bits(start)) +
                       [v if i in end else -v for i, v in enumerate(outputs)])
        satisfiable, _ = self._solver.solve(assumptions)
        return satisfiable

    def distinguishers(self, rounds: int | None = None, constant_count: int = 1,
                       positions: Iterable[int] | None = None) -> Iterator[Distinguisher]:
        """Yield the distinguishers with ``constant_count`` constant input bits chosen among
        ``positions`` (default: every bit), in lexicographic order of the constant bits."""
        rounds = self._check_rounds(rounds)
        pool = self._bits(range(self.size) if positions is None else positions)
        for constant in combinations(sorted(set(pool)), constant_count):
            balanced = self.balanced_bits(self.active_bits(constant), rounds)
            if balanced:
                yield Distinguisher(rounds, tuple(constant), tuple(balanced))

    def find_distinguisher(self, rounds: int | None = None, constant_count: int = 1) -> Distinguisher | None:
        """The first distinguisher of :meth:`distinguishers`, or None when there is none."""
        return next(self.distinguishers(rounds, constant_count), None)

    # ------------------------------------------------------------------------------------------
    # Assumptions
    # ------------------------------------------------------------------------------------------

    def _check_rounds(self, rounds: int | None) -> int:
        if rounds is None:
            return self.rounds
        if not isinstance(rounds, int) or not 0 <= rounds <= self.rounds:
            raise ValueError(f"rounds must be between 0 and {self.rounds} (the modelled rounds), got {rounds}")
        return rounds

    def _bits(self, bits: Iterable[int]) -> list[int]:
        result = [int(b) for b in bits]
        for b in result:
            if not 0 <= b < self.size:
                raise ValueError(f"bit {b} is outside the state (0..{self.size - 1})")
        return result

    def _round_assumptions(self, rounds: int) -> list[int]:
        return [g if r < rounds else -g for r, g in enumerate(self._guards)]

    def _input_assumptions(self, active: list[int]) -> list[int]:
        active_set = set(active)
        return [v if i in active_set else -v for i, v in enumerate(self._states[0])]

    def _at_most_one_selector(self, rounds: int) -> int:
        """Selector literal that, when assumed, allows at most one 1 in the state of ``rounds``."""
        if rounds not in self._output_selectors:
            selector = self._new_var()
            saved, self._guard = self._guard, selector
            self._at_most_one(self._states[rounds])
            self._guard = saved
            self._output_selectors[rounds] = selector
        return self._output_selectors[rounds]

    # ------------------------------------------------------------------------------------------
    # Clause construction
    # ------------------------------------------------------------------------------------------

    def _new_var(self) -> int:
        self._variables += 1
        return self._variables

    def _new_vars(self, count: int) -> list[int]:
        return [self._new_var() for _ in range(count)]

    def _clause(self, literals: Sequence[int]) -> None:
        if self._guard is None:
            self._solver.add_clause(list(literals))
        else:
            self._solver.add_clause(list(literals) + [-self._guard])

    def _at_most_one(self, literals: Sequence[int]) -> None:
        literals = list(literals)
        if len(literals) <= 6:
            for a, b in combinations(literals, 2):
                self._clause([-a, -b])
            return
        # sequential counter: s_i is true when one of the first i+1 literals is true
        counters = self._new_vars(len(literals) - 1)
        self._clause([-literals[0], counters[0]])
        for i in range(1, len(literals) - 1):
            self._clause([-literals[i], counters[i]])
            self._clause([-counters[i - 1], counters[i]])
            self._clause([-literals[i], -counters[i - 1]])
        self._clause([-literals[-1], -counters[-1]])

    def _sum(self, total: int, parts: Sequence[int]) -> None:
        """``total = parts[0] + parts[1] + ...`` over the integers, with every value in {0, 1}."""
        for p in parts:
            self._clause([-p, total])
        self._clause([-total, *parts])
        self._at_most_one(parts)

    def _copy(self, var: int | None, count: int) -> list[int | None]:
        """COPY rule: ``count`` new variables whose sum is ``var``."""
        if var is None:
            return [None] * count
        if count == 1:
            return [var]
        copies = self._new_vars(count)
        self._sum(var, copies)
        return copies

    def _xor(self, parts: Iterable[int | None]) -> int | None:
        """XOR rule: a new variable equal to the sum of the (non-zero) parts."""
        parts = [p for p in parts if p is not None]
        if not parts:
            return None
        if len(parts) == 1:
            return parts[0]
        total = self._new_var()
        self._sum(total, parts)
        return total

    def _and(self, first: int | None, second: int | None) -> int | None:
        """AND rule: a new variable equal to ``first OR second``. ``None`` is the constant 0."""
        if first is None or second is None:
            return None
        product = self._new_var()
        self._clause([-first, product])
        self._clause([-second, product])
        self._clause([-product, first, second])
        return product

    def _zero(self) -> int:
        """A variable fixed to 0, for a state bit that is known to be zero."""
        var = self._new_var()
        self._solver.add_clause([-var])
        return var

    # ------------------------------------------------------------------------------------------
    # One round
    # ------------------------------------------------------------------------------------------

    def _build_round(self) -> None:
        primitive = self.primitive
        guard = self._new_var()
        self._guards.append(guard)
        self._guard = guard
        current: list[int | None] = list(self._states[-1]) + [None] * primitive.scratch_size

        for op in primitive.operations:
            if isinstance(op, SBox):
                self._apply_sbox(op, current)
            elif isinstance(op, Permutation):
                moved = current[:]
                for old, new in op.moves:
                    moved[new] = current[old]
                current = moved
            elif isinstance(op, Clear):
                for p in op.positions:
                    if current[p] is not None:
                        self._clause([-current[p]])
                    current[p] = None
            elif isinstance(op, Xor):
                parts = [current[op.target]]
                for source in op.sources:
                    if op.consume:
                        parts.append(current[source])
                        current[source] = None
                    else:
                        current[source], used = self._copy(current[source], 2)
                        parts.append(used)
                current[op.target] = self._xor(parts)
            elif isinstance(op, AndXor):
                current[op.first], first = self._copy(current[op.first], 2)
                current[op.second], second = self._copy(current[op.second], 2)
                current[op.target] = self._xor([current[op.target], self._and(first, second)])
            elif isinstance(op, ModularAdd):
                target = [current[p] for p in op.target]
                source = [current[p] for p in op.source]
                total, kept = self._modular_add(target, source, keep_source=not op.consume)
                for p, v in zip(op.target, total):
                    current[p] = v
                for p, v in zip(op.source, kept):
                    current[p] = v
            elif isinstance(op, LinearMap):
                self._apply_linear(op, current)
            elif isinstance(op, AddKey):
                if op.modular:
                    # adding an unknown constant word: a modular addition whose second operand
                    # has division value 0 everywhere
                    key = [self._zero() for _ in op.positions]
                    total, _ = self._modular_add([current[p] for p in op.positions], key, keep_source=False)
                    for p, v in zip(op.positions, total):
                        current[p] = v
            elif isinstance(op, AddConstant):
                pass
            else:  # pragma: no cover - the Operation union is closed
                raise TypeError(f"unknown operation {op!r}")

        if any(v is not None for v in current[primitive.size:]):
            raise ValueError(f"{primitive.name}: scratch bits are not consumed by the end of the round")
        self._states.append([v if v is not None else self._zero() for v in current[:primitive.size]])
        self._guard = None

    def _apply_sbox(self, op: SBox, current: list[int | None]) -> None:
        inputs = [current[p] for p in op.inputs]
        for p in op.inputs:
            current[p] = None
        if all(v is None for v in inputs):
            return                                   # 0 propagates to 0 only
        inputs = [v if v is not None else self._zero() for v in inputs]
        outputs = self._new_vars(op.out_bits)
        variables = inputs + outputs
        for mask, value in forbidden_cubes(op.table, op.in_bits, op.out_bits):
            self._clause([-variables[b] if value >> b & 1 else variables[b]
                          for b in range(len(variables)) if mask >> b & 1])
        for p, v in zip(op.outputs, outputs):
            current[p] = v

    def _apply_linear(self, op: LinearMap, current: list[int | None]) -> None:
        n = len(op.positions)
        inputs = [current[p] for p in op.positions]
        contributions: list[list[int | None]] = [[] for _ in range(n)]
        for j in range(n):
            users = [i for i in range(n) if op.rows[i] >> j & 1]
            for i, copy in zip(users, self._copy(inputs[j], len(users))):
                contributions[i].append(copy)
        for i in range(n):
            current[op.positions[i]] = self._xor(contributions[i])

    def _modular_add(self, a: list[int | None], b: list[int | None],
                     keep_source: bool) -> tuple[list[int | None], list[int | None]]:
        """Ripple-carry circuit of ``a + b mod 2^w`` (least significant bit first):
        ``s_i = a_i ^ b_i ^ c_i``, ``c_{i+1} = ((a_i ^ c_i) & (b_i ^ c_i)) ^ c_i``, ``c_0 = 0``.
        Returns the sum and, when ``keep_source`` is set, the copies of ``b`` left in the state."""
        width = len(a)
        total: list[int | None] = []
        kept: list[int | None] = []
        carry: int | None = None
        for i in range(width):
            last = i == width - 1
            uses = (1 if keep_source else 0) + (1 if last else 2)
            b_copies = self._copy(b[i], uses)
            if keep_source:
                kept.append(b_copies.pop(0))
            else:
                kept.append(None)
            if last:
                total.append(self._xor([a[i], b_copies[0], carry]))
                break
            a_sum, a_carry = self._copy(a[i], 2)
            c_sum, c_left, c_right, c_out = self._copy(carry, 4)
            total.append(self._xor([a_sum, b_copies[0], c_sum]))
            both = self._and(self._xor([a_carry, c_left]), self._xor([b_copies[1], c_right]))
            carry = self._xor([both, c_out])
        return total, kept
