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

The clauses of the model for ``R`` rounds are built once and stored per round. A question about
``t <= R`` rounds uses the first ``t`` rounds: :meth:`IntegralSearch.balanced_bits` hands them to a
new solver together with the input vector as unit clauses (the solver simplifies the instance
before it searches), single trail queries use one incremental solver whose rounds carry guard
literals that assumptions switch on and off.
"""

from __future__ import annotations

import itertools
from collections.abc import Callable, Iterable, Iterator, Sequence
from dataclasses import dataclass
from itertools import combinations
from math import comb

import pycryptosat

from .division import forbidden_cubes
from .primitive import (
    AddConstant,
    AddKey,
    AndXor,
    Clear,
    LinearMap,
    LoadKey,
    ModularAdd,
    Permutation,
    Primitive,
    SBox,
    Xor,
)
from .symmetry import SymmetryGroup

MAX_SETS = 5_000_000          # largest number of constant-bit choices a scan accepts
MAX_ROUNDS = 1000             # largest number of rounds a model accepts


def at_most_one_clauses(literals: Sequence[int], new_var: Callable[[], int]) -> list[list[int]]:
    """Clauses that allow at most one of ``literals`` to be true: pairwise for a few literals,
    a sequential counter (with auxiliary variables from ``new_var``) for more."""
    literals = list(literals)
    if len(literals) <= 6:
        return [[-a, -b] for a, b in combinations(literals, 2)]
    counters = [new_var() for _ in range(len(literals) - 1)]      # counters[i]: one of literals[:i+1] is true
    clauses = [[-literals[0], counters[0]]]
    for i in range(1, len(literals) - 1):
        clauses += [[-literals[i], counters[i]], [-counters[i - 1], counters[i]], [-literals[i], -counters[i - 1]]]
    clauses.append([-literals[-1], -counters[-1]])
    return clauses


@dataclass(frozen=True)
class Distinguisher:
    """An integral distinguisher: with ``constant`` bits fixed and every other input bit active,
    the ``balanced`` bits of the state after ``rounds`` rounds XOR to zero over all inputs."""
    rounds: int
    constant: tuple[int, ...]
    balanced: tuple[int, ...]


class CandidateSets:
    """The constant-bit choices of a scan (see :meth:`IntegralSearch.candidate_sets`). Iterating
    yields one representative per orbit; :meth:`expand` turns the result for a representative into
    the distinguishers of its whole orbit. ``total`` is the number of choices before the symmetry
    reduction and ``estimate`` the expected number of representatives."""

    def __init__(self, pool: list[int], count: int, group: SymmetryGroup, total: int) -> None:
        self.pool, self.count, self.group, self.total = pool, count, group, total

    @property
    def estimate(self) -> int:
        return -(-self.total // len(self.group))

    def __iter__(self) -> Iterator[tuple[int, ...]]:
        trivial = len(self.group) == 1
        for constant in combinations(self.pool, self.count):
            if trivial or self.group.is_representative(constant):
                yield constant

    def expand(self, rounds: int, constant: tuple[int, ...], balanced: Sequence[int]) -> list[Distinguisher]:
        return [Distinguisher(rounds, c, b) for c, b in self.group.expand(constant, balanced)]


class IntegralSearch:
    """SAT model of ``rounds`` rounds of a :class:`~solvatore.primitive.Primitive`."""

    def __init__(self, primitive: Primitive, rounds: int, threads: int = 1) -> None:
        if not isinstance(rounds, int) or not 0 <= rounds <= MAX_ROUNDS:
            raise ValueError(f"the number of rounds must be between 0 and {MAX_ROUNDS}")
        self.primitive = primitive
        self.rounds = rounds
        self._threads = threads
        self._variables = 0
        self._base_clauses: list[tuple[int, ...]] = []             # clauses of every query
        self._round_clauses: list[list[tuple[int, ...]]] = []      # clauses of round r+1 at index r
        self._current: list[tuple[int, ...]] | None = None         # where _clause stores right now
        self._guards: list[int] = []                 # guard literal of round r+1 at index r
        self._states: list[list[int]] = [self._new_vars(primitive.size)]
        self._solver: pycryptosat.Solver | None = None   # incremental solver, built on first use
        self._output_selectors: dict[int, int] = {}  # round -> selector of "at most one bit"
        for _ in range(rounds):
            self._build_round()

    # ------------------------------------------------------------------------------------------
    # Public queries
    # ------------------------------------------------------------------------------------------

    @property
    def size(self) -> int:
        return self.primitive.size

    def statistics(self) -> dict[str, int]:
        """Size of the SAT model: variables and clauses (the per-query clauses are not counted)."""
        clauses = len(self._base_clauses) + sum(len(c) for c in self._round_clauses)
        return {"rounds": self.rounds, "variables": self._variables, "clauses": clauses}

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

    def balanced_bits(self, active: Iterable[int], rounds: int | None = None, fresh: bool = True) -> list[int]:
        """Every balanced output bit, found with one solver call per unbalanced bit plus one.

        Each satisfiable call returns a trail to some unit vector ``e_i`` whose bit is still a
        candidate; that bit is unbalanced and leaves the candidates. When no trail reaches any
        remaining candidate the remaining candidates are exactly the balanced bits.

        With ``fresh`` (the default) the question is put to a new solver that gets the clauses
        of the first ``rounds`` rounds and the input vector as unit clauses; CryptoMiniSat then
        simplifies the instance before searching, which is two to four times faster than assuming
        the input vector on the long-lived solver (``fresh=False``).
        """
        rounds = self._check_rounds(rounds)
        inputs = self._input_assumptions(self._bits(active))
        outputs = self._states[rounds]
        size = self.size
        if fresh:
            solver = pycryptosat.Solver(threads=self._threads)
            for clause in self._base_clauses:
                solver.add_clause(list(clause))
            for clauses in self._round_clauses[:rounds]:
                for clause in clauses:
                    solver.add_clause(list(clause))
            for literal in inputs:
                solver.add_clause([literal])
            fresh_variable = itertools.count(self._variables + 1)
            for clause in at_most_one_clauses(outputs, lambda: next(fresh_variable)):
                solver.add_clause(clause)
            assumptions_base: list[int] = []
        else:
            solver = self._incremental()
            selector = self._at_most_one_selector(rounds)
            assumptions_base = self._round_assumptions(rounds) + inputs + [selector]
            fresh_variable = None
        candidates = set(range(size))
        while candidates:
            query = next(fresh_variable) if fresh_variable is not None else self._new_var()
            solver.add_clause([-query] + [outputs[i] for i in sorted(candidates)])
            assumptions = assumptions_base + [query] + [-outputs[i] for i in range(size) if i not in candidates]
            satisfiable, solution = solver.solve(assumptions)
            solver.add_clause([-query])              # retire this query's clause
            if not satisfiable:
                break
            candidates.difference_update([i for i in candidates if solution[outputs[i]]])
        return sorted(candidates)

    def trail_exists(self, start: Iterable[int], end: Iterable[int], rounds: int | None = None) -> bool:
        """Is there a division trail from the vector with ones at ``start`` (input) to the
        vector with ones at ``end`` (after ``rounds`` rounds)?"""
        rounds = self._check_rounds(rounds)
        end = set(self._bits(end))
        outputs = self._states[rounds]
        assumptions = (self._round_assumptions(rounds) + self._input_assumptions(self._bits(start)) +
                       [v if i in end else -v for i, v in enumerate(outputs)])
        satisfiable, _ = self._incremental().solve(assumptions)
        return satisfiable

    def candidate_sets(self, constant_count: int = 1, positions: Iterable[int] | None = None,
                       symmetry: bool = True, max_sets: int = MAX_SETS) -> CandidateSets:
        """The choices of ``constant_count`` constant bits among ``positions`` (default: all bits)
        that a scan has to try: with ``symmetry`` one per orbit of the primitive's symmetries."""
        pool = sorted(set(self._bits(range(self.size) if positions is None else positions)))
        if not 0 <= constant_count <= len(pool):
            raise ValueError(f"cannot choose {constant_count} constant bits among {len(pool)} positions")
        total = comb(len(pool), constant_count)
        if total > max_sets:
            raise ValueError(f"{total} choices of {constant_count} constant bits among {len(pool)} positions "
                             f"is more than the limit of {max_sets}; restrict the positions or the count")
        group = SymmetryGroup(self.primitive.symmetries if symmetry else (), self.size, pool)
        return CandidateSets(pool, constant_count, group, total)

    def distinguishers(self, rounds: int | None = None, constant_count: int = 1,
                       positions: Iterable[int] | None = None, symmetry: bool = True) -> Iterator[Distinguisher]:
        """Yield the distinguishers with ``constant_count`` constant input bits chosen among
        ``positions`` (default: every bit). Without symmetries they come in lexicographic order of
        the constant bits; with ``symmetry`` (the default) one query is made per orbit of the
        primitive's symmetries and the images of its result follow immediately."""
        rounds = self._check_rounds(rounds)
        candidates = self.candidate_sets(constant_count, positions, symmetry)
        for constant in candidates:
            balanced = self.balanced_bits(self.active_bits(constant), rounds)
            if balanced:
                yield from candidates.expand(rounds, constant, balanced)

    def find_distinguisher(self, rounds: int | None = None, constant_count: int = 1,
                           symmetry: bool = True) -> Distinguisher | None:
        """The first distinguisher of :meth:`distinguishers`, or None when there is none."""
        return next(self.distinguishers(rounds, constant_count, symmetry=symmetry), None)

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

    def _incremental(self) -> pycryptosat.Solver:
        """The long-lived solver for single queries: every round's clauses carry its guard literal
        (assuming the guard switches the round on, assuming its negation off)."""
        if self._solver is None:
            solver = pycryptosat.Solver(threads=self._threads)
            for clause in self._base_clauses:
                solver.add_clause(list(clause))
            for guard, clauses in zip(self._guards, self._round_clauses, strict=True):
                for clause in clauses:
                    solver.add_clause([*clause, -guard])
            self._solver = solver
        return self._solver

    def _at_most_one_selector(self, rounds: int) -> int:
        """Selector literal that, when assumed, allows at most one 1 in the state of ``rounds``."""
        if rounds not in self._output_selectors:
            selector = self._new_var()
            solver = self._incremental()
            for clause in at_most_one_clauses(self._states[rounds], self._new_var):
                solver.add_clause([*clause, -selector])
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
        """Store a clause of the round being built (or a clause of every query outside rounds)."""
        target = self._base_clauses if self._current is None else self._current
        target.append(tuple(literals))

    def _at_most_one(self, literals: Sequence[int]) -> None:
        for clause in at_most_one_clauses(literals, self._new_var):
            self._clause(clause)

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
        """AND rule: a new variable equal to ``first OR second``. ``None`` is the constant 0: the
        product is then the zero function, so the other operand cannot carry a division value
        (a 1 that reaches no output monomial would make the monomial vanish)."""
        if first is None or second is None:
            for operand in (first, second):
                if operand is not None:
                    self._clause([-operand])
            return None
        product = self._new_var()
        self._clause([-first, product])
        self._clause([-second, product])
        self._clause([-product, first, second])
        return product

    def _zero(self) -> int:
        """A variable fixed to 0, for a state bit that is known to be zero."""
        var = self._new_var()
        self._base_clauses.append((-var,))
        return var

    # ------------------------------------------------------------------------------------------
    # One round
    # ------------------------------------------------------------------------------------------

    def _build_round(self) -> None:
        primitive = self.primitive
        self._guards.append(self._new_var())
        self._round_clauses.append([])
        self._current = self._round_clauses[-1]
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
                for p, v in zip(op.target, total, strict=False):
                    current[p] = v
                for p, v in zip(op.source, kept, strict=False):
                    current[p] = v
            elif isinstance(op, LinearMap):
                self._apply_linear(op, current)
            elif isinstance(op, AddKey):
                if op.modular:
                    # adding an unknown constant word: a modular addition whose second operand
                    # has division value 0 everywhere
                    key = [self._zero() for _ in op.positions]
                    total, _ = self._modular_add([current[p] for p in op.positions], key, keep_source=False)
                    for p, v in zip(op.positions, total, strict=False):
                        current[p] = v
            elif isinstance(op, LoadKey):
                for p in op.positions:
                    current[p] = self._zero()       # a key bit: a live variable with division value 0
            elif isinstance(op, AddConstant):
                pass
            else:  # pragma: no cover - the Operation union is closed
                raise TypeError(f"unknown operation {op!r}")

        if any(v is not None for v in current[primitive.size:]):
            raise ValueError(f"{primitive.name}: scratch bits are not consumed by the end of the round")
        self._states.append([v if v is not None else self._zero() for v in current[:primitive.size]])
        self._current = None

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
        for p, v in zip(op.outputs, outputs, strict=False):
            current[p] = v

    def _apply_linear(self, op: LinearMap, current: list[int | None]) -> None:
        n = len(op.positions)
        inputs = [current[p] for p in op.positions]
        contributions: list[list[int | None]] = [[] for _ in range(n)]
        for j in range(n):
            users = [i for i in range(n) if op.rows[i] >> j & 1]
            for i, copy in zip(users, self._copy(inputs[j], len(users)), strict=False):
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
