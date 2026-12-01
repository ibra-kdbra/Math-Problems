"""Matplotlib figures for the Firefly Algorithm demo.

The functions build ``Figure`` objects without going through pyplot (no global
state, works headless) and write files only through :func:`save_figure` and
:func:`animate_swarm`, which the command line calls when asked to.
"""

from __future__ import annotations

from pathlib import Path

import numpy as np
from matplotlib.animation import FuncAnimation, PillowWriter
from matplotlib.artist import Artist
from matplotlib.axes import Axes
from matplotlib.figure import Figure
from matplotlib.ticker import MaxNLocator

from benchmarks import FunctionSpec
from FireflyAlgorithm import FireflyResult

BEST = "#257de0"
MEAN = "#f47230"
INK = "#191919"
MUTED = "#666666"
GRID = "#e7e7e7"
CMAP = "Blues_r"


def _style(ax: Axes) -> None:
    ax.tick_params(colors=MUTED)
    for side in ("top", "right"):
        ax.spines[side].set_visible(False)


def plot_convergence(ax: Axes, result: FireflyResult, known: float | None = None) -> None:
    """Best and mean objective per generation.

    With the known minimum the curves show the excess over it on a log scale
    (floored at 1e-16 so that an exact hit stays visible); otherwise the raw values.
    """
    gens = np.arange(len(result.history))
    offset = 0.0 if known is None else known
    floor = 1e-16 if known is not None else None
    best = result.history - offset
    mean = result.mean_history - offset
    if floor is not None:
        best, mean = np.maximum(best, floor), np.maximum(mean, floor)
        ax.set_yscale("log")
    ax.plot(gens, mean, color=MEAN, linewidth=1.4, label="population mean")
    ax.plot(gens, best, color=BEST, linewidth=2.2, label="best so far")
    ax.set_xlabel("generation", color=INK)
    ax.set_ylabel("objective value" if known is None else "value minus known minimum", color=INK)
    ax.set_title("Convergence", loc="left", fontsize=11, color=INK)
    ax.grid(True, color=GRID, linewidth=0.8)
    ax.legend(frameon=False, fontsize=9)
    _style(ax)


def _landscape(ax: Axes, spec: FunctionSpec, resolution: int = 500) -> None:
    lo, hi = spec.bounds(2)
    xs = np.linspace(lo[0], hi[0], resolution)
    ys = np.linspace(lo[1], hi[1], resolution)
    grid = np.stack(np.meshgrid(xs, ys), axis=-1).reshape(-1, 2)
    z = spec.batch(grid).reshape(resolution, resolution)
    levels = MaxNLocator(18).tick_values(float(z.min()), float(np.percentile(z, 97)))
    ax.contourf(xs, ys, z, levels=levels, cmap=CMAP, extend="max")
    ax.set_xlim(lo[0], hi[0])
    ax.set_ylim(lo[1], hi[1])
    ax.set_aspect("auto")
    ax.set_xlabel("x1", color=INK)
    ax.set_ylabel("x2", color=INK)
    _style(ax)


def plot_swarm(ax: Axes, spec: FunctionSpec, result: FireflyResult) -> None:
    """Contours of a 2-D function with the first and last population and the best point."""
    _landscape(ax, spec)
    if result.snapshots:
        first, last = result.snapshots[0], result.snapshots[-1]
        ax.scatter(first[:, 0], first[:, 1], s=26, color="white", edgecolor=INK, linewidth=0.8,
                   label="initial fireflies", zorder=3)
        ax.scatter(last[:, 0], last[:, 1], s=26, color=MEAN, edgecolor="white", linewidth=0.8,
                   label="final fireflies", zorder=4)
    ax.scatter(result.x[0], result.x[1], marker="*", s=220, color=BEST, edgecolor="white", linewidth=1.0,
               label="best found", zorder=3)
    ax.set_title("Search map", loc="left", fontsize=11, color=INK)
    ax.legend(frameon=True, fontsize=8, loc="upper right")


def summary_figure(spec: FunctionSpec, dim: int, result: FireflyResult) -> Figure:
    """Convergence curve (and, for D = 2, the search map) of one run."""
    two_d = dim == 2
    fig = Figure(figsize=(11.0 if two_d else 6.2, 4.6), layout="constrained")
    ax = fig.add_subplot(1, 2 if two_d else 1, 1)
    plot_convergence(ax, result, spec.minimum(dim))
    if two_d:
        plot_swarm(fig.add_subplot(1, 2, 2), spec, result)
    fig.suptitle(f"Firefly Algorithm on {spec.name} (D = {dim}): best {float(result):.4g}",
                 fontsize=12, color=INK)
    return fig


def save_figure(fig: Figure, path: Path) -> None:
    """Write ``fig`` to ``path`` (format from the extension), creating parent folders."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(path, dpi=150)


def animate_swarm(spec: FunctionSpec, result: FireflyResult, path: Path, fps: int = 12) -> None:
    """Write a GIF of the population moving over the 2-D landscape.

    Needs ``snapshots`` in the result (``run(snapshot_every=k)``).
    """
    if len(result.snapshots) < 2:
        raise ValueError("the result has no snapshots; run with snapshot_every > 0")
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    fig = Figure(figsize=(6.0, 5.2), dpi=100, layout="constrained")
    ax = fig.add_subplot()
    _landscape(ax, spec, 300)
    first = result.snapshots[0]
    dots = ax.scatter(first[:, 0], first[:, 1], s=30, color=MEAN, edgecolor="white", linewidth=0.8, zorder=4)
    ax.scatter(result.x[0], result.x[1], marker="*", s=200, color=BEST, edgecolor="white", linewidth=1.0,
               zorder=3)
    label = ax.set_title("", loc="left", fontsize=11, color=INK)

    def update(i: int) -> list[Artist]:
        dots.set_offsets(result.snapshots[i])
        label.set_text(f"{spec.name}: snapshot {i + 1} / {len(result.snapshots)}")
        return [dots, label]

    anim = FuncAnimation(fig, update, frames=len(result.snapshots), blit=False)
    anim.save(path, writer=PillowWriter(fps=fps))
