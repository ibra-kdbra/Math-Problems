"""Command line interface: ``python -m lenia <command>`` (run from the python/ directory, or with
python/ on PYTHONPATH). ``python -m lenia --help`` and ``python -m lenia <command> --help`` list the options.

    list [--kind K] [--family F]    the catalogue
    show CREATURE                   everything about one creature, with a picture drawn in text
    run [CREATURE]                  simulate, print statistics; save PNG / GIF / CSV / statistics and 3D figures
    gallery                         a PNG of the whole catalogue after some steps
    discover                        search random soups for new creatures under a given rule
    life --out FILE                 write the Game of Life family as a catalogue file
    validate FILE                   check a catalogue file (the format is checked strictly)
    merge FILE...                   combine catalogue files into one
    export-js                       regenerate web/js/creatures.js from creatures.json
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np

from . import analysis
from .catalogue import (CATALOGUE_PATH, KINDS, WEB_DATA_PATH, catalogue_json, find, parse_catalogue, read_catalogue,
                        web_data_js)
from .discover import creatures_from, survey
from .model import Automaton, Rule
from .shapes import GROWTH_MAPS, KERNEL_NAMES

MAX_SIDE = 2048
FIELDS = ("cells", "potential", "growth", "kernel")


def bounded(kind, low, high, name):
    """An argparse type: a number of the given kind within [low, high]."""
    def parse(text):
        try:
            value = kind(text)
        except ValueError:
            raise argparse.ArgumentTypeError(f"{name}: {text!r} is not a valid {kind.__name__}") from None
        if not low <= value <= high:
            raise argparse.ArgumentTypeError(f"{name} must be between {low} and {high}")
        return value
    return parse


def rule_arguments(parser: argparse.ArgumentParser, defaults: bool) -> None:
    """Options that override (or, with defaults=True, define) a rule."""
    d = Rule() if defaults else None
    parser.add_argument("--radius", "-R", type=bounded(int, 1, 128, "radius"), default=d.radius if d else None,
                        help="kernel radius in cells")
    parser.add_argument("--peaks", type=str, default=",".join(map(str, d.peaks)) if d else None,
                        help="ring heights, comma separated, e.g. 1 or 0.5,1")
    parser.add_argument("--mu", type=bounded(float, 0.0, 1.0, "mu"), default=d.mu if d else None, help="growth centre")
    parser.add_argument("--sigma", type=bounded(float, 1e-4, 1.0, "sigma"), default=d.sigma if d else None,
                        help="growth width")
    parser.add_argument("--dt", type=bounded(float, 1e-3, 1.0, "dt"), default=d.dt if d else None, help="time step")
    parser.add_argument("--kernel", choices=sorted(KERNEL_NAMES), default=d.kernel if d else None,
                        help="kernel core ('life' is the 3 x 3 Game of Life neighbourhood)")
    parser.add_argument("--growth", choices=sorted(GROWTH_MAPS), default=d.growth if d else None)


def rule_from(args: argparse.Namespace, base: Rule | None = None) -> Rule:
    changes = {}
    for name in ("radius", "mu", "sigma", "dt", "kernel", "growth"):
        value = getattr(args, name)
        if value is not None:
            changes[name] = value
    if args.peaks is not None:
        try:
            changes["peaks"] = tuple(float(p) for p in args.peaks.split(",") if p.strip())
        except ValueError:
            raise ValueError(f"--peaks must be numbers separated by commas, got {args.peaks!r}") from None
    return (base or Rule()).with_(**changes)


def command_list(args: argparse.Namespace) -> int:
    creatures = [c for c in read_catalogue(args.catalogue)
                 if (not args.kind or c.kind == args.kind) and (not args.family or c.family.lower() == args.family.lower())]
    print(f"{'id':16s} {'kind':11s} {'family':9s} {'R':>3s} {'peaks':14s} {'mu':>6s} {'sigma':>7s} {'dt':>5s} "
          f"{'kernel':12s} {'growth':11s} speed")
    for c in creatures:
        r = c.rule
        peaks = ",".join(f"{p:g}" for p in r.peaks)
        print(f"{c.id:16s} {c.kind:11s} {c.family[:9]:9s} {r.radius:3d} {peaks:14s} {r.mu:6.3f} {r.sigma:7.4f} "
              f"{r.dt:5.2f} {r.kernel:12s} {r.growth:11s} {c.speed:.3f}")
    print(f"{len(creatures)} creature(s)")
    return 0


def command_show(args: argparse.Namespace) -> int:
    c = find(args.creature, read_catalogue(args.catalogue))
    print(f"{c.name} ({c.id}): {c.kind}, family {c.family or '-'}, speed {c.speed:.3f} cells per unit time")
    print(f"rule: {json.dumps(c.rule.to_dict())}")
    print(f"pattern: {c.cells.shape[0]} x {c.cells.shape[1]} cells, mass {c.cells.sum():.2f}")
    if c.notes:
        print(c.notes)
    shades = " .:-=+*#%@"
    step = max(1, int(np.ceil(c.cells.shape[1] / 78)))
    for row in c.cells[::step * 2, ::step]:
        print("".join(shades[min(9, int(v * 9.999))] for v in row))
    return 0


def colourise(values: np.ndarray, vmin: float = 0.0, vmax: float = 1.0, cmap: str = "inferno") -> np.ndarray:
    """RGB image of a field through a matplotlib colour map."""
    from matplotlib import colormaps

    scaled = np.clip((values - vmin) / (vmax - vmin), 0.0, 1.0)
    return (colormaps[cmap](scaled)[..., :3] * 255).astype(np.uint8)


def initial_world(args: argparse.Namespace, catalogue) -> tuple[Automaton, Rule]:
    if args.creature:
        creature = find(args.creature, catalogue)
        if args.scale > 1:
            creature = creature.scaled(args.scale)
        rule = rule_from(args, creature.rule)
        world = Automaton(rule, (args.size, args.size))
        world.place(creature.cells)
    else:
        rule = rule_from(args)
        world = Automaton(rule, (args.size, args.size))
        world.seed_noise(np.random.default_rng(args.seed), 1.5 * rule.radius, density=args.density)
    return world, rule


def command_run(args: argparse.Namespace) -> int:
    world, rule = initial_world(args, read_catalogue(args.catalogue) if args.creature else None)
    tracker = analysis.Tracker()
    tracker.record(world)
    frames = []
    every = max(1, args.steps // args.frames) if args.gif else 0
    print(f"rule: {json.dumps(rule.to_dict())}")
    print(f"{'step':>6s} {'time':>8s} {'mass':>10s} {'speed':>8s} {'gyration':>9s}")
    travelled, since = 0.0, 0.0
    s = tracker.samples[0]
    for t in range(1, args.steps + 1):
        world.step()
        if every and t % every == 0:
            frames.append(colourise(world.state, cmap=args.cmap))
        # Track every few steps, so motion is measured over short hops (no ambiguity across the edge).
        if t % 5 == 0 or t % args.report == 0 or t == args.steps:
            s = tracker.record(world)
            travelled += s.speed * (s.time - since)
            since = s.time
        if t % args.report == 0 or t == args.steps:
            elapsed = args.report * rule.dt if t % args.report == 0 else (t % args.report) * rule.dt
            print(f"{s.step:6d} {s.time:8.1f} {s.mass:10.3f} {travelled / elapsed:8.3f} {s.gyration:9.2f}")
            travelled = 0.0
    save_outputs(args, world, tracker, frames)
    if tracker.samples[-1].mass <= 1e-6:
        print("the pattern died out")
    return 0


def save_outputs(args: argparse.Namespace, world: Automaton, tracker: analysis.Tracker, frames: list) -> None:
    if args.png:
        from matplotlib.image import imsave

        imsave(args.png, colourise(world.state, cmap=args.cmap))
        print(f"wrote {args.png}")
    if args.gif:
        from PIL import Image

        images = [Image.fromarray(f) for f in frames]
        if not images:
            raise ValueError("no frames to write: use more --steps")
        images[0].save(args.gif, save_all=True, append_images=images[1:], duration=40, loop=0)
        print(f"wrote {args.gif} ({len(images)} frames)")
    if args.csv:
        tracker.to_csv(args.csv)
        print(f"wrote {args.csv} ({len(tracker.samples)} rows)")
    if args.stats_png or args.trajectory or args.surface or args.overview:
        import matplotlib.pyplot as plt

        from . import plots

        if args.stats_png:
            axes = plots.plot_statistics(tracker, args.stat_names)
            axes[0].figure.tight_layout()
            axes[0].figure.savefig(args.stats_png, dpi=110)
            plt.close(axes[0].figure)
            print(f"wrote {args.stats_png}")
        if args.trajectory:
            ax = plots.plot_trajectory(tracker, args.axes)
            ax.figure.tight_layout()
            ax.figure.savefig(args.trajectory, dpi=110)
            plt.close(ax.figure)
            print(f"wrote {args.trajectory}")
        if args.surface:
            ax = plots.plot_surface(plots.field(world, args.field), title=args.field, cmap=args.cmap)
            ax.figure.tight_layout()
            ax.figure.savefig(args.surface, dpi=110)
            plt.close(ax.figure)
            print(f"wrote {args.surface}")
        if args.overview:
            plots.save_overview(world, tracker, args.overview, cmap=args.cmap)
            print(f"wrote {args.overview}")


def command_gallery(args: argparse.Namespace) -> int:
    import matplotlib.pyplot as plt

    creatures = [c for c in read_catalogue(args.catalogue) if not args.kind or c.kind == args.kind]
    columns = args.columns
    rows = -(-len(creatures) // columns)
    fig, axes = plt.subplots(rows, columns, figsize=(2.3 * columns, 2.5 * rows), squeeze=False)
    for ax in axes.flat:
        ax.set_axis_off()
    for ax, c in zip(axes.flat, creatures):
        side = 64 if c.rule.radius <= 6 else 128 if c.rule.radius <= 20 else 256
        world = Automaton(c.rule, (side, side))
        world.place(c.cells)
        world.step(args.steps)
        ax.imshow(analysis.centred(world.state), cmap=args.cmap, vmin=0, vmax=1)
        ax.set_title(f"{c.name} ({c.kind})", fontsize=8)
    fig.tight_layout()
    fig.savefig(args.png, dpi=100)
    print(f"wrote {args.png} ({len(creatures)} creatures)")
    return 0


def command_discover(args: argparse.Namespace) -> int:
    rule = rule_from(args)
    first, _, last = args.seeds.partition(":")
    seeds = range(int(first), int(last)) if last else range(int(first))
    if not 0 < len(seeds) <= 5000:
        raise ValueError("--seeds must name between 1 and 5000 soups")
    print(f"rule: {json.dumps(rule.to_dict())}; {len(seeds)} soups of radius {args.soup_radius} R, density {args.density}")
    trials = survey(rule, seeds, size=args.size, steps=args.steps, soup_radius=args.soup_radius * rule.radius,
                    density=args.density)
    verdicts: dict[str, int] = {}
    for t in trials:
        verdicts[t.verdict] = verdicts.get(t.verdict, 0) + 1
    print("soups:", ", ".join(f"{k}: {v}" for k, v in sorted(verdicts.items())))
    info = {"size": args.size, "soup_radius": round(args.soup_radius * rule.radius, 2), "density": args.density,
            "steps": args.steps}
    found = creatures_from(trials, rule, prefix=args.prefix, discovered=info)
    for c in found:
        print(f"  {c.id}: {c.kind}, mass {c.cells.sum():.1f}, {c.cells.shape[0]} x {c.cells.shape[1]} cells, "
              f"speed {c.speed:.3f}")
    if args.out:
        Path(args.out).write_text(catalogue_json(found), encoding="utf-8")
        print(f"wrote {len(found)} creature(s) to {args.out}")
    return 0


def command_life(args: argparse.Namespace) -> int:
    from .life import life_creatures

    creatures = life_creatures()
    Path(args.out).write_text(catalogue_json(creatures), encoding="utf-8")
    print(f"wrote {len(creatures)} Game of Life creature(s) to {args.out}")
    return 0


def command_validate(args: argparse.Namespace) -> int:
    for path in args.files:
        creatures = read_catalogue(path)
        print(f"{path}: ok, {len(creatures)} creature(s)")
    return 0


def command_merge(args: argparse.Namespace) -> int:
    merged: dict[str, object] = {}
    for path in args.files:
        for creature in read_catalogue(path):
            merged[creature.id] = creature   # later files replace earlier entries with the same id
    parse_catalogue(catalogue_json(list(merged.values())), "merged catalogue")
    Path(args.out).write_text(catalogue_json(list(merged.values())), encoding="utf-8")
    print(f"wrote {len(merged)} creature(s) to {args.out}")
    return 0


def command_export_js(args: argparse.Namespace) -> int:
    read_catalogue(args.catalogue)  # validate first
    Path(args.out).write_text(web_data_js(args.catalogue), encoding="utf-8")
    print(f"wrote {args.out}")
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="python -m lenia", description="Lenia, a continuous cellular automaton.",
        epilog="examples:\n"
               "  python -m lenia list --kind glider\n"
               "  python -m lenia run comet --steps 500 --gif comet.gif\n"
               "  python -m lenia run comet --scale 2 --mu 0.145 --csv stats.csv --trajectory path.png\n"
               "  python -m lenia run -R 13 --mu 0.16 --sigma 0.016 --seed 6 --density 0.35 --size 96 --steps 1500\n"
               "  python -m lenia discover --mu 0.14 --sigma 0.014 --seeds 32 --out found.json",
        formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--catalogue", type=Path, default=CATALOGUE_PATH, help="creature catalogue (JSON)")
    sub = parser.add_subparsers(dest="command", required=True)

    lst = sub.add_parser("list", help="list the catalogued creatures")
    lst.add_argument("--kind", choices=KINDS, help="only this kind")
    lst.add_argument("--family", help="only this family")

    show = sub.add_parser("show", help="describe one creature and draw it in text")
    show.add_argument("creature", help="creature id or name")

    run = sub.add_parser("run", help="simulate a creature (or a random soup) and print statistics")
    run.add_argument("creature", nargs="?", help="creature id or name; omit for a random soup")
    run.add_argument("--steps", type=bounded(int, 0, 10_000_000, "steps"), default=200)
    run.add_argument("--size", type=bounded(int, 3, MAX_SIDE, "size"), default=128, help="world side in cells")
    run.add_argument("--scale", type=bounded(int, 1, 8, "scale"), default=1,
                     help="enlarge the creature (and R) by this factor")
    run.add_argument("--seed", type=int, default=1, help="seed of the random soup")
    run.add_argument("--density", type=bounded(float, 0.0, 1.0, "density"), default=0.5,
                     help="fraction of soup cells that are non-zero")
    run.add_argument("--report", type=bounded(int, 1, 10_000_000, "report"), default=50,
                     help="print statistics every N steps")
    run.add_argument("--cmap", default="inferno", help="matplotlib colour map for pictures")
    run.add_argument("--png", help="save the final world as PNG")
    run.add_argument("--gif", help="save an animation as GIF")
    run.add_argument("--frames", type=bounded(int, 1, 1000, "frames"), default=100, help="GIF frames")
    run.add_argument("--csv", help="write all statistics (every 5 steps) as CSV")
    run.add_argument("--stats-png", help="save plots of the statistics over time")
    run.add_argument("--stat-names", type=lambda t: tuple(t.split(",")), default=("mass", "speed", "gyration", "area"),
                     help="statistics for --stats-png, comma separated (see the CSV header for the names)")
    run.add_argument("--trajectory", help="save a 3D plot of three statistics through time")
    run.add_argument("--axes", type=lambda t: tuple(t.split(",")), default=("mass", "speed", "gyration"),
                     help="the three statistics of --trajectory, comma separated")
    run.add_argument("--surface", help="save a 3D surface plot of one field")
    run.add_argument("--field", choices=FIELDS, default="cells", help="field for --surface")
    run.add_argument("--overview", help="save one PNG with the world, surfaces, statistics and trajectory")
    rule_arguments(run, defaults=False)

    gallery = sub.add_parser("gallery", help="draw every creature after some steps into one PNG")
    gallery.add_argument("--png", default="catalogue.png")
    gallery.add_argument("--steps", type=bounded(int, 0, 100000, "steps"), default=200)
    gallery.add_argument("--columns", type=bounded(int, 1, 16, "columns"), default=6)
    gallery.add_argument("--kind", choices=KINDS)
    gallery.add_argument("--cmap", default="inferno")

    disc = sub.add_parser("discover", help="look for creatures in random soups")
    rule_arguments(disc, defaults=True)
    disc.add_argument("--seeds", default="32", help="N (seeds 0..N-1) or A:B")
    disc.add_argument("--size", type=bounded(int, 16, 512, "size"), default=96)
    disc.add_argument("--steps", type=bounded(int, 10, 100000, "steps"), default=1500)
    disc.add_argument("--soup-radius", type=bounded(float, 0.1, 10.0, "soup-radius"), default=1.5,
                      help="soup radius in units of R")
    disc.add_argument("--density", type=bounded(float, 0.0, 1.0, "density"), default=0.5,
                      help="fraction of soup cells that are non-zero")
    disc.add_argument("--prefix", default="found", help="id prefix of the creatures found")
    disc.add_argument("--out", help="write the creatures found to this catalogue file")

    life = sub.add_parser("life", help="write the Game of Life creatures (kinds and speeds measured) as a catalogue file")
    life.add_argument("--out", required=True)

    validate = sub.add_parser("validate", help="check catalogue files")
    validate.add_argument("files", nargs="+", type=Path)

    merge = sub.add_parser("merge", help="combine catalogue files (later files win on equal ids)")
    merge.add_argument("files", nargs="+", type=Path)
    merge.add_argument("--out", required=True, help="the combined catalogue")

    export = sub.add_parser("export-js", help="write the catalogue as a script for the browser app")
    export.add_argument("--out", type=Path, default=WEB_DATA_PATH)
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    handlers = {"list": command_list, "show": command_show, "run": command_run, "gallery": command_gallery,
                "discover": command_discover, "life": command_life, "validate": command_validate, "merge": command_merge,
                "export-js": command_export_js}
    try:
        return handlers[args.command](args)
    except (KeyError, ValueError, OSError) as err:
        print(f"error: {err.args[0] if err.args and isinstance(err, KeyError) else err}", file=sys.stderr)
        return 2
