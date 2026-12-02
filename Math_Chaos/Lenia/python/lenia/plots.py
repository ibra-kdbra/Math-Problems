"""Matplotlib figures for the model: kernel and growth profiles, the fields as 3D surfaces, statistics over
time, and 3D trajectories of statistics.

Everything takes an ``ax`` (or creates a figure) so the functions can be combined in notebooks. Matplotlib
is imported when a function is first used, so the rest of the package does not need it.
"""
from __future__ import annotations

import numpy as np

from .analysis import STATISTICS, Tracker
from .model import Automaton, Rule, kernel_patch
from .shapes import GROWTH_MAPS, shell

FIELDS = ("cells", "potential", "growth", "kernel")


def _plt():
    import matplotlib.pyplot as plt

    return plt


def field(automaton: Automaton, name: str) -> np.ndarray:
    """One of the world's fields as a 2D array: the cells A, the potential U = K * A, the growth G(U), or the
    kernel K laid out in the middle of a world-sized array."""
    if name == "cells":
        return automaton.state
    if name == "potential":
        return automaton.potential()
    if name == "growth":
        return automaton.growth()
    if name == "kernel":
        out = np.zeros(automaton.shape)
        patch = kernel_patch(automaton.rule)
        h, w = patch.shape
        top, left = (automaton.shape[0] - h) // 2, (automaton.shape[1] - w) // 2
        out[top:top + h, left:left + w] = patch
        return out
    raise ValueError(f"unknown field {name!r}; choose from {', '.join(FIELDS)}")


def plot_kernel(rule: Rule, ax=None):
    """The radial profile of the kernel, K_s(r) with r = |x| / R (the 3 x 3 patch for the Life kernel)."""
    ax = ax or _plt().subplots()[1]
    if rule.kernel == "life":
        ax.imshow(kernel_patch(rule), cmap="inferno")
        ax.set(title="kernel, 3 x 3 Moore neighbourhood", xticks=[0, 1, 2], yticks=[0, 1, 2])
        return ax
    r = np.linspace(0.0, 1.1, 600)
    ax.plot(r, shell(r, rule.peaks, rule.kernel), color="tab:orange")
    ax.set(xlabel="r = |x| / R", ylabel="K(r)", title=f"kernel, {rule.kernel}, peaks {list(rule.peaks)}")
    return ax


def plot_growth(rule: Rule, ax=None):
    """The growth map G(u) with a dashed line at mu."""
    ax = ax or _plt().subplots()[1]
    top = min(1.0, max(2 * rule.mu, rule.mu + 6 * rule.sigma))
    u = np.linspace(0.0, top, 600)
    ax.plot(u, GROWTH_MAPS[rule.growth](u, rule.mu, rule.sigma), color="tab:blue")
    ax.axvline(rule.mu, color="grey", lw=0.8, ls="--")
    ax.axhline(0.0, color="grey", lw=0.5)
    ax.set(xlabel="potential u", ylabel="G(u)", title=f"growth, {rule.growth}, mu {rule.mu:g}, sigma {rule.sigma:g}")
    return ax


def plot_surface(values: np.ndarray, ax=None, *, title: str = "", cmap: str = "inferno", max_cells: int = 96,
                 elev: float = 48.0, azim: float = -58.0):
    """A field as a 3D surface: height and colour are the value. Large fields are subsampled to at most
    ``max_cells`` points per side. Pass an axes made with ``projection="3d"`` or leave ax empty."""
    if ax is None:
        ax = _plt().figure(figsize=(6, 5)).add_subplot(projection="3d")
    stride = max(1, int(np.ceil(max(values.shape) / max_cells)))
    z = values[::stride, ::stride]
    y, x = np.mgrid[0:z.shape[0], 0:z.shape[1]] * stride
    ax.plot_surface(x, y, z, cmap=cmap, linewidth=0, antialiased=True, rstride=1, cstride=1)
    ax.view_init(elev=elev, azim=azim)
    ax.set_zlim(min(0.0, float(z.min())), max(1e-9, float(z.max())))
    ax.set(title=title, xlabel="column", ylabel="row")
    ax.invert_yaxis()
    return ax


def plot_statistics(tracker: Tracker, names=("mass", "speed", "gyration", "area"), axes=None):
    """One panel per statistic against time."""
    plt = _plt()
    for name in names:
        if name not in STATISTICS:
            raise ValueError(f"unknown statistic {name!r}; choose from {', '.join(STATISTICS)}")
    if axes is None:
        _, axes = plt.subplots(len(names), 1, figsize=(7, 1.9 * len(names)), sharex=True, squeeze=False)
        axes = axes[:, 0]
    time = tracker.column("time")
    for ax, name in zip(axes, names):
        label, unit, _ = STATISTICS[name]
        values = tracker.column(name)
        ax.plot(time[1:] if name in _RATES else time, values[1:] if name in _RATES else values, lw=1.4)
        ax.set_ylabel(f"{label}\n[{unit}]" if unit else label, fontsize=8)
        ax.grid(alpha=0.3)
    axes[-1].set_xlabel("time")
    return axes


