"""Command line of the bat search, shared by ``Main.py`` and ``demo.py``.

    python3 Main.py --problem zdt1 --seed 1
    python3 Main.py --problem dtlz2 --objectives 5 --iterations 300 --plot out/dtlz2_5.png
    python3 Main.py --problem wfg4 --objectives 3 --images out/
    python3 Main.py --problem Power2_X2_reverse --images images/
"""

from __future__ import annotations

import argparse
import sys
import time
from collections.abc import Sequence
from pathlib import Path

import numpy as np

from bfe import CONVERGENCE_KINDS
from mobat import MultiObjectiveBatSearch
from Objective import get_problem, problem_names
from pareto import SELECTIONS, generational_distance, hypervolume, inverted_generational_distance, nondominated_mask

__all__ = ["build_parser", "main"]

MAX_ITERATIONS = 1_000_000


def _positive_int(text: str) -> int:
    value = int(text)
    if value < 1:
        raise argparse.ArgumentTypeError(f"{text!r} must be at least 1")
    return value


def _non_negative_int(text: str) -> int:
    value = int(text)
    if value < 0:
        raise argparse.ArgumentTypeError(f"{text!r} must be >= 0")
    return value


def _unit(text: str) -> float:
    value = float(text)
    if not 0.0 <= value <= 1.0:
        raise argparse.ArgumentTypeError(f"{text!r} must lie in [0, 1]")
    return value


def _non_negative_float(text: str) -> float:
    value = float(text)
    if not value >= 0.0 or value == float("inf"):
        raise argparse.ArgumentTypeError(f"{text!r} must be a finite number >= 0")
    return value


def build_parser(prog: str = "Main.py") -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog=prog,
        description="Many-objective cooperative bat search: approximate the Pareto front of a benchmark problem.",
        epilog=("examples:\n"
                "  %(prog)s --problem zdt1 --seed 1\n"
                "  %(prog)s --problem dtlz2 --objectives 5 --iterations 300 --plot out/dtlz2_5.png\n"
                "  %(prog)s --problem wfg4 --objectives 3 --swarms 4\n"
                "  %(prog)s --problem Power2_X2_reverse --images images/   (best/average plots)\n"
                "exit status 0 on success, 2 for invalid arguments"),
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    problem = parser.add_argument_group("problem")
    problem.add_argument("--problem", default="zdt1", metavar="NAME",
                         help="benchmark problem, case-insensitive (--list shows them); default=zdt1")
    problem.add_argument("--list", action="store_true", help="list the problems and exit")
    problem.add_argument("--objectives", type=_positive_int, help="number of objectives (DTLZ and WFG; default 3)")
    problem.add_argument("--n-var", type=_positive_int, help="number of variables (ZDT and Power2; default: the problem's)")
    problem.add_argument("--position-vars", "-k", type=_positive_int, dest="k",
                         help="DTLZ: distance variables k (default 5 for DTLZ1, else 10); WFG: position variables "
                              "(default 2 (objectives - 1))")
    problem.add_argument("--distance-vars", "-l", type=_positive_int, dest="l", help="WFG: distance variables (default 20)")
    swarm = parser.add_argument_group("algorithm")
    swarm.add_argument("--bats", type=_positive_int, default=50, help="total number of bats; default=50")
    swarm.add_argument("--swarms", type=_positive_int, default=4,
                       help="cooperating swarms the bats are divided into; default=4")
    swarm.add_argument("--archive", type=_positive_int, default=100, help="archive capacity; default=100")
    swarm.add_argument("--selection", choices=("auto", *SELECTIONS), default="auto",
                       help="archive truncation and leader scoring: crowding distance or balanceable fitness "
                            "estimation (bfe); auto = crowding up to 3 objectives, bfe beyond; default=auto")
    swarm.add_argument("--balance", type=_unit, nargs="+", metavar="B",
                       help="BFE weight of diversity against convergence, one value or first and last iteration; "
                            "default=0.02 0.2")
    swarm.add_argument("--convergence", choices=CONVERGENCE_KINDS, default="sum",
                       help="BFE convergence measure: sum or norm of the normalised objectives; default=sum")
    swarm.add_argument("--niche", type=_non_negative_float, default=4.0,
                       help="BFE niche size in median nearest-neighbour angles, 0 = global convergence; default=4")
    swarm.add_argument("--migration-interval", type=_non_negative_int, default=10, metavar="N",
                       help="iterations between elite exchanges of the swarms, 0 = never; default=10")
    swarm.add_argument("--offspring", type=_non_negative_int, default=50,
                       help="children of the evolutionary step per iteration, 0 disables it; default=50")
    swarm.add_argument("--iterations", type=_positive_int, default=200, help="iterations; default=200")
    swarm.add_argument("--seed", type=int, default=1, help="random seed; default=1")
    out = parser.add_argument_group("output")
    out.add_argument("--report-every", type=_non_negative_int, default=50, metavar="N",
                     help="print the IGD every N iterations, 0 = never; default=50")
    out.add_argument("--plot", metavar="PATH", help="write a PNG/SVG/PDF of the final front and the IGD curve to PATH")
    out.add_argument("--images", metavar="DIR",
                     help="write <problem>_Best.png, <problem>_AVG.png (best and average value of every objective "
                          "over time) and <problem>_front.png into DIR")
    return parser


