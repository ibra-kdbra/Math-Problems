"""Statistical comparison of bat-search variants over several runs.

Every variant is run with ``--runs`` seeds on the same problem; for each run the final archive is scored by

* IGD (smaller is better) and GD (smaller is better) against a sample of the true front,
* HV, the hypervolume relative to that of the front sample (larger is better; the reference point is
  1.1 times the nadir point of the front), exact for up to three objectives and estimated by Monte
  Carlo beyond.

Each variant is compared with the first one (the baseline) per metric with the Wilcoxon rank-sum test
(Mann-Whitney U) at the 5 % level: ``+`` the variant is significantly better, ``-`` significantly
worse, ``=`` no significant difference.

    python3 stats.py --problem dtlz2 --objectives 5 --runs 10 --variants crowding bfe bfe-swarms

Variants are presets (``crowding``, ``bfe``, ``bfe-swarms``, ``default``) or ``label:key=value,...``
with any option of :class:`mobat.MultiObjectiveBatSearch` (``bfe4:selection=bfe,n_swarms=4``).
"""

from __future__ import annotations

import argparse
import csv
import math
import sys
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np

from mobat import MultiObjectiveBatSearch
from Objective import get_problem, problem_names
from pareto import generational_distance, hypervolume, inverted_generational_distance
from problems import Problem

__all__ = ["PRESETS", "compare", "main", "parse_variant", "rank_sum_test", "run_variant", "signed_rank_test"]

PRESETS: dict[str, dict[str, Any]] = {
    "default": {},
    "crowding": {"selection": "crowding", "n_swarms": 1},
    "bfe": {"selection": "bfe", "n_swarms": 1},
    "bfe-swarms": {"selection": "bfe", "n_swarms": 4},
    "no-evolution": {"selection": "bfe", "n_swarms": 4, "offspring": 0},
    "no-cooperation": {"selection": "bfe", "n_swarms": 4, "cooperation": 0.0, "migration_interval": 0},
}

_TYPES: dict[str, type] = {
    "n_bats": int, "n_swarms": int, "archive_size": int, "selection": str, "convergence": str, "niche": float,
    "migration_interval": int, "migration_size": int, "f_min": float, "f_max": float, "inertia": float,
    "cooperation": float, "loudness": float, "pulse_rate": float, "alpha": float, "gamma": float,
    "walk_scale": float, "offspring": int, "eta_c": float, "eta_m": float, "balance": float,
}
MAX_RUNS = 10_000


# -- tests ---------------------------------------------------------------------------------------------

def _rank(values: np.ndarray) -> np.ndarray:
    """Average ranks (1-based) with ties sharing the mean rank."""
    order = np.argsort(values, kind="stable")
    ranks = np.empty(len(values))
    sorted_values = values[order]
    start = 0
    while start < len(values):
        stop = start
        while stop + 1 < len(values) and sorted_values[stop + 1] == sorted_values[start]:
            stop += 1
        ranks[order[start:stop + 1]] = 0.5 * (start + stop) + 1.0
        start = stop + 1
    return ranks


def _normal_two_sided(z: float) -> float:
    return math.erfc(abs(z) / math.sqrt(2.0))


def rank_sum_test(a, b) -> tuple[float, float, float]:
    """Wilcoxon rank-sum (Mann-Whitney) test of two independent samples.

    Returns ``(U, z, p)``: the U statistic of ``a``, the normal score with tie correction and
    continuity correction, and the two-sided asymptotic p-value (1.0 if every value is equal).
    """
    a = np.asarray(a, dtype=float)
    b = np.asarray(b, dtype=float)
    n1, n2 = len(a), len(b)
    if n1 == 0 or n2 == 0:
        raise ValueError("both samples need at least one value")
    ranks = _rank(np.concatenate([a, b]))
    u1 = float(ranks[:n1].sum() - n1 * (n1 + 1) / 2.0)
    n = n1 + n2
    _, counts = np.unique(np.concatenate([a, b]), return_counts=True)
    tie_term = float(np.sum(counts**3 - counts)) / (n * (n - 1)) if n > 1 else 0.0
    sigma = math.sqrt(n1 * n2 / 12.0 * ((n + 1) - tie_term))
    if sigma == 0.0:
        return u1, 0.0, 1.0
    mean = n1 * n2 / 2.0
    z = (abs(u1 - mean) - 0.5) / sigma
    z = math.copysign(max(z, 0.0), u1 - mean)
    return u1, z, _normal_two_sided(z)


