"""Command line: ``python -m solvatore COMMAND ...`` (``python -m solvatore -h`` for help)."""

from __future__ import annotations

import argparse
import sys
import time

from . import ciphers
from .analysis import grow_constants, longest_distinguisher
from .search import Distinguisher, IntegralSearch


def parse_bits(text: str) -> list[int]:
    """'0-3,7,10-11' -> [0, 1, 2, 3, 7, 10, 11]."""
    bits: list[int] = []
    for part in filter(None, (p.strip() for p in text.split(","))):
        if "-" in part:
            first, last = (int(v) for v in part.split("-", 1))
            if last < first:
                raise ValueError(f"empty range {part!r}")
            bits.extend(range(first, last + 1))
        else:
            bits.append(int(part))
    return sorted(set(bits))


def bit_list(text: str) -> list[int]:
    try:
        return parse_bits(text)
    except ValueError as error:
        raise argparse.ArgumentTypeError(f"not a bit list: {text!r} ({error})") from None


def show(found: Distinguisher, size: int) -> str:
    active = size - len(found.constant)
    return (f"constant {_compact(found.constant)} ({active} active bits): "
            f"{len(found.balanced)} balanced bits {_compact(found.balanced)}")


def _compact(bits: tuple[int, ...] | list[int]) -> str:
    """[0, 1, 2, 5] -> '0-2,5'."""
    parts, bits = [], list(bits)
    i = 0
    while i < len(bits):
        j = i
        while j + 1 < len(bits) and bits[j + 1] == bits[j] + 1:
            j += 1
        parts.append(str(bits[i]) if i == j else f"{bits[i]}-{bits[j]}")
        i = j + 1
    return ",".join(parts) if parts else "-"


def command_list(_: argparse.Namespace) -> int:
    for name, entry in ciphers.CATALOGUE.items():
        print(f"{name:12s} {entry.summary}")
    return 0


def command_balanced(args: argparse.Namespace) -> int:
    primitive = ciphers.get(args.primitive)
    search = IntegralSearch(primitive, args.rounds)
    if args.active is not None:
        active = args.active
    else:
        active = search.active_bits(args.constant or [])
    balanced = search.balanced_bits(active, args.rounds)
    print(f"{primitive.name}, {args.rounds} rounds, {len(active)} active bits: "
          f"{len(balanced)} balanced bits {_compact(balanced)}")
    return 0


def command_scan(args: argparse.Namespace) -> int:
    primitive = ciphers.get(args.primitive)
    search = IntegralSearch(primitive, args.rounds)
    count = 0
    for found in search.distinguishers(args.rounds, args.constants, args.positions):
        print(show(found, primitive.size), flush=True)
        count += 1
    print(f"{count} distinguisher(s) over {args.rounds} rounds of {primitive.name} "
          f"with {args.constants} constant bit(s)")
    return 0


def command_rounds(args: argparse.Namespace) -> int:
    primitive = ciphers.get(args.primitive)

    def progress(rounds: int, found: Distinguisher | None) -> None:
        print(f"{rounds:3d} rounds: " + (show(found, primitive.size) if found else "no distinguisher"), flush=True)

    best = longest_distinguisher(primitive, args.max, args.constants, progress)
    if best is None:
        print(f"{primitive.name}: no distinguisher even for one round")
    elif best.rounds == args.max:
        print(f"{primitive.name}: distinguishers up to at least {best.rounds} rounds (raise --max to go further)")
    else:
        print(f"{primitive.name}: longest distinguisher with {args.constants} constant bit(s): {best.rounds} rounds")
    return 0


def command_grow(args: argparse.Namespace) -> int:
    primitive = ciphers.get(args.primitive)
    search = IntegralSearch(primitive, args.rounds)
    start = [args.start] if args.start else None

    def progress(constants: int, level: list[Distinguisher]) -> None:
        print(f"{constants} constant bit(s): {len(level)} kept, best {show(level[0], primitive.size)}", flush=True)

    final = grow_constants(search, args.rounds, start, args.beam, args.levels, progress)
    if not final:
        print("no distinguisher to start from")
        return 1
    print(f"most constant bits with a balanced output after {args.rounds} rounds:")
    for found in final:
        print("  " + show(found, primitive.size))
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="python -m solvatore",
        description="Integral distinguishers with the bit-based division property and a SAT solver.")
    sub = parser.add_subparsers(dest="command", required=True)

    sub.add_parser("list", help="list the primitives in the catalogue").set_defaults(run=command_list)

    p = sub.add_parser("balanced", help="balanced output bits for one input set")
    p.add_argument("primitive")
    p.add_argument("-r", "--rounds", type=int, required=True)
    group = p.add_mutually_exclusive_group()
    group.add_argument("-c", "--constant", type=bit_list, help="constant input bits, e.g. 0-3,7 (the rest are active)")
    group.add_argument("-a", "--active", type=bit_list, help="active input bits (the rest are constant)")
    p.set_defaults(run=command_balanced)

    p = sub.add_parser("scan", help="try every choice of constant input bits")
    p.add_argument("primitive")
    p.add_argument("-r", "--rounds", type=int, required=True)
    p.add_argument("-k", "--constants", type=int, default=1, help="number of constant bits (default 1)")
    p.add_argument("-p", "--positions", type=bit_list, help="choose the constant bits among these")
    p.set_defaults(run=command_scan)

    p = sub.add_parser("rounds", help="longest distinguisher with k constant bits")
    p.add_argument("primitive")
    p.add_argument("-m", "--max", type=int, default=20, help="largest number of rounds tried (default 20)")
    p.add_argument("-k", "--constants", type=int, default=1, help="number of constant bits (default 1)")
    p.set_defaults(run=command_rounds)

    p = sub.add_parser("grow", help="add constant bits while some output bit stays balanced")
    p.add_argument("primitive")
    p.add_argument("-r", "--rounds", type=int, required=True)
    p.add_argument("-s", "--start", type=bit_list, help="start from these constant bits (default: every one-bit distinguisher)")
    p.add_argument("-b", "--beam", type=int, default=8, help="sets kept per level (default 8)")
    p.add_argument("-l", "--levels", type=int, help="add at most this many constant bits")
    p.set_defaults(run=command_grow)
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    try:
        start = time.monotonic()
        status = args.run(args)
        print(f"({time.monotonic() - start:.1f} s)", file=sys.stderr)
        return status
    except (KeyError, ValueError) as error:
        message = error.args[0] if error.args else str(error)
        print(f"error: {message}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
