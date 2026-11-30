"""Argument handling shared by the bi_rrt.py and pf.py command-line tools."""

from __future__ import annotations

import argparse
import math
from pathlib import Path

from .geometry import Circle, World, parse_circles
from .scenarios import DEFAULT_SCENARIO, SCENARIOS

# Backends that cannot open a window; with one of these and no --save we only print.
_FILE_ONLY_BACKENDS = {"agg", "cairo", "pdf", "pgf", "ps", "svg", "template"}


def parse_obstacles(text: str) -> tuple[Circle, ...]:
    """argparse type for 'x,y,r;x,y,r;...' (see geometry.parse_circles)."""
    try:
        return parse_circles(text)
    except ValueError as err:
        raise argparse.ArgumentTypeError(str(err)) from None


def _finite(text: str) -> float:
    value = float(text)
    if not math.isfinite(value):
        raise argparse.ArgumentTypeError(f"{text!r} is not a finite number")
    return value


def positive_float(text: str) -> float:
    value = _finite(text)
    if value <= 0:
        raise argparse.ArgumentTypeError(f"{text!r} must be positive")
    return value


def non_negative_int(text: str) -> int:
    value = int(text)
    if value < 0:
        raise argparse.ArgumentTypeError(f"{text!r} must be >= 0")
    return value


def add_world_arguments(parser: argparse.ArgumentParser) -> None:
    group = parser.add_argument_group("world")
    group.add_argument("--scenario", choices=sorted(SCENARIOS), default=DEFAULT_SCENARIO,
                       help=f"ready-made world, start and goal; default={DEFAULT_SCENARIO}")
    group.add_argument("--size", nargs=2, type=positive_float, metavar=("W", "H"),
                       help="world [0, W] x [0, H] (replaces the scenario's bounds)")
    group.add_argument("--obstacles", type=parse_obstacles, metavar="SPEC",
                       help="discs as 'x,y,r;x,y,r;...' (replaces the scenario's obstacles; 'none' for none)")
    group.add_argument("--start", nargs=2, type=_finite, metavar=("X", "Y"), help="start position")
    group.add_argument("--goal", nargs=2, type=_finite, metavar=("X", "Y"), help="goal position")


def add_output_arguments(parser: argparse.ArgumentParser) -> None:
    group = parser.add_argument_group("output")
    group.add_argument("--save", type=Path, metavar="PATH",
                       help="write the plot to PATH (format from the extension, e.g. .png, .svg, .pdf); "
                            "missing parent folders are created. Without --save nothing is written.")
    group.add_argument("--dpi", type=positive_float, default=150.0,
                       help="resolution of saved raster images; default=150")
    group.add_argument("--show", action="store_true",
                       help="also open a plot window when --save is given")


def build_world(args: argparse.Namespace) -> tuple[World, tuple[float, float], tuple[float, float]]:
    scenario = SCENARIOS[args.scenario]
    world = scenario.world
    if args.size is not None:
        world = World.from_size(*args.size, world.obstacles)
    if args.obstacles is not None:
        world = World(world.xmin, world.ymin, world.xmax, world.ymax, args.obstacles)
    start = tuple(args.start) if args.start is not None else scenario.start
    goal = tuple(args.goal) if args.goal is not None else scenario.goal
    return world, start, goal


def pyplot_axes(figsize: tuple[float, float]):
    """A pyplot-managed figure, so that --show can display it."""
    import matplotlib.pyplot as plt

    fig, ax = plt.subplots(figsize=figsize, layout="constrained")
    return fig, ax


def output_figure(fig, args: argparse.Namespace) -> None:
    """Save the figure where the user asked and/or show it; never write anywhere else."""
    if args.save is not None:
        args.save.parent.mkdir(parents=True, exist_ok=True)
        fig.savefig(args.save, dpi=args.dpi)
        print(f"Plot written to {args.save}")
    if args.save is None or args.show:
        import matplotlib
        import matplotlib.pyplot as plt

        if matplotlib.get_backend().lower() in _FILE_ONLY_BACKENDS:
            if args.save is None:
                print("No display backend available; use --save PATH to write the plot to a file.")
            return
        plt.show()
