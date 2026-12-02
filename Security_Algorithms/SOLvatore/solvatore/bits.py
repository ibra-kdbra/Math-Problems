"""Bit lists on the command line: ``0-3,7,10-12`` <-> ``[0, 1, 2, 3, 7, 10, 11, 12]``."""

from __future__ import annotations

from collections.abc import Iterable

MAX_BIT = 1 << 16          # larger positions are rejected before any list is built


def parse_bits(text: str, limit: int = MAX_BIT) -> list[int]:
    """Parse ``'0-3,7,10-11'`` into a sorted list without repeats. Raises ValueError for anything
    else, for negative numbers and for positions of ``limit`` or more."""
    bits: set[int] = set()
    for part in (p.strip() for p in text.split(",")):
        if not part:
            continue
        first_text, dash, last_text = part.partition("-")
        try:
            first = int(first_text)
            last = int(last_text) if dash else first
        except ValueError:
            raise ValueError(f"{part!r} is not a bit or a range of bits like 3-7") from None
        if first < 0 or last < first:
            raise ValueError(f"{part!r} is not a valid range")
        if last >= limit:
            raise ValueError(f"bit {last} is out of range (positions are below {limit})")
        bits.update(range(first, last + 1))
    return sorted(bits)


def compact(bits: Iterable[int]) -> str:
    """[0, 1, 2, 5] -> '0-2,5' (the inverse of :func:`parse_bits`); '-' for no bits."""
    values = sorted(bits)
    parts: list[str] = []
    i = 0
    while i < len(values):
        j = i
        while j + 1 < len(values) and values[j + 1] == values[j] + 1:
            j += 1
        parts.append(str(values[i]) if i == j else f"{values[i]}-{values[j]}")
        i = j + 1
    return ",".join(parts) if parts else "-"