def main(argv: Sequence[str] | None = None, prog: str = "Main.py") -> int:
    parser = build_parser(prog)
    args = parser.parse_args(argv)
    if args.list:
        print("\n".join(problem_names()))
        return 0
    if args.iterations > MAX_ITERATIONS:
        parser.error(f"--iterations is limited to {MAX_ITERATIONS}")
    key = args.problem.strip().lower()
    try:
        suite = key.startswith(("dtlz", "wfg"))
        problem = get_problem(key, n_obj=args.objectives, n_var=args.n_var, k=args.k if suite else None,
                              l=args.l if key.startswith("wfg") else None)
        balance = tuple(args.balance) if args.balance else (0.02, 0.2)
        if len(balance) > 2:
            raise ValueError("--balance takes one or two values")
        optimiser = MultiObjectiveBatSearch(
            problem.evaluate, problem.lower, problem.upper, n_bats=args.bats, n_swarms=args.swarms,
            archive_size=args.archive, selection=args.selection,
            balance=balance[0] if len(balance) == 1 else balance, convergence=args.convergence, niche=args.niche,
            migration_interval=args.migration_interval, offspring=args.offspring, seed=args.seed)
    except ValueError as err:
        parser.error(str(err))

    reference = problem.reference_front(1000) if problem.reference_front else None
    hv_point = problem.hv_reference()
    igd_history: list[float] = []

    def record(t: int, opt: MultiObjectiveBatSearch) -> None:
        if reference is not None:
            igd_history.append(inverted_generational_distance(opt.archive.f, reference))
        if args.report_every and t % args.report_every == 0:
            quality = f"  IGD {igd_history[-1]:.5f}" if reference is not None else ""
            print(f"iteration {t:5d}  archive {len(opt.archive):4d}{quality}")

    start = time.perf_counter()
    result = optimiser.run(args.iterations, callback=record)
    elapsed = time.perf_counter() - start

    print(f"problem      {problem.name} ({problem.n_var} variables, {problem.n_obj} objectives)")
    print(f"algorithm    {args.bats} bats in {args.swarms} swarm(s), {result.selection} archive selection")
    print(f"evaluations  {result.n_evaluations}")
    print(f"archive      {len(result.f)} points, mutually non-dominated: {bool(nondominated_mask(result.f).all())}")
    if reference is not None:
        print(f"GD           {generational_distance(result.f, reference):.5f}")
        print(f"IGD          {inverted_generational_distance(result.f, reference):.5f}")
        if hv_point is not None:
            ratio = hypervolume(result.f, hv_point) / hypervolume(reference, hv_point)
            print(f"HV           {ratio:.4f} (relative to the true front)")
    else:
        best = ", ".join(f"{name} {value:.5g}" for name, value in zip(problem.labels(), result.f.min(axis=0), strict=True))
        print(f"best         {best} (no known front: no GD/IGD)")
    print(f"loudness     {result.mean_loudness[0]:.3f} -> {result.mean_loudness[-1]:.3f} (mean)")
    print(f"pulse rate   {result.mean_pulse_rate[0]:.3f} -> {result.mean_pulse_rate[-1]:.3f} (mean)")
    print(f"time         {elapsed:.2f} s")
    if args.plot or args.images:
        try:
            from plotting import plot_summary, save_figure, save_problem_images
        except ImportError as err:  # matplotlib is optional
            print(f"error: plotting needs matplotlib ({err})", file=sys.stderr)
            return 1
        history = np.array(igd_history) if igd_history else None
        if args.plot:
            save_figure(plot_summary(problem, result, reference, history), Path(args.plot))
            print(f"plot         {args.plot}")
        if args.images:
            for path in save_problem_images(problem, result, args.images, reference, history):
                print(f"image        {path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
