"""Matplotlib figures of a bat-search run: best and average value of every objective over time, the
final front (scatter in 2-D and 3-D, parallel coordinates beyond), and the IGD curve.

The functions build ``Figure`` objects without pyplot (no global state, works headless); files are
written only by :func:`save_figure` and :func:`save_problem_images`, which the command line calls
when asked to.
"""

from __future__ import annotations

from pathlib import Path

import numpy as np
from matplotlib.axes import Axes
from matplotlib.figure import Figure

from mobat import BatSearchResult
from problems import Problem

__all__ = ["plot_front", "plot_history", "plot_summary", "save_figure", "save_problem_images"]

TEXT, GRID, MUTED = "#333333", "#e7e7e7", "#666666"
SERIES = ("#257de0", "#f47230")  # archive, true front


def _style(ax: Axes) -> None:
    ax.grid(True, color=GRID, linewidth=0.8)
    ax.tick_params(colors=MUTED)
    for side in ("top", "right"):
        ax.spines[side].set_visible(False)


def plot_history(problem: Problem, result: BatSearchResult, kind: str = "best", fig: Figure | None = None) -> Figure:
    """Best (``kind="best"``: smallest value in the archive) or average (``"avg"``: mean over the bats)
    value of every objective after each iteration, one panel per objective."""
    if kind not in ("best", "avg"):
        raise ValueError("kind must be 'best' or 'avg'")
    data = result.best_f if kind == "best" else result.mean_f
    labels = problem.labels()
    m = data.shape[1]
    fig = fig or Figure(figsize=(4.6 * min(m, 3), 3.6 * ((m + 2) // 3)), layout="constrained")
    iterations = np.arange(1, len(data) + 1)
    for i in range(m):
        ax = fig.add_subplot((m + 2) // 3, min(m, 3), i + 1)
        values = data[:, i]
        ax.plot(iterations, values, color=SERIES[0], linewidth=2)
        positive = np.all(values[np.isfinite(values)] > 0)
        if positive and values.max() / max(values.min(), 1e-300) > 100:
            ax.set_yscale("log")
        ax.set_xlabel("iteration", color=TEXT)
        ax.set_ylabel(("best " if kind == "best" else "average ") + labels[i], color=TEXT)
        ax.set_title(f"{'best' if kind == 'best' else 'average'} {labels[i]} over time", loc="left", fontsize=11,
                     color=TEXT)
        _style(ax)
    return fig


def _parallel(ax: Axes, front: np.ndarray, reference: np.ndarray | None, labels: tuple[str, ...]) -> None:
    low = front.min(axis=0) if reference is None else np.minimum(front.min(axis=0), reference.min(axis=0))
    high = front.max(axis=0) if reference is None else np.maximum(front.max(axis=0), reference.max(axis=0))
    span = np.where(high > low, high - low, 1.0)
    axis = np.arange(front.shape[1])
    if reference is not None:
        sample = reference[:: max(1, len(reference) // 60)]
        ax.plot(axis, ((sample - low) / span).T, color=SERIES[1], alpha=0.25, linewidth=1)
    ax.plot(axis, ((front - low) / span).T, color=SERIES[0], alpha=0.55, linewidth=1)
    ax.plot([], [], color=SERIES[0], label="archive")
    if reference is not None:
        ax.plot([], [], color=SERIES[1], label="true front (sample)")
    ax.legend(frameon=False, loc="upper right")
    ax.set_xticks(axis, labels)
    ax.set_ylabel("objective, scaled to the range of the front", color=TEXT)
    _style(ax)


def plot_front(problem: Problem, result: BatSearchResult, reference: np.ndarray | None = None,
               ax: Axes | None = None, fig: Figure | None = None) -> Figure:
    """The final archive (blue) against the true front (orange, when known): a scatter plot for two
    and three objectives, parallel coordinates for one or more than three."""
    labels = problem.labels()
    m = result.f.shape[1]
    fig = fig or Figure(figsize=(6.0, 5.0), layout="constrained")
    if ax is None:
        ax = fig.add_subplot(111, projection="3d" if m == 3 else None)
    if m == 3:
        if reference is not None:
            ax.scatter(*reference.T, s=6, color=SERIES[1], alpha=0.35, label="true front (sample)")  # type: ignore[misc]
        ax.scatter(*result.f.T, s=18, color=SERIES[0], label="archive")  # type: ignore[misc]
        ax.set_xlabel(labels[0], color=TEXT)
        ax.set_ylabel(labels[1], color=TEXT)
        ax.set_zlabel(labels[2], color=TEXT)  # type: ignore[attr-defined]
        ax.legend(frameon=False)
    elif m == 2:
        if reference is not None:
            order = np.argsort(reference[:, 0])
            ax.plot(reference[order, 0], reference[order, 1], ".", color=SERIES[1], markersize=3,
                    label="true front")
        ax.scatter(result.f[:, 0], result.f[:, 1], s=30, color=SERIES[0], edgecolor="white", linewidth=1,
                   zorder=3, label="archive")
        ax.set_xlabel(labels[0], color=TEXT)
        ax.set_ylabel(labels[1], color=TEXT)
        ax.legend(frameon=False)
        _style(ax)
    elif m == 1:
        ax.plot(np.sort(result.f[:, 0]), "o", color=SERIES[0])
        ax.set_ylabel(labels[0], color=TEXT)
        _style(ax)
    else:
        _parallel(ax, result.f, reference, labels)
    ax.set_title(f"{problem.name}: final archive ({len(result.f)} points)", color=TEXT, fontsize=11)
    return fig


def plot_summary(problem: Problem, result: BatSearchResult, reference: np.ndarray | None,
                 igd_history: np.ndarray | None) -> Figure:
    """Front and IGD curve side by side (the IGD panel is left out when no curve is given)."""
    fig = Figure(figsize=(11.0 if igd_history is not None else 6.0, 4.8), layout="constrained")
    cols = 2 if igd_history is not None else 1
    m = result.f.shape[1]
    ax = fig.add_subplot(1, cols, 1, projection="3d" if m == 3 else None)
    plot_front(problem, result, reference, ax=ax, fig=fig)
    if igd_history is not None:
        ax2 = fig.add_subplot(1, 2, 2)
        ax2.plot(np.arange(1, len(igd_history) + 1), igd_history, color=SERIES[0], linewidth=2)
        ax2.set_yscale("log")
        ax2.set_xlabel("iteration", color=TEXT)
        ax2.set_ylabel("IGD (log scale)", color=TEXT)
        ax2.set_title("Inverted generational distance of the archive", color=TEXT, fontsize=11)
        _style(ax2)
    return fig


def save_figure(fig: Figure, path: str | Path, dpi: int = 120) -> Path:
    """Write ``fig`` to ``path`` (format from the extension); missing parent folders are created."""
    target = Path(path)
    target.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(target, dpi=dpi)
    return target


def save_problem_images(problem: Problem, result: BatSearchResult, directory: str | Path,
                        reference: np.ndarray | None = None, igd_history: np.ndarray | None = None) -> list[Path]:
    """Write ``<name>_Best.png``, ``<name>_AVG.png`` and ``<name>_front.png`` into ``directory``."""
    out = Path(directory)
    base = problem.name
    return [
        save_figure(plot_history(problem, result, "best"), out / f"{base}_Best.png"),
        save_figure(plot_history(problem, result, "avg"), out / f"{base}_AVG.png"),
        save_figure(plot_summary(problem, result, reference, igd_history), out / f"{base}_front.png"),
    ]
