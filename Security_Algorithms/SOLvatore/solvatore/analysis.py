"""Searches built on :class:`~solvatore.search.IntegralSearch`: the longest distinguisher of a
primitive and distinguishers with as few active bits as possible."""

from __future__ import annotations

from collections.abc import Callable, Iterable

from . import parallel
from .primitive import Primitive
from .search import Distinguisher, IntegralSearch


def longest_distinguisher(primitive: Primitive, max_rounds: int, constant_count: int = 1,
                          progress: Callable[[int, Distinguisher | None], None] | None = None,
                          symmetry: bool = True, jobs: int = 1) -> Distinguisher | None:
    """Increase the number of rounds until no input with ``constant_count`` constant bits has a
    balanced output bit; return the distinguisher found for the last round count that had one
    (None when even one round has none). With ``jobs > 1`` every round count is searched on that
    many processes."""
    search = IntegralSearch(primitive, max_rounds) if jobs <= 1 else None
    best = None
    for rounds in range(1, max_rounds + 1):
        if search is None:
            found = next(parallel.scan(primitive, rounds, constant_count, None, jobs, symmetry), None)
        else:
            found = search.find_distinguisher(rounds, constant_count, symmetry=symmetry)
        if progress is not None:
            progress(rounds, found)
        if found is None:
            break
        best = found
    return best


def grow_constants(search: IntegralSearch, rounds: int, start: Iterable[Iterable[int]] | None = None,
                   beam: int = 8, levels: int | None = None,
                   progress: Callable[[int, list[Distinguisher]], None] | None = None) -> list[Distinguisher]:
    """Make distinguishers cheaper by fixing more input bits.

    Start from the given sets of constant bits (default: every single bit that gives a
    distinguisher) and repeatedly try to add one more constant bit to each set while some output
    bit stays balanced. Each level keeps the ``beam`` sets with the most balanced bits. Returns
    the distinguishers of the last level that had any, i.e. those with the most constant bits
    (the fewest chosen inputs, 2^active). ``levels`` limits how many bits are added.
    """
    if start is None:
        level = list(search.distinguishers(rounds, 1))
    else:
        level = []
        for constant in start:
            constant = tuple(sorted(set(constant)))
            balanced = search.balanced_bits(search.active_bits(constant), rounds)
            if balanced:
                level.append(Distinguisher(rounds, constant, tuple(balanced)))
    level = _best(level, beam)
    added = 0
    while level and (levels is None or added < levels):
        if progress is not None:
            progress(len(level[0].constant), level)
        tried: set[tuple[int, ...]] = set()
        following: list[Distinguisher] = []
        for found in level:
            for bit in range(search.size):
                if bit in found.constant:
                    continue
                constant = tuple(sorted(found.constant + (bit,)))
                if constant in tried:
                    continue
                tried.add(constant)
                balanced = search.balanced_bits(search.active_bits(constant), rounds)
                if balanced:
                    following.append(Distinguisher(rounds, constant, tuple(balanced)))
        if not following:
            return level
        level = _best(following, beam)
        added += 1
    return level


def _best(found: list[Distinguisher], beam: int) -> list[Distinguisher]:
    return sorted(found, key=lambda d: (-len(d.balanced), d.constant))[:beam]
