"""Matplotlib drawings of worlds, trees, potential fields and paths.

The functions build `matplotlib.figure.Figure` objects directly instead of going
through pyplot, so they keep no global state (important inside Streamlit, which
reruns the script on every interaction) and never write files themselves.
"""

from __future__ import annotations

import numpy as np
from matplotlib.axes import Axes
from matplotlib.collections import LineCollection
from matplotlib.colors import LinearSegmentedColormap
from matplotlib.figure import Figure
from matplotlib.patches import Circle as CirclePatch
from matplotlib.patches import Rectangle
from matplotlib.ticker import MaxNLocator

from .apf import APFResult, PotentialField
from .birrt import BiRRTResult
from .geometry import World

# Colours: two categorical slots for the two trees, neutral inks for paths and
# obstacles, a single-hue blue ramp for potential magnitude and a red reserved for
# the "stuck" status marker (always paired with a legend label).
START_COLOUR = "#257de0"
GOAL_COLOUR = "#f47230"
INK = "#191919"
MUTED = "#666666"
OBSTACLE_FILL = "#b8b8b8"
OBSTACLE_EDGE = "#7a7a7a"
STUCK_COLOUR = "#dc3c3d"
POTENTIAL_CMAP = LinearSegmentedColormap.from_list(
    "potential", ["#cce3fd", "#84b9f3", "#338ced", "#1b64be", "#0e3d7e"]
)


def figure_size(world: World, width: float = 8.0) -> tuple[float, float]:
    """A figure size whose height follows the world's aspect ratio (room for title and legend)."""
    aspect = (world.ymax - world.ymin) / (world.xmax - world.xmin)
    return width, float(np.clip(0.8 * width * aspect + 1.4, 4.0, 12.0))


def new_axes(figsize: tuple[float, float] = (8.0, 7.8)) -> tuple[Figure, Axes]:
    fig = Figure(figsize=figsize, layout="constrained")
    return fig, fig.add_subplot()


def draw_world(ax: Axes, world: World) -> None:
    """Bounds, obstacles and an equal-aspect frame."""
    ax.add_patch(Rectangle((world.xmin, world.ymin), world.xmax - world.xmin, world.ymax - world.ymin,
                           fill=False, edgecolor=MUTED, linewidth=1.0, zorder=1))
    for c in world.obstacles:
        ax.add_patch(CirclePatch((c.x, c.y), c.r, facecolor=OBSTACLE_FILL, edgecolor=OBSTACLE_EDGE,
                                 linewidth=1.0, zorder=3))
    pad = 0.02 * max(world.xmax - world.xmin, world.ymax - world.ymin)
    ax.set_xlim(world.xmin - pad, world.xmax + pad)
    ax.set_ylim(world.ymin - pad, world.ymax + pad)
    ax.set_aspect("equal")
    ax.set_xlabel("x")
    ax.set_ylabel("y")
    ax.tick_params(colors=MUTED)
    for spine in ax.spines.values():
        spine.set_visible(False)


def _draw_endpoints(ax: Axes, start, goal) -> None:
    ax.plot(*start, "o", markersize=10, color=START_COLOUR, markeredgecolor="white", markeredgewidth=1.5,
            zorder=6, label="start")
    ax.plot(*goal, "*", markersize=16, color=GOAL_COLOUR, markeredgecolor="white", markeredgewidth=1.0,
            zorder=6, label="goal")


def _legend_below(ax: Axes) -> None:
    handles, labels = ax.get_legend_handles_labels()
    ax.legend(handles, labels, loc="upper center", bbox_to_anchor=(0.5, -0.1), ncol=min(len(labels), 6),
              frameon=False)


def plot_birrt(world: World, result: BiRRTResult, ax: Axes | None = None) -> Figure:
    """Both trees, the raw tree path and the (smoothed) path; works without a path too."""
    fig, ax = new_axes(figure_size(world)) if ax is None else (ax.figure, ax)
    draw_world(ax, world)
    for tree, colour, label in ((result.start_tree, START_COLOUR, "start tree"),
                                (result.goal_tree, GOAL_COLOUR, "goal tree")):
        segments = tree.edges()
        if len(segments):
            ax.add_collection(LineCollection(segments, colors=colour, linewidths=0.8, alpha=0.7,
                                             zorder=2, label=label))
    if result.success:
        if result.raw_path is not None and not np.array_equal(result.raw_path, result.path):
            ax.plot(*result.raw_path.T, "--", color=MUTED, linewidth=1.2, zorder=4, label="tree path")
        ax.plot(*result.path.T, "-", color=INK, linewidth=2.2, zorder=5, label="path")
        title = f"Bi-RRT: path length {result.length:.2f} after {result.iterations} iterations"
    else:
        title = f"Bi-RRT: no path after {result.iterations} iterations"
    _draw_endpoints(ax, result.start_tree.root, result.goal_tree.root)
    ax.set_title(title, loc="left", fontsize=11)
    _legend_below(ax)
    return fig


def plot_apf(potential_field: PotentialField, start, result: APFResult, ax: Axes | None = None) -> Figure:
    """The potential as filled contour bands (clipped so the repulsive peaks do not swamp it) plus the path."""
    fig, ax = new_axes(figure_size(potential_field.world, 9.0)) if ax is None else (ax.figure, ax)
    w = potential_field.world
    draw_world(ax, w)
    # Sample U on a fine lattice for display, independent of the planning grid.
    xs = np.linspace(w.xmin, w.xmax, 300)
    ys = np.linspace(w.ymin, w.ymax, 300)
    u = potential_field.potential(np.stack(np.meshgrid(xs, ys, indexing="ij"), axis=-1))
    # Clip at the largest attractive value in the world: above it only the unbounded
    # repulsive peaks remain, and showing them in full would wash out everything else.
    corners = np.array([[w.xmin, w.ymin], [w.xmin, w.ymax], [w.xmax, w.ymin], [w.xmax, w.ymax]])
    cap = float(np.max(potential_field.attractive(corners)))
    shown = np.minimum(np.where(np.isfinite(u), u, np.nan), cap)
    bands = ax.contourf(xs, ys, shown.T, levels=MaxNLocator(14).tick_values(0.0, cap), cmap=POTENTIAL_CMAP, zorder=0)
    fig.colorbar(bands, ax=ax, shrink=0.8, label="potential U (clipped at the attractive maximum)")

    ax.plot(*result.path.T, "-", color=GOAL_COLOUR, linewidth=2.2, zorder=5, label="path")
    if result.status != "reached":
        ax.plot(*result.path[-1], "X", markersize=12, color=STUCK_COLOUR, markeredgecolor="white",
                zorder=7, label="stuck" if result.status == "local_minimum" else "move limit")
    _draw_endpoints(ax, start, potential_field.goal)
    shape = potential_field.shape
    mode = "grid" if result.grid is not None else "continuous"
    ax.set_title(f"APF ({shape}, {mode}): {result.status.replace('_', ' ')} after {result.steps} moves",
                 loc="left", fontsize=11)
    _legend_below(ax)
    return fig
