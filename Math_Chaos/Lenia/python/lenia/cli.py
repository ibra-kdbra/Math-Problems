"""Command line interface: ``python -m lenia <command>`` (run from the python/ directory, or with
python/ on PYTHONPATH).

    list                      the catalogue
    run [CREATURE]            simulate and print statistics; optionally save PNG / GIF
    discover                  search random soups for new creatures under a given rule
    export-js                 regenerate web/js/creatures.js from creatures.json
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np

from . import analysis
from .catalogue import CATALOGUE_PATH, WEB_DATA_PATH, Creature, find, read_catalogue, web_data_js, catalogue_json
from .discover import creatures_from, survey
from .model import Automaton, Rule
from .shapes import GROWTH_MAPS, KERNEL_CORES


def rule_arguments(parser: argparse.ArgumentParser, defaults: bool) -> None:
    """Options that override (or, with defaults=True, define) a rule."""
    d = Rule() if defaults else None
    parser.add_argument("--radius", "-R", type=int, default=d.radius if d else None, help="kernel radius in cells")
    parser.add_argument("--peaks", type=str, default=",".join(map(str, d.peaks)) if d else None,
                        help="ring heights, comma separated, e.g. 1 or 0.5,1")
    parser.add_argument("--mu", type=float, default=d.mu if d else None, help="growth centre")
    parser.add_argument("--sigma", type=float, default=d.sigma if d else None, help="growth width")
    parser.add_argument("--dt", type=float, default=d.dt if d else None, help="time step")
    parser.add_argument("--kernel", choices=sorted(KERNEL_CORES), default=d.kernel if d else None)
    parser.add_argument("--growth", choices=sorted(GROWTH_MAPS), default=d.growth if d else None)


def rule_from(args: argparse.Namespace, base: Rule | None = None) -> Rule:
    changes = {}
    for name in ("radius", "mu", "sigma", "dt", "kernel", "growth"):
        value = getattr(args, name)
        if value is not None:
            changes[name] = value
    if args.peaks is not None:
        changes["peaks"] = tuple(float(p) for p in args.peaks.split(",") if p.strip())
    return (base or Rule()).with_(**changes)


def command_list(args: argparse.Namespace) -> int:
    creatures = read_catalogue(args.catalogue)
    print(f"{'id':16s} {'kind':11s} {'R':>3s} {'peaks':14s} {'mu':>6s} {'sigma':>7s} {'dt':>5s} {'kernel':12s} {'growth':11s} speed")
    for c in creatures:
        r = c.rule
        peaks = ",".join(f"{p:g}" for p in r.peaks)
        print(f"{c.id:16s} {c.kind:11s} {r.radius:3d} {peaks:14s} {r.mu:6.3f} {r.sigma:7.4f} {r.dt:5.2f} "
              f"{r.kernel:12s} {r.growth:11s} {c.speed:.3f}")
    return 0


def colourise(values: np.ndarray, vmin: float = 0.0, vmax: float = 1.0) -> np.ndarray:
    """RGB image of a field, using matplotlib's dark-to-light 'inferno' colour map."""
    from matplotlib import colormaps

    scaled = np.clip((values - vmin) / (vmax - vmin), 0.0, 1.0)
    return (colormaps["inferno"](scaled)[..., :3] * 255).astype(np.uint8)


