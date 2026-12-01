"""Division trails through an S-box and their CNF encoding.

For an S-box ``S`` from ``n`` to ``m`` bits and vectors ``u`` (input) and ``v`` (output), write
``S(x)^v`` for the product of the output bits selected by ``v``. The bit-based division property
propagates from ``u`` to ``v`` when the algebraic normal form (ANF) of ``S(x)^v`` contains a
monomial ``x^w`` with ``w >= u`` (bitwise). Of the vectors ``v`` reachable from ``u`` only the
minimal ones matter, because a larger vector is implied by a smaller one; the set of pairs
``(u, v)`` with ``v`` minimal is the *division trail table* of the S-box.

The SAT model needs this table as clauses over the ``n + m`` bits of ``(u, v)``: every pair that is
not in the table must be excluded. :func:`forbidden_cubes` covers the excluded points with a small
number of cubes (each cube becomes one clause), found by growing every uncovered point into a
largest cube that avoids the allowed pairs.
"""

from __future__ import annotations

from functools import lru_cache
from typing import Sequence


def anf(truth_table: Sequence[int]) -> list[int]:
    """Coefficients of the algebraic normal form (Moebius transform) of a Boolean function given
    by its truth table; coefficient ``w`` belongs to the monomial ``prod(x_i for bits i of w)``."""
    coefficients = [bit & 1 for bit in truth_table]
    size = len(coefficients)
    step = 1
    while step < size:
        for start in range(0, size, 2 * step):
            for i in range(start, start + step):
                coefficients[i + step] ^= coefficients[i]
        step *= 2
    return coefficients


def algebraic_degree(truth_table: Sequence[int]) -> int:
    """Largest weight of a monomial in the ANF (-1 for the zero function)."""
    return max((bin(w).count("1") for w, c in enumerate(anf(truth_table)) if c), default=-1)


def _down_closure(indicator: list[int], n: int) -> list[int]:
    """``result[u] = 1`` when ``indicator[w] = 1`` for some ``w >= u``."""
    result = indicator[:]
    for bit in range(n):
        mask = 1 << bit
        for u in range(1 << n):
            if not u & mask and result[u | mask]:
                result[u] = 1
    return result


def _minimal(vectors: list[int]) -> list[int]:
    """The elements that have no proper sub-vector in the list."""
    ordered = sorted(set(vectors), key=lambda v: bin(v).count("1"))
    kept: list[int] = []
    for v in ordered:
        if not any(k & v == k for k in kept):
            kept.append(v)
    return sorted(kept)


@lru_cache(maxsize=None)
def division_table(table: tuple[int, ...], in_bits: int, out_bits: int) -> dict[int, list[int]]:
    """For every input vector ``u`` the minimal output vectors ``v`` it propagates to."""
    if len(table) != 1 << in_bits:
        raise ValueError("table size does not match the number of input bits")
    reach: list[list[int]] = []          # reach[v][u]: u -> v is possible
    for v in range(1 << out_bits):
        product = [int(table[x] & v == v) for x in range(1 << in_bits)]
        reach.append(_down_closure(anf(product), in_bits))
    return {u: _minimal([v for v in range(1 << out_bits) if reach[v][u]]) for u in range(1 << in_bits)}


def allowed_points(table: tuple[int, ...], in_bits: int, out_bits: int) -> list[int]:
    """The table as points ``u | v << in_bits`` of the ``in_bits + out_bits`` dimensional cube."""
    trails = division_table(table, in_bits, out_bits)
    return sorted(u | v << in_bits for u, vs in trails.items() for v in vs)


def _cube_points(mask: int, value: int, width: int) -> int:
    """The points of a cube as a bit set (bit ``p`` set when point ``p`` lies in the cube)."""
    points = 1 << value
    for bit in range(width):
        if not mask >> bit & 1:
            points |= points << (1 << bit)
    return points


@lru_cache(maxsize=None)
def forbidden_cubes(table: tuple[int, ...], in_bits: int, out_bits: int) -> tuple[tuple[int, int], ...]:
    """Cubes ``(mask, value)`` that together cover exactly the points outside the division trail
    table. A point ``p`` lies in a cube when ``p & mask == value``; the clause for the cube says
    "not all bits in ``mask`` take the values in ``value``"."""
    width = in_bits + out_bits
    full = (1 << width) - 1
    everything = (1 << (1 << width)) - 1
    allowed = 0
    for p in allowed_points(table, in_bits, out_bits):
        allowed |= 1 << p
    forbidden = everything & ~allowed

    def grow(point: int) -> tuple[int, int]:
        # Free one coordinate at a time while the cube still avoids every allowed point. Output
        # coordinates go first: that favours clauses "u has these bits => v has one of those".
        mask = full
        for bit in list(range(in_bits, width)) + list(range(in_bits)):
            trial = mask & ~(1 << bit)
            if not _cube_points(trial, point & trial, width) & allowed:
                mask = trial
        return mask, point & mask

    cubes: list[tuple[int, int]] = []
    points: list[int] = []
    uncovered = forbidden
    while uncovered:
        point = (uncovered & -uncovered).bit_length() - 1
        cube = grow(point)
        cubes.append(cube)
        points.append(_cube_points(*cube, width))
        uncovered &= ~points[-1]

    # Drop cubes whose points the remaining cubes already cover.
    suffix = [0] * (len(cubes) + 1)
    for i in range(len(cubes) - 1, -1, -1):
        suffix[i] = suffix[i + 1] | points[i]
    kept: list[tuple[int, int]] = []
    kept_points = 0
    for i, cube in enumerate(cubes):
        if points[i] & ~(kept_points | suffix[i + 1]):
            kept.append(cube)
            kept_points |= points[i]
    return tuple(kept)


def is_permutation(table: Sequence[int]) -> bool:
    return sorted(table) == list(range(len(table)))
