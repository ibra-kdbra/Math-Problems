"""Scan the choices of constant bits on several processes.

Every worker builds its own SAT model once (the solver objects are not shared) and answers the
queries of the chunks it is given. Results come back in the order of the sequential scan, so
the output does not depend on the number of processes.
"""

from __future__ import annotations

import multiprocessing
import os
from collections import deque
from collections.abc import Callable, Iterable, Iterator
from concurrent.futures import Future, ProcessPoolExecutor
from itertools import islice

from .primitive import Primitive
from .search import Distinguisher, IntegralSearch

_search: IntegralSearch | None = None


def _initialise(primitive: Primitive, rounds: int) -> None:
    global _search
    _search = IntegralSearch(primitive, rounds)


def _answer(chunk: list[tuple[int, ...]]) -> list[tuple[tuple[int, ...], tuple[int, ...]]]:
    assert _search is not None
    found = []
    for constant in chunk:
        balanced = _search.balanced_bits(_search.active_bits(constant), _search.rounds)
        if balanced:
            found.append((constant, tuple(balanced)))
    return found


def available_jobs() -> int:
    """Processes this machine can run at once."""
    try:
        return max(1, len(os.sched_getaffinity(0)))
    except AttributeError:               # pragma: no cover - platforms without sched_getaffinity
        return max(1, os.cpu_count() or 1)


def _chunks(items: Iterable[tuple[int, ...]], size: int) -> Iterator[list[tuple[int, ...]]]:
    iterator = iter(items)
    while chunk := list(islice(iterator, size)):
        yield chunk


def scan(primitive: Primitive, rounds: int, constant_count: int = 1, positions: Iterable[int] | None = None,
         jobs: int = 1, symmetry: bool = True,
         progress: Callable[[int, int], None] | None = None) -> Iterator[Distinguisher]:
    """Like :meth:`IntegralSearch.distinguishers` with ``jobs`` worker processes (``jobs <= 1``
    runs in this process). ``progress(done, total)`` is called after each chunk with the number of
    representatives answered and the expected total."""
    local = IntegralSearch(primitive, rounds)
    candidates = local.candidate_sets(constant_count, positions, symmetry)
    total = candidates.estimate
    done = 0
    if jobs <= 1:
        for constant in candidates:
            balanced = local.balanced_bits(local.active_bits(constant), rounds)
            done += 1
            if progress is not None:
                progress(done, total)
            if balanced:
                yield from candidates.expand(rounds, constant, balanced)
        return
    size = max(1, min(16, total // (4 * jobs)))
    context = multiprocessing.get_context("spawn")
    with ProcessPoolExecutor(max_workers=jobs, mp_context=context, initializer=_initialise,
                             initargs=(primitive, rounds)) as pool:
        pending: deque[tuple[list[tuple[int, ...]], Future]] = deque()
        chunks = _chunks(candidates, size)
        exhausted = False
        while pending or not exhausted:
            while not exhausted and len(pending) < 4 * jobs:      # a bounded window of queued chunks
                chunk = next(chunks, None)
                if chunk is None:
                    exhausted = True
                else:
                    pending.append((chunk, pool.submit(_answer, chunk)))
            if not pending:
                break
            chunk, future = pending.popleft()
            found = future.result()
            done += len(chunk)
            if progress is not None:
                progress(done, total)
            for constant, balanced in found:
                yield from candidates.expand(rounds, constant, balanced)
