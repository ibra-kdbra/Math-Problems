"""Command line: ``python -m solvatore COMMAND ...`` (``python -m solvatore -h`` for help)."""

from __future__ import annotations

import argparse
import json
import os
import sys
import tempfile
import time
from collections import Counter
from pathlib import Path
from typing import Any

from . import ciphers, parallel
from .analysis import grow_constants, longest_distinguisher
from .bits import compact, parse_bits
from .progress import Progress
from .search import MAX_ROUNDS, Distinguisher, IntegralSearch

EPILOG = """\
examples:
  python -m solvatore list --family Feistel
  python -m solvatore info present
  python -m solvatore balanced present -r 9 -c 1           # balanced bits, bit 1 constant
  python -m solvatore balanced simon32 -r 12 -a 0-30       # ... given by the active bits
  python -m solvatore scan present -r 9 -j 0               # every constant bit, all cores
  python -m solvatore scan skinny64 -r 10 -k 4 -p 24-27    # four constant bits among 24..27
  python -m solvatore rounds hight -m 22                   # longest distinguisher
  python -m solvatore grow hight -r 16 -s 0 -b 2 -l 3      # fix more bits while some stay balanced
  python -m solvatore scan present -r 9 --json -o out.json # JSON lines on stdout, report in a file

Bit lists are written 0-3,7,10-12. Positions are numbered as in the description of the primitive
(``info NAME`` shows it); S-box and word bits are least significant first.
"""


# ---------------------------------------------------------------------------------------------
# Argument types
# ---------------------------------------------------------------------------------------------

def bit_list(text: str) -> list[int]:
    try:
        return parse_bits(text)
    except ValueError as error:
        raise argparse.ArgumentTypeError(f"not a bit list: {text!r} ({error})") from None


def rounds_number(text: str) -> int:
    try:
        value = int(text)
    except ValueError:
        raise argparse.ArgumentTypeError(f"not a number of rounds: {text!r}") from None
    if not 0 <= value <= MAX_ROUNDS:
        raise argparse.ArgumentTypeError(f"rounds must be between 0 and {MAX_ROUNDS}")
    return value


def count_number(text: str) -> int:
    try:
        value = int(text)
    except ValueError:
        raise argparse.ArgumentTypeError(f"not a number: {text!r}") from None
    if value < 0:
        raise argparse.ArgumentTypeError("must not be negative")
    return value


def jobs_number(text: str) -> int:
    value = count_number(text)
    if value > 256:
        raise argparse.ArgumentTypeError("at most 256 processes")
    return value or parallel.available_jobs()


# ---------------------------------------------------------------------------------------------
# Output
# ---------------------------------------------------------------------------------------------

class Reporter:
    """Prints records as text lines or as JSON lines, and optionally keeps them for a report file."""

    def __init__(self, command: str, as_json: bool, output: Path | None) -> None:
        self.command, self.as_json, self.output = command, as_json, output
        self.records: list[dict[str, Any]] = []

    def record(self, kind: str, text: str, **data: Any) -> None:
        entry = {"type": kind, **data}
        self.records.append(entry)
        print(json.dumps(entry, separators=(",", ":")) if self.as_json else text, flush=True)

    def save(self, **header: Any) -> None:
        if self.output is None:
            return
        write_json_atomically(self.output, {"command": self.command, **header, "records": self.records})


def write_json_atomically(path: Path, document: dict[str, Any]) -> None:
    """Write ``document`` next to ``path`` and rename it into place, so a crash never leaves a
    half-written report. Refuses directories."""
    path = Path(path)
    if path.is_dir():
        raise ValueError(f"{path} is a directory")
    parent = path.parent if str(path.parent) else Path(".")
    if not parent.is_dir():
        raise ValueError(f"the directory {parent} does not exist")
    handle, temporary = tempfile.mkstemp(prefix=path.name + ".", suffix=".tmp", dir=parent)
    try:
        with os.fdopen(handle, "w", encoding="utf-8") as stream:
            json.dump(document, stream, indent=1)
            stream.write("\n")
        # mkstemp creates the file private; a report gets the permissions of any other new file.
        mask = os.umask(0o077)
        os.umask(mask)
        os.chmod(temporary, 0o666 & ~mask)
        os.replace(temporary, path)
    except BaseException:
        if os.path.exists(temporary):
            os.unlink(temporary)
        raise


def describe(found: Distinguisher, size: int) -> str:
    active = size - len(found.constant)
    return (f"constant {compact(found.constant)} ({active} active bits): "
            f"{len(found.balanced)} balanced bits {compact(found.balanced)}")