def signed_rank_test(a, b) -> tuple[float, float, float]:
    """Wilcoxon signed-rank test of two paired samples (zero differences are dropped).

    Returns ``(W, z, p)``: the smaller rank sum, the normal score (with continuity correction) and
    the two-sided asymptotic p-value.
    """
    d = np.asarray(a, dtype=float) - np.asarray(b, dtype=float)
    if d.shape != np.asarray(b).shape:
        raise ValueError("paired samples need equal lengths")
    d = d[d != 0]
    n = len(d)
    if n == 0:
        return 0.0, 0.0, 1.0
    ranks = _rank(np.abs(d))
    w_plus = float(ranks[d > 0].sum())
    w_minus = float(ranks[d < 0].sum())
    _, counts = np.unique(np.abs(d), return_counts=True)
    var = n * (n + 1) * (2 * n + 1) / 24.0 - float(np.sum(counts**3 - counts)) / 48.0
    if var <= 0:
        return min(w_plus, w_minus), 0.0, 1.0
    mean = n * (n + 1) / 4.0
    z = (min(w_plus, w_minus) - mean + 0.5) / math.sqrt(var)
    z = min(z, 0.0)
    return min(w_plus, w_minus), z, _normal_two_sided(z)


# -- running variants --------------------------------------------------------------------------------------

def parse_variant(text: str) -> tuple[str, dict[str, Any]]:
    """``preset`` or ``label:key=value,key=value`` -> (label, keyword arguments of the optimiser)."""
    if ":" not in text:
        if text not in PRESETS:
            raise ValueError(f"unknown preset {text!r}; use one of {', '.join(PRESETS)} or label:key=value,...")
        return text, dict(PRESETS[text])
    label, _, body = text.partition(":")
    if not label:
        raise ValueError("a variant needs a label before the colon")
    options: dict[str, Any] = {}
    for item in filter(None, body.split(",")):
        key, eq, raw = item.partition("=")
        if not eq or key not in _TYPES:
            raise ValueError(f"bad option {item!r}; known options: {', '.join(sorted(_TYPES))}")
        try:
            options[key] = _TYPES[key](raw)
        except ValueError:
            raise ValueError(f"option {key} needs a {_TYPES[key].__name__}, got {raw!r}") from None
    return label, options


@dataclass
class Scores:
    igd: np.ndarray
    gd: np.ndarray
    hv: np.ndarray


def run_variant(problem: Problem, options: dict[str, Any], runs: int, iterations: int, seed: int = 0,
                reference: np.ndarray | None = None, hv_front: float | None = None) -> Scores:
    """Run one variant ``runs`` times (seeds ``seed``, ``seed + 1``, ...) and score every final archive."""
    reference = problem.reference_front(1000) if reference is None and problem.reference_front else reference
    ref_point = problem.hv_reference()
    if reference is None or ref_point is None:
        raise ValueError(f"{problem.name} has no known front: IGD, GD and HV cannot be computed")
    if hv_front is None:
        hv_front = hypervolume(reference, ref_point)
    igd, gd, hv = [], [], []
    for r in range(runs):
        opt = MultiObjectiveBatSearch(problem.evaluate, problem.lower, problem.upper, seed=seed + r, **options)
        result = opt.run(iterations)
        igd.append(inverted_generational_distance(result.f, reference))
        gd.append(generational_distance(result.f, reference))
        hv.append(hypervolume(result.f, ref_point) / hv_front if hv_front > 0 else 0.0)
    return Scores(np.array(igd), np.array(gd), np.array(hv))


def _verdict(variant: np.ndarray, baseline: np.ndarray, smaller_is_better: bool, alpha: float = 0.05) -> str:
    _, z, p = rank_sum_test(variant, baseline)
    if p >= alpha:
        return "="
    better = z < 0 if smaller_is_better else z > 0
    return "+" if better else "-"


def compare(problem: Problem, variants: Sequence[tuple[str, dict[str, Any]]], runs: int, iterations: int,
            seed: int = 0) -> dict[str, Scores]:
    """Run every variant on ``problem``; returns the scores by label."""
    reference = problem.reference_front(1000) if problem.reference_front else None
    ref_point = problem.hv_reference()
    hv_front = hypervolume(reference, ref_point) if reference is not None and ref_point is not None else None
    return {label: run_variant(problem, options, runs, iterations, seed, reference, hv_front)
            for label, options in variants}


