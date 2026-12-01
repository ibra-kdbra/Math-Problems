#!/usr/bin/env python3
"""Command-line front end for the artificial potential field planner, in 2-D and 3-D.

Examples:  python3 pf.py -g 1.0 -f paraboloid --save out/apf.png
           python3 pf.py --dim 3 --animate out/apf_3d.gif
"""

from __future__ import annotations

import argparse
import sys

from pathplan import PotentialField, normalise_shape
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
from pathplan.apf import MODES, SHAPES, descend_continuous, descend_grid
from pathplan.plotting import animate_apf, figure_size, plot_apf


def shape_name(text: str) -> str:
    try:
        return normalise_shape(text)
    except ValueError as err:
        raise argparse.ArgumentTypeError(str(err)) from None


def non_negative_float(text: str) -> float:
    value = float(text)
    if not value >= 0:
        raise argparse.ArgumentTypeError(f"{text!r} must be >= 0")
    return value


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Artificial potential field planning in a 2-D world with discs or a 3-D world with spheres.",
        epilog="Exit status: 0 if the goal was reached, 1 if the robot got stuck or hit the move "
               "limit, 2 for invalid arguments.",
    )
    parser.add_argument("-m", "--mode", choices=MODES, default="grid",
                        help="descend on a grid of nodes or in continuous space; default=grid")
    parser.add_argument("-g", "--grid", type=positive_float, default=0.5,
                        help="grid spacing in world units (grid mode); default=0.5")
    parser.add_argument("--step", type=positive_float, default=0.25,
                        help="step length in world units (continuous mode); default=0.25")
    parser.add_argument("-f", "--function", type=shape_name, default="conical",
                        metavar="{" + ",".join(SHAPES) + "}",
                        help="attractive potential shape (c and p are accepted for conical and "
                             "paraboloid); default=conical")
    parser.add_argument("-a", "--attractive", type=positive_float, default=1.0,
                        help="attractive gain k_att; default=1")
    parser.add_argument("-r", "--repulsive", type=non_negative_float, default=10.0,
                        help="repulsive gain k_rep; default=10")
    parser.add_argument("-q", "--influence", type=positive_float, default=2.0,
                        help="influence radius rho_0, measured from an obstacle's surface; default=2")
    parser.add_argument("--switch", type=positive_float, default=5.0,
                        help="distance d* where the combined shape turns from quadratic to conical; default=5")
    parser.add_argument("-n", "--max-steps", type=non_negative_int, default=1000,
                        help="stop after this many moves; default=1000")
    parser.add_argument("--no-profile", action="store_true",
                        help="omit the plot of the potential along the path")
    add_world_arguments(parser)
    add_output_arguments(parser)
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    check_output_arguments(args, parser)
    world, start, goal = build_world(args, parser)
    try:
        field = PotentialField(world, goal, args.function, args.attractive, args.repulsive,
                               args.influence, args.switch)
        if args.mode == "grid":
            result = descend_grid(field, start, args.grid, args.max_steps)
        else:
            result = descend_continuous(field, start, args.step, args.max_steps)
    except ValueError as err:
        parser.error(str(err))

    print(result.message)
    if args.animate is not None:
        animate_apf(field, start, result, args.animate, frames=args.frames, view=tuple(args.view))
        print(f"Animation written to {args.animate}")
    fig = pyplot_figure(figure_size(world, 9.0 if world.dim == 2 else 8.0, profile=not args.no_profile))
    plot_apf(field, start, result, fig, profile=not args.no_profile, view=tuple(args.view))
    output_figure(fig, args)
    return 0 if result.success else 1


if __name__ == "__main__":
    sys.exit(main())