def distinguisher_record(reporter: Reporter, found: Distinguisher, size: int, **extra: Any) -> None:
    reporter.record("distinguisher", describe(found, size), rounds=found.rounds, constant=list(found.constant),
                    balanced=list(found.balanced), active_bits=size - len(found.constant), **extra)


# ---------------------------------------------------------------------------------------------
# Commands
# ---------------------------------------------------------------------------------------------

def command_list(args: argparse.Namespace) -> int:
    rows = []
    for name, entry in ciphers.CATALOGUE.items():
        if args.family and args.family.lower() not in entry.family.lower():
            continue
        if args.kind and args.kind.lower() not in entry.kind.lower():
            continue
        rows.append((name, entry))
    if args.json:
        print(json.dumps([{"name": name, "summary": entry.summary, "family": entry.family, "kind": entry.kind,
                           "reference": entry.reference, "checked": entry.checked,
                           "state_bits": ciphers.get(name).size} for name, entry in rows], indent=1))
        return 0
    if not rows:
        print("no primitive matches", file=sys.stderr)
        return 1
    width = max(len(name) for name, _ in rows)
    for name, entry in rows:
        print(f"{name:{width}s}  {ciphers.get(name).size:5d} bits  {entry.family:30s}  {entry.summary}")
    aliases = {alias: target for alias, target in ciphers.ALIASES.items() if target in dict(rows)}
    if aliases and not args.family and not args.kind:
        print("\naliases: " + ", ".join(f"{a} = {t}" for a, t in sorted(aliases.items())))
    return 0


def command_info(args: argparse.Namespace) -> int:
    name = ciphers.resolve(args.primitive)
    entry, primitive = ciphers.CATALOGUE[name], ciphers.get(name)
    model = IntegralSearch(primitive, 1).statistics()
    operations = Counter(type(op).__name__ for op in primitive.operations)
    info = {"name": name, "title": primitive.name, "summary": entry.summary, "family": entry.family,
            "kind": entry.kind, "reference": entry.reference, "checked": entry.checked,
            "state_bits": primitive.size, "scratch_bits": primitive.scratch_size,
            "key_bits_per_round": primitive.key_bits_per_round(), "operations": dict(sorted(operations.items())),
            "symmetries": len(primitive.symmetries),
            "one_round_model": {"variables": model["variables"], "clauses": model["clauses"]},
            "aliases": sorted(a for a, t in ciphers.ALIASES.items() if t == name)}
    if args.json:
        print(json.dumps(info, indent=1))
        return 0
    print(f"{name}: {entry.summary}")
    print(f"  family      {entry.family} ({entry.kind})")
    print(f"  reference   {entry.reference}")
    print(f"  checked     {entry.checked}")
    print(f"  state       {primitive.size} bits, {primitive.scratch_size} scratch bits, "
          f"{info['key_bits_per_round']} key bits per round")
    print("  operations  " + ", ".join(f"{count} {kind}" for kind, count in info["operations"].items()))
    print(f"  symmetries  {info['symmetries']} generator(s); scans try one set per orbit (--no-symmetry: all)")
    print(f"  SAT model   {model['variables']} variables, {model['clauses']} clauses for one round")
    if info["aliases"]:
        print("  aliases     " + ", ".join(info["aliases"]))
    return 0


def command_balanced(args: argparse.Namespace) -> int:
    primitive = ciphers.get(args.primitive)
    search = IntegralSearch(primitive, args.rounds)
    if args.active is not None:
        active = args.active
    else:
        active = search.active_bits(args.constant or [])
    balanced = search.balanced_bits(active, args.rounds)
    reporter = Reporter("balanced", args.json, args.output)
    reporter.record("balanced", f"{primitive.name}, {args.rounds} rounds, {len(active)} active bits: "
                    f"{len(balanced)} balanced bits {compact(balanced)}",
                    primitive=primitive.name, rounds=args.rounds, active_bits=len(active),
                    constant=search.active_bits(active), balanced=balanced)
    reporter.save(primitive=primitive.name, rounds=args.rounds)
    return 0


def command_reach(args: argparse.Namespace) -> int:
    primitive = ciphers.get(args.primitive)
    search = IntegralSearch(primitive, args.rounds)
    reachable = search.trail_exists(args.start, args.end, args.rounds)
    reporter = Reporter("reach", args.json, args.output)
    reporter.record("reach", f"{primitive.name}, {args.rounds} rounds: "
                    f"{'a division trail exists' if reachable else 'no division trail'} from "
                    f"{compact(args.start)} to {compact(args.end)}",
                    primitive=primitive.name, rounds=args.rounds, start=args.start, end=args.end,
                    reachable=reachable)
    reporter.save(primitive=primitive.name, rounds=args.rounds)
    return 0