def command_run(args: argparse.Namespace) -> int:
    if args.creature:
        creature = find(args.creature, read_catalogue(args.catalogue))
        if args.scale > 1:
            creature = creature.scaled(args.scale)
        rule = rule_from(args, creature.rule)
        cells = creature.cells
    else:
        rule = rule_from(args)
        cells = None
    world = Automaton(rule, (args.size, args.size))
    if cells is not None:
        world.place(cells)
    else:
        world.seed_noise(np.random.default_rng(args.seed), 1.5 * rule.radius, density=args.density)
    tracker = analysis.Tracker()
    tracker.record(world)
    frames = []
    every = max(1, args.steps // args.frames) if args.gif else 0
    print(f"rule: {json.dumps(rule.to_dict())}")
    print(f"{'step':>6s} {'time':>8s} {'mass':>10s} {'speed':>8s} {'gyration':>9s}")
    travelled, since = 0.0, 0.0
    for t in range(1, args.steps + 1):
        world.step()
        if every and t % every == 0:
            frames.append(colourise(world.state))
        # Track every few steps, so motion is measured over short hops (no ambiguity across the edge).
        if t % 5 == 0 or t % args.report == 0 or t == args.steps:
            s = tracker.record(world)
            travelled += s.speed * (s.time - since)
            since = s.time
        if t % args.report == 0 or t == args.steps:
            elapsed = args.report * rule.dt if t % args.report == 0 else (t % args.report) * rule.dt
            print(f"{s.step:6d} {s.time:8.1f} {s.mass:10.3f} {travelled / elapsed:8.3f} {s.gyration:9.2f}")
            travelled = 0.0
    if args.png:
        from matplotlib.image import imsave

        imsave(args.png, colourise(world.state))
        print(f"wrote {args.png}")
    if args.gif:
        from PIL import Image

        images = [Image.fromarray(f) for f in frames]
        images[0].save(args.gif, save_all=True, append_images=images[1:], duration=40, loop=0)
        print(f"wrote {args.gif} ({len(images)} frames)")
    final = tracker.samples[-1]
    if final.mass <= 1e-6:
        print("the pattern died out")
    return 0


def command_discover(args: argparse.Namespace) -> int:
    rule = rule_from(args)
    first, _, last = args.seeds.partition(":")
    seeds = range(int(first), int(last)) if last else range(int(first))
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


def command_export_js(args: argparse.Namespace) -> int:
    read_catalogue(args.catalogue)  # validate first
    Path(args.out).write_text(web_data_js(args.catalogue), encoding="utf-8")
    print(f"wrote {args.out}")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m lenia", description="Lenia, a continuous cellular automaton.")
    parser.add_argument("--catalogue", type=Path, default=CATALOGUE_PATH, help="creature catalogue (JSON)")
    sub = parser.add_subparsers(dest="command", required=True)

    sub.add_parser("list", help="list the catalogued creatures")

    run = sub.add_parser("run", help="simulate a creature (or a random soup) and print statistics")
    run.add_argument("creature", nargs="?", help="creature id or name; omit for a random soup")
    run.add_argument("--steps", type=int, default=200)
    run.add_argument("--size", type=int, default=128, help="world side in cells")
    run.add_argument("--scale", type=int, default=1, help="enlarge the creature (and R) by this factor")
    run.add_argument("--seed", type=int, default=1, help="seed of the random soup")
    run.add_argument("--density", type=float, default=0.5, help="fraction of soup cells that are non-zero")
    run.add_argument("--report", type=int, default=50, help="print statistics every N steps")
    run.add_argument("--png", help="save the final world as PNG")
    run.add_argument("--gif", help="save an animation as GIF")
    run.add_argument("--frames", type=int, default=100, help="GIF frames")
    rule_arguments(run, defaults=False)

    disc = sub.add_parser("discover", help="look for creatures in random soups")
    rule_arguments(disc, defaults=True)
    disc.add_argument("--seeds", default="32", help="N (seeds 0..N-1) or A:B")
    disc.add_argument("--size", type=int, default=96)
    disc.add_argument("--steps", type=int, default=1500)
    disc.add_argument("--soup-radius", type=float, default=1.5, help="soup radius in units of R")
    disc.add_argument("--density", type=float, default=0.5, help="fraction of soup cells that are non-zero")
    disc.add_argument("--prefix", default="found", help="id prefix of the creatures found")
    disc.add_argument("--out", help="write the creatures found to this catalogue file")

    export = sub.add_parser("export-js", help="write the catalogue as a script for the browser app")
    export.add_argument("--out", type=Path, default=WEB_DATA_PATH)

    args = parser.parse_args(argv)
    handlers = {"list": command_list, "run": command_run, "discover": command_discover, "export-js": command_export_js}
    try:
        return handlers[args.command](args)
    except (KeyError, ValueError) as err:
        print(f"error: {err.args[0] if err.args else err}", file=sys.stderr)
        return 2
