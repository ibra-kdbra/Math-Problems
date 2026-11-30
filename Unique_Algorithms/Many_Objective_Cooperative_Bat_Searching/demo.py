"""Run the multi-objective bat search on a benchmark and report GD/IGD.

    python3 demo.py --problem zdt1 --iterations 200 --seed 1
    python3 demo.py --problem dtlz2 --objectives 3 --plot /tmp/front.png

The optional ``--plot PATH`` writes a PNG (matplotlib, non-interactive
backend) of the final archive against the true front and of IGD per
iteration.  Nothing is written unless a path is given.
"""

from __future__ import annotations

import argparse
import time

import numpy as np

from mobat import MultiObjectiveBatSearch
from pareto import generational_distance, inverted_generational_distance, nondominated_mask
from problems import dtlz2, schaffer, zdt1, zdt2

TEXT, GRID = "#333333", "#e7e7e7"
SERIES = ("#257de0", "#f47230")  # archive, true front


def build_problem(args):
    if args.problem == "sch":
        return schaffer()
    if args.problem == "zdt1":
        return zdt1(args.n_var)
    if args.problem == "zdt2":
        return zdt2(args.n_var)
    return dtlz2(args.objectives)


def plot(path, problem, result, reference, igd_history):
    import matplotlib

    matplotlib.use("Agg")  # file output only; works without a display
    import matplotlib.pyplot as plt

    fig = plt.figure(figsize=(11, 4.5), layout="constrained")
    three_d = problem.n_obj == 3
    ax = fig.add_subplot(1, 2, 1, projection="3d" if three_d else None)
    if three_d:
        ax.scatter(*reference.T, s=6, color=SERIES[1], alpha=0.35, label="true front (sample)")
        ax.scatter(*result.f.T, s=18, color=SERIES[0], label="archive")
        ax.set_zlabel("f3", color=TEXT)
    elif problem.n_obj == 2:
        ax.plot(*reference.T, color=SERIES[1], linewidth=2, label="true front")
        ax.scatter(*result.f.T, s=30, color=SERIES[0], edgecolor="white", linewidth=1,
                   zorder=3, label="archive")
    else:
        ax.text(0.5, 0.5, f"{problem.n_obj} objectives: no front plot", ha="center",
                transform=ax.transAxes, color=TEXT)
    ax.set_xlabel("f1", color=TEXT)
    ax.set_ylabel("f2", color=TEXT)
    ax.set_title(f"{problem.name}: final archive ({len(result.f)} points)", color=TEXT)
    ax.legend(frameon=False)

    ax2 = fig.add_subplot(1, 2, 2)
    ax2.plot(np.arange(1, len(igd_history) + 1), igd_history, color=SERIES[0], linewidth=2)
    ax2.set_yscale("log")
    ax2.set_xlabel("iteration", color=TEXT)
    ax2.set_ylabel("IGD (log scale)", color=TEXT)
    ax2.set_title("Inverted generational distance of the archive", color=TEXT)
    ax2.grid(True, color=GRID, linewidth=0.8)
    for spine in ("top", "right"):
        ax2.spines[spine].set_visible(False)
    fig.savefig(path, dpi=120)
    plt.close(fig)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--problem", choices=["sch", "zdt1", "zdt2", "dtlz2"], default="zdt1")
    parser.add_argument("--n-var", type=int, default=30, help="variables for ZDT problems (default 30)")
    parser.add_argument("--objectives", type=int, default=3, help="objectives for DTLZ2 (default 3)")
    parser.add_argument("--bats", type=int, default=50, help="swarm size (default 50)")
    parser.add_argument("--archive", type=int, default=100, help="archive capacity (default 100)")
    parser.add_argument("--offspring", type=int, default=50,
                        help="children of the evolutionary step per iteration, 0 disables it (default 50)")
    parser.add_argument("--iterations", type=int, default=200, help="iterations (default 200)")
    parser.add_argument("--seed", type=int, default=1, help="random seed (default 1)")
    parser.add_argument("--report-every", type=int, default=50, metavar="N",
                        help="print IGD every N iterations (default 50, 0 = never)")
    parser.add_argument("--plot", metavar="PATH", help="write a PNG of the front and IGD to PATH")
    args = parser.parse_args(argv)
    if args.iterations < 1:
        parser.error("--iterations must be at least 1")

    problem = build_problem(args)
    reference = problem.reference_front(1000)
    igd_history = []

    def record(t, opt):
        igd_history.append(inverted_generational_distance(opt.archive.f, reference))
        if args.report_every and t % args.report_every == 0:
            print(f"iteration {t:5d}  archive {len(opt.archive):4d}  IGD {igd_history[-1]:.5f}")

    optimiser = MultiObjectiveBatSearch(
        problem.evaluate, problem.lower, problem.upper, n_bats=args.bats,
        archive_size=args.archive, offspring=args.offspring, seed=args.seed)
    start = time.perf_counter()
    result = optimiser.run(args.iterations, callback=record)
    elapsed = time.perf_counter() - start

    print(f"problem      {problem.name} ({problem.n_var} variables, {problem.n_obj} objectives)")
    print(f"evaluations  {result.n_evaluations}")
    print(f"archive      {len(result.f)} points, mutually non-dominated: "
          f"{bool(nondominated_mask(result.f).all())}")
    print(f"GD           {generational_distance(result.f, reference):.5f}")
    print(f"IGD          {inverted_generational_distance(result.f, reference):.5f}")
    print(f"loudness     {result.mean_loudness[0]:.3f} -> {result.mean_loudness[-1]:.3f} (mean)")
    print(f"pulse rate   {result.mean_pulse_rate[0]:.3f} -> {result.mean_pulse_rate[-1]:.3f} (mean)")
    print(f"time         {elapsed:.2f} s")
    if args.plot:
        plot(args.plot, problem, result, reference, igd_history)
        print(f"plot         {args.plot}")


if __name__ == "__main__":
    main()
