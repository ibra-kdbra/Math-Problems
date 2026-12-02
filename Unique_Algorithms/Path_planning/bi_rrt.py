#!/usr/bin/env python3
"""Command-line front end for the bidirectional RRT (RRT-Connect) planner, in 2-D and 3-D.

Examples:  python3 bi_rrt.py -i 500 --seed 7 --save out/bi_rrt.png
           python3 bi_rrt.py --dim 3 --seed 1 --animate out/bi_rrt_3d.gif
"""

from __future__ import annotations

import argparse
import secrets
import sys

from pathplan import plan_birrt
from pathplan._cli import (
    add_output_arguments,
    add_world_arguments,
    build_world,
    check_output_arguments,
    non_negative_int,
    output_figure,
    positive_float,
    pyplot_figure,
)
from pathplan.plotting import animate_birrt, figure_size, plot_birrt


def probability(text: str) -> float:
    value = float(text)
    if not 0.0 <= value <= 1.0:
        raise argparse.ArgumentTypeError(f"{text!r} is not in [0, 1]")
    return value


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Bidirectional RRT (RRT-Connect) in a 2-D world with discs or a 3-D world with spheres.",
        epilog="Exit status: 0 if a path was found, 1 if not, 2 for invalid arguments.",
    )
    parser.add_argument("-i", "--iter", type=non_negative_int, default=1000,
                        help="maximum number of iterations; default=1000")
    parser.add_argument("-s", "--step", type=positive_float, default=1.0,
                        help="tree step size (longest new edge); default=1.0")
    parser.add_argument("-b", "--goal-bias", type=probability, default=0.05,
                        help="probability of sampling the other tree's root; default=0.05")
    parser.add_argument("--seed", type=int,
                        help="random seed for a reproducible run; default: a fresh seed, printed")
    parser.add_argument("--no-smooth", action="store_true", help="skip shortcut smoothing of the path")
    add_world_arguments(parser)
    add_output_arguments(parser)
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    check_output_arguments(args, parser)
    world, start, goal = build_world(args, parser)
    seed = args.seed if args.seed is not None else secrets.randbelow(2**31)
    try:
        result = plan_birrt(world, start, goal, step=args.step, max_iter=args.iter,
                            goal_bias=args.goal_bias, seed=seed, smooth=not args.no_smooth)
    except ValueError as err:
        parser.error(str(err))

    print(f"seed {seed}: {result.message}")
    if args.animate is not None:
        animate_birrt(world, result, args.animate, frames=args.frames, view=tuple(args.view))
        print(f"Animation written to {args.animate}")
    fig = pyplot_figure(figure_size(world, 8.0))
    plot_birrt(world, result, fig, view=tuple(args.view))
    output_figure(fig, args)
    return 0 if result.success else 1


if __name__ == "__main__":
    sys.exit(main())