def command_scan(args: argparse.Namespace) -> int:
    primitive = ciphers.get(args.primitive)
    reporter = Reporter("scan", args.json, args.output)
    progress = Progress("scan", args.progress)
    count = 0
    started = time.monotonic()
    for found in parallel.scan(primitive, args.rounds, args.constants, args.positions, args.jobs,
                               not args.no_symmetry, progress.update):
        progress.clear()
        distinguisher_record(reporter, found, primitive.size)
        count += 1
    progress.clear()
    reporter.record("summary", f"{count} distinguisher(s) over {args.rounds} rounds of {primitive.name} "
                    f"with {args.constants} constant bit(s)", primitive=primitive.name, rounds=args.rounds,
                    constant_bits=args.constants, distinguishers=count, seconds=round(time.monotonic() - started, 3))
    reporter.save(primitive=primitive.name, rounds=args.rounds)
    return 0


def command_rounds(args: argparse.Namespace) -> int:
    primitive = ciphers.get(args.primitive)
    reporter = Reporter("rounds", args.json, args.output)
    if args.max < 1:
        raise ValueError("--max must be at least 1")

    def progress(rounds: int, found: Distinguisher | None) -> None:
        if found is None:
            reporter.record("round", f"{rounds:3d} rounds: no distinguisher", rounds=rounds, distinguisher=None)
        else:
            reporter.record("round", f"{rounds:3d} rounds: " + describe(found, primitive.size), rounds=rounds,
                            distinguisher={"constant": list(found.constant), "balanced": list(found.balanced)})

    best = longest_distinguisher(primitive, args.max, args.constants, progress, not args.no_symmetry, args.jobs)
    if best is None:
        text, longest = f"{primitive.name}: no distinguisher even for one round", 0
    elif best.rounds == args.max:
        text, longest = (f"{primitive.name}: distinguishers up to at least {best.rounds} rounds "
                         f"(raise --max to go further)"), best.rounds
    else:
        text, longest = (f"{primitive.name}: longest distinguisher with {args.constants} constant bit(s): "
                         f"{best.rounds} rounds"), best.rounds
    reporter.record("summary", text, primitive=primitive.name, constant_bits=args.constants, longest=longest,
                    limit_reached=best is not None and best.rounds == args.max)
    reporter.save(primitive=primitive.name)
    return 0


def command_grow(args: argparse.Namespace) -> int:
    primitive = ciphers.get(args.primitive)
    search = IntegralSearch(primitive, args.rounds)
    reporter = Reporter("grow", args.json, args.output)
    start = [args.start] if args.start else None

    def progress(constants: int, level: list[Distinguisher]) -> None:
        reporter.record("level", f"{constants} constant bit(s): {len(level)} kept, best "
                        f"{describe(level[0], primitive.size)}", constant_bits=constants, kept=len(level))

    final = grow_constants(search, args.rounds, start, args.beam, args.levels, progress)
    if not final:
        reporter.record("summary", "no distinguisher to start from", distinguishers=[])
        reporter.save(primitive=primitive.name, rounds=args.rounds)
        return 1
    heading = f"most constant bits with a balanced output after {args.rounds} rounds:"
    print(heading, file=sys.stderr if args.json else sys.stdout)
    for found in final:
        distinguisher_record(reporter, found, primitive.size)
    reporter.save(primitive=primitive.name, rounds=args.rounds)
    return 0


# ---------------------------------------------------------------------------------------------
# Parser
# ---------------------------------------------------------------------------------------------