def format_table(problem: Problem, scores: dict[str, Scores], runs: int, iterations: int) -> str:
    """A text table: mean +- std (median) of each metric per variant, and the verdict against the first."""
    labels = list(scores)
    baseline = scores[labels[0]]
    lines = [f"{problem.name}: {problem.n_obj} objectives, {runs} runs of {iterations} iterations"
             f" (baseline: {labels[0]}; +/-/= = significantly better/worse/equal, rank-sum, 5 %)", ""]
    header = f"{'variant':16s} {'IGD':>26s} {'GD':>26s} {'HV (relative)':>26s}"
    lines.append(header)
    for i, label in enumerate(labels):
        s = scores[label]
        cells = []
        for metric, smaller in (("igd", True), ("gd", True), ("hv", False)):
            values = getattr(s, metric)
            mark = "" if i == 0 else " " + _verdict(values, getattr(baseline, metric), smaller)
            spread = values.std(ddof=1) if len(values) > 1 else 0.0
            cells.append(f"{values.mean():.4f}+-{spread:.4f} ({np.median(values):.4f}){mark}")
        lines.append(f"{label:16s} " + " ".join(f"{c:>26s}" for c in cells))
    return "\n".join(lines)


def _positive_int(text: str) -> int:
    value = int(text)
    if value < 1:
        raise argparse.ArgumentTypeError(f"{text!r} must be at least 1")
    return value


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="stats.py", description="Compare bat-search variants over several seeds (IGD, GD, HV, rank-sum test).",
        epilog="example: stats.py --problem dtlz2 --objectives 5 --runs 10 --variants crowding bfe bfe-swarms",
    )
    parser.add_argument("--problem", default="dtlz2", help=f"problem name; default=dtlz2 ({', '.join(problem_names())})")
    parser.add_argument("--objectives", type=_positive_int, help="objectives (DTLZ, WFG)")
    parser.add_argument("--n-var", type=_positive_int, help="variables (ZDT, Power2)")
    parser.add_argument("--runs", type=_positive_int, default=10, help="runs (seeds) per variant; default=10")
    parser.add_argument("--iterations", type=_positive_int, default=200, help="iterations per run; default=200")
    parser.add_argument("--seed", type=int, default=0, help="first seed; default=0")
    parser.add_argument("--variants", nargs="+", default=["crowding", "bfe", "bfe-swarms"], metavar="V",
                        help=f"preset ({', '.join(PRESETS)}) or label:key=value,...; the first is the baseline")
    parser.add_argument("--csv", type=Path, metavar="PATH", help="write one row per run to PATH")
    parser.add_argument("--plot", type=Path, metavar="PATH", help="write a box plot of the IGD of every variant")
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    if args.runs > MAX_RUNS:
        parser.error(f"--runs is limited to {MAX_RUNS}")
    try:
        problem = get_problem(args.problem, n_obj=args.objectives, n_var=args.n_var)
        variants = [parse_variant(v) for v in args.variants]
        if len({label for label, _ in variants}) != len(variants):
            raise ValueError("variant labels must be different")
        scores = compare(problem, variants, args.runs, args.iterations, args.seed)
    except ValueError as err:
        parser.error(str(err))
    print(format_table(problem, scores, args.runs, args.iterations))
    if args.csv:
        args.csv.parent.mkdir(parents=True, exist_ok=True)
        with args.csv.open("w", newline="") as handle:
            writer = csv.writer(handle)
            writer.writerow(["variant", "seed", "igd", "gd", "hv_relative"])
            for label, s in scores.items():
                for r in range(args.runs):
                    writer.writerow([label, args.seed + r, f"{s.igd[r]:.8g}", f"{s.gd[r]:.8g}", f"{s.hv[r]:.8g}"])
        print(f"table written to {args.csv}")
    if args.plot:
        from matplotlib.figure import Figure

        from plotting import save_figure
        fig = Figure(figsize=(1.8 * len(scores) + 2.5, 4.2), layout="constrained")
        ax = fig.add_subplot()
        ax.boxplot([s.igd for s in scores.values()], tick_labels=list(scores), medianprops={"color": "#f47230"})
        ax.set_ylabel("IGD")
        ax.set_title(f"{problem.name}: IGD over {args.runs} runs")
        ax.grid(True, axis="y", color="#e7e7e7")
        save_figure(fig, args.plot)
        print(f"plot written to {args.plot}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