_RATES = {"growth", "speed", "heading", "angular_speed", "rotation"}  # undefined at the first sample


def plot_trajectory(tracker: Tracker, axes=("mass", "speed", "gyration"), ax=None, *, cmap: str = "viridis",
                    elev: float = 24.0, azim: float = -55.0):
    """The path of three statistics through the 3D space they span, coloured by time (a phase portrait:
    a creature on a steady orbit traces a closed curve)."""
    from mpl_toolkits.mplot3d.art3d import Line3DCollection

    if len(axes) != 3:
        raise ValueError("a trajectory needs exactly three statistics")
    for name in axes:
        if name not in STATISTICS:
            raise ValueError(f"unknown statistic {name!r}; choose from {', '.join(STATISTICS)}")
    if ax is None:
        ax = _plt().figure(figsize=(6, 5)).add_subplot(projection="3d")
    skip = 1 if any(a in _RATES for a in axes) else 0
    data = np.column_stack([tracker.column(a)[skip:] for a in axes])
    if len(data) < 2:
        raise ValueError("record at least two samples")
    segments = np.stack([data[:-1], data[1:]], axis=1)
    colours = _plt().get_cmap(cmap)(np.linspace(0, 1, len(segments)))
    ax.add_collection3d(Line3DCollection(segments, colors=colours, linewidths=1.6))
    lo, hi = data.min(axis=0), data.max(axis=0)
    pad = np.maximum(hi - lo, 1e-9) * 0.05
    ax.set_xlim(lo[0] - pad[0], hi[0] + pad[0])
    ax.set_ylim(lo[1] - pad[1], hi[1] + pad[1])
    ax.set_zlim(lo[2] - pad[2], hi[2] + pad[2])
    ax.set_xlabel(STATISTICS[axes[0]][0])
    ax.set_ylabel(STATISTICS[axes[1]][0])
    ax.set_zlabel(STATISTICS[axes[2]][0])
    ax.view_init(elev=elev, azim=azim)
    return ax


def plot_beta_cube(creatures, ax=None, *, highlight: str | None = None):
    """Catalogue creatures as points in the cube of the first three ring peaks (missing peaks count as 0),
    coloured by kind: a map of which kernels the catalogue covers."""
    if ax is None:
        ax = _plt().figure(figsize=(5.5, 5)).add_subplot(projection="3d")
    kinds = sorted({c.kind for c in creatures})
    cmap = _plt().get_cmap("tab10")
    for index, kind in enumerate(kinds):
        pts = np.array([(list(c.rule.peaks) + [0, 0, 0])[:3] for c in creatures if c.kind == kind])
        ax.scatter(pts[:, 0], pts[:, 1], pts[:, 2], color=cmap(index), label=kind, s=26, depthshade=True)
    if highlight:
        c = next(c for c in creatures if c.id == highlight)
        b = (list(c.rule.peaks) + [0, 0, 0])[:3]
        ax.scatter(*b, s=160, facecolors="none", edgecolors="black")
    ax.set(xlabel="ring 1", ylabel="ring 2", zlabel="ring 3", xlim=(0, 1.05), ylim=(0, 1.05), zlim=(0, 1.05))
    ax.legend(loc="upper left", fontsize=7)
    return ax


def save_overview(automaton: Automaton, tracker: Tracker, path: str, *, cmap: str = "inferno") -> None:
    """A single PNG: the world, its potential and growth as surfaces, the statistics and a trajectory."""
    plt = _plt()
    fig = plt.figure(figsize=(13, 7.5))
    grid = fig.add_gridspec(2, 3)
    image = fig.add_subplot(grid[0, 0])
    image.imshow(automaton.state, cmap=cmap, vmin=0, vmax=1)
    image.set_axis_off()
    image.set_title(f"cells, step {automaton.steps}")
    plot_surface(field(automaton, "potential"), fig.add_subplot(grid[0, 1], projection="3d"), title="potential U",
                 cmap=cmap)
    plot_surface(field(automaton, "growth"), fig.add_subplot(grid[0, 2], projection="3d"), title="growth G(U)",
                 cmap="coolwarm")
    stats = fig.add_subplot(grid[1, 0])
    stats.plot(tracker.column("time"), tracker.column("mass"))
    stats.set(xlabel="time", ylabel="mass", title="mass")
    plot_trajectory(tracker, ax=fig.add_subplot(grid[1, 1], projection="3d"))
    plot_kernel(automaton.rule, fig.add_subplot(grid[1, 2]))
    fig.tight_layout()
    fig.savefig(path, dpi=110)
    plt.close(fig)