def common_options(parser: argparse.ArgumentParser, output: bool = True) -> None:
    parser.add_argument("--json", action="store_true", help="print JSON lines instead of text")
    if output:
        parser.add_argument("-o", "--output", type=Path, metavar="FILE",
                            help="also write all records to FILE as one JSON document (replaced atomically)")


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="python -m solvatore", formatter_class=argparse.RawDescriptionHelpFormatter, epilog=EPILOG,
        description="Integral distinguishers of block ciphers, permutations and stream ciphers with the "
                    "bit-based division property and a SAT solver.")
    sub = parser.add_subparsers(dest="command", required=True, metavar="COMMAND")

    p = sub.add_parser("list", help="list the primitives with their metadata",
                       description="List the catalogue: name, state size, family and summary.")
    p.add_argument("--family", help="only families containing this text (e.g. Feistel, ARX, sponge)")
    p.add_argument("--kind", help="only block ciphers, permutations or stream ciphers")
    p.add_argument("--json", action="store_true", help="print a JSON array")
    p.set_defaults(run=command_list)

    p = sub.add_parser("info", help="describe one primitive and its SAT model",
                       description="Metadata, operations and model size of one primitive.")
    p.add_argument("primitive")
    p.add_argument("--json", action="store_true", help="print JSON")
    p.set_defaults(run=command_info)

    p = sub.add_parser("balanced", help="balanced output bits for one input set",
                       description="Which output bits after R rounds XOR to zero over the input set whose "
                                   "active bits take all values and whose other bits are constant.")
    p.add_argument("primitive")
    p.add_argument("-r", "--rounds", type=rounds_number, required=True)
    group = p.add_mutually_exclusive_group()
    group.add_argument("-c", "--constant", type=bit_list, help="constant input bits, e.g. 0-3,7 (the rest are active)")
    group.add_argument("-a", "--active", type=bit_list, help="active input bits (the rest are constant)")
    common_options(p)
    p.set_defaults(run=command_balanced)

    p = sub.add_parser("reach", help="is there a division trail between two vectors?",
                       description="Division trail from the vector with ones at --start (the active bits) to "
                                   "the vector with ones at --end after R rounds.")
    p.add_argument("primitive")
    p.add_argument("-r", "--rounds", type=rounds_number, required=True)
    p.add_argument("--start", type=bit_list, required=True, help="positions of the ones of the input vector")
    p.add_argument("--end", type=bit_list, required=True, help="positions of the ones of the output vector")
    common_options(p)
    p.set_defaults(run=command_reach)

    p = sub.add_parser("scan", help="try every choice of constant input bits",
                       description="Every choice of K constant bits (among the positions) that leaves a balanced "
                                   "output bit after R rounds. Symmetries of the primitive reduce the work to one "
                                   "query per orbit; -j runs queries on several processes.")
    p.add_argument("primitive")
    p.add_argument("-r", "--rounds", type=rounds_number, required=True)
    p.add_argument("-k", "--constants", type=count_number, default=1, help="number of constant bits (default 1)")
    p.add_argument("-p", "--positions", type=bit_list, help="choose the constant bits among these")
    p.add_argument("-j", "--jobs", type=jobs_number, default=1, metavar="N",
                   help="processes to use (default 1, 0 = all cores)")
    p.add_argument("--no-symmetry", action="store_true", help="do not use the primitive's symmetries")
    p.add_argument("--progress", action=argparse.BooleanOptionalAction, default=sys.stderr.isatty(),
                   help="show progress and the estimated time of arrival (default: on a terminal)")
    common_options(p)
    p.set_defaults(run=command_scan)

    p = sub.add_parser("rounds", help="longest distinguisher with k constant bits",
                       description="Increase the rounds until no input with K constant bits has a balanced bit.")
    p.add_argument("primitive")
    p.add_argument("-m", "--max", type=rounds_number, default=20, help="largest number of rounds tried (default 20)")
    p.add_argument("-k", "--constants", type=count_number, default=1, help="number of constant bits (default 1)")
    p.add_argument("-j", "--jobs", type=jobs_number, default=1, metavar="N",
                   help="processes to use (default 1, 0 = all cores)")
    p.add_argument("--no-symmetry", action="store_true", help="do not use the primitive's symmetries")
    common_options(p)
    p.set_defaults(run=command_rounds)

    p = sub.add_parser("grow", help="add constant bits while some output bit stays balanced",
                       description="Beam search for distinguishers that need fewer chosen inputs: fix one more "
                                   "input bit as long as some output bit stays balanced.")
    p.add_argument("primitive")
    p.add_argument("-r", "--rounds", type=rounds_number, required=True)
    p.add_argument("-s", "--start", type=bit_list, help="start from these constant bits (default: every one-bit set)")
    p.add_argument("-b", "--beam", type=count_number, default=8, help="sets kept per level (default 8)")
    p.add_argument("-l", "--levels", type=count_number, help="add at most this many constant bits")
    common_options(p)
    p.set_defaults(run=command_grow)
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    try:
        start = time.monotonic()
        status = args.run(args)
        print(f"({time.monotonic() - start:.1f} s)", file=sys.stderr)
        return status
    except BrokenPipeError:                  # e.g. "... | head": the reader went away
        os.dup2(os.open(os.devnull, os.O_WRONLY), sys.stdout.fileno())
        return 0
    except (KeyError, ValueError, OSError) as error:
        message = error.args[0] if isinstance(error, KeyError) and error.args else str(error)
        print(f"error: {message}", file=sys.stderr)
        return 2
    except KeyboardInterrupt:
        print("interrupted", file=sys.stderr)
        return 130


__all__ = ["main", "build_parser", "parse_bits"]
