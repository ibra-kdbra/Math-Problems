"""Argument handling shared by the bi_rrt.py and pf.py command-line tools."""

from __future__ import annotations

import argparse
import math
from pathlib import Path

from .geometry import AnyWorld, World, World3D, parse_obstacles
from .scenarios import SCENARIOS, default_scenario

# Backends that cannot open a window; with one of these and no --save we only print.
_FILE_ONLY_BACKENDS = {"agg", "cairo", "pdf", "pgf", "ps", "svg", "template"}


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
    group.add_argument("--dim", type=int, choices=(2, 3),
                       help="planning space: 2 (discs) or 3 (spheres); default: that of --scenario, else 2")
    group.add_argument("--scenario", choices=sorted(SCENARIOS),
                       help="ready-made world, start and goal; default=scattered (2-D) or scattered3d (3-D)")
    group.add_argument("--size", nargs="+", type=positive_float, metavar="L",
                       help="world [0, W] x [0, H] (x [0, D] in 3-D), replacing the scenario's bounds")
    group.add_argument("--obstacles", type=str, metavar="SPEC",
                       help="discs 'x,y,r;x,y,r;...' or spheres 'x,y,z,r;...' (replaces the scenario's "
                            "obstacles; 'none' for none)")
    group.add_argument("--start", nargs="+", type=_finite, metavar="X", help="start position (2 or 3 numbers)")
    group.add_argument("--goal", nargs="+", type=_finite, metavar="X", help="goal position (2 or 3 numbers)")


def add_output_arguments(parser: argparse.ArgumentParser) -> None:
    group = parser.add_argument_group("output")
    group.add_argument("--save", type=Path, metavar="PATH",
                       help="write the plot to PATH (format from the extension, e.g. .png, .svg, .pdf); "
                            "missing parent folders are created. Without --save nothing is written.")
    group.add_argument("--dpi", type=positive_float, default=150.0,
                       help="resolution of saved raster images; default=150")
    group.add_argument("--show", action="store_true",
                       help="also open a plot window when --save is given")
    group.add_argument("--animate", type=Path, metavar="PATH",
                       help="write a GIF of the planner at work (trees growing / robot descending); "
                            "in 3-D the camera turns slowly")
    group.add_argument("--frames", type=int, default=40, metavar="N",
                       help="frames of the animation (2..500); default=40")
    group.add_argument("--view", nargs=2, type=_finite, metavar=("ELEV", "AZIM"), default=(24.0, -58.0),
                       help="camera of the 3-D plots in degrees; default=24 -58")


def build_world(args: argparse.Namespace, parser: argparse.ArgumentParser
                ) -> tuple[AnyWorld, tuple[float, ...], tuple[float, ...]]:
    """World, start and goal from the parsed arguments; invalid combinations end in `parser.error`."""
    chosen = SCENARIOS[args.scenario] if args.scenario else None
    dim = args.dim or (chosen.dim if chosen else 2)
    if chosen is not None and chosen.dim != dim:
        parser.error(f"scenario {args.scenario!r} is {chosen.dim}-D but --dim {dim} was given")
    scenario = chosen or SCENARIOS[default_scenario(dim)]
    world = scenario.world
    if args.size is not None:
        if len(args.size) != dim:
            parser.error(f"--size needs {dim} numbers for a {dim}-D world")
        world = (World.from_size(*args.size, world.obstacles) if dim == 2
                 else World3D.from_size(*args.size, world.obstacles))
    if args.obstacles is not None:
        try:
            world = world.with_obstacles(parse_obstacles(args.obstacles, dim))
        except ValueError as err:
            parser.error(f"argument --obstacles: {err}")
    points = []
    for name, given, default in (("start", args.start, scenario.start), ("goal", args.goal, scenario.goal)):
        if given is None:
            points.append(tuple(default))
        elif len(given) != dim:
            parser.error(f"--{name} needs {dim} numbers for a {dim}-D world")
        else:
            points.append(tuple(given))
    return world, points[0], points[1]


def check_output_arguments(args: argparse.Namespace, parser: argparse.ArgumentParser) -> None:
    if not 2 <= args.frames <= 500:
        parser.error("argument --frames: must lie in 2..500")


def pyplot_figure(figsize: tuple[float, float]):
    """A pyplot-managed figure, so that --show can display it."""
    import matplotlib.pyplot as plt

    return plt.figure(figsize=figsize, layout="constrained")


def output_figure(fig, args: argparse.Namespace) -> None:
    """Save the figure where the user asked and/or show it; never write anywhere else."""
    if args.save is not None:
        args.save.parent.mkdir(parents=True, exist_ok=True)
        fig.savefig(args.save, dpi=args.dpi)
        print(f"Plot written to {args.save}")
    if (args.save is None and args.animate is None) or args.show:
        import matplotlib
        import matplotlib.pyplot as plt

        if matplotlib.get_backend().lower() in _FILE_ONLY_BACKENDS:
            if args.save is None:
                print("No display backend available; use --save PATH to write the plot to a file.")
            return
        plt.show()
