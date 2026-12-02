"""Matplotlib drawings of worlds, trees, potential fields and paths, in 2-D and 3-D, and GIF animations.

The functions build `matplotlib.figure.Figure` objects directly instead of going
through pyplot, so they keep no global state (important inside Streamlit, which
reruns the script on every interaction).  Pass `fig=` to draw into a figure that
you created (the command-line tools use a pyplot figure so that `--show` works).
Files are written only by `save_animation`, which the command line calls on request.
"""

from __future__ import annotations

from collections.abc import Callable, Sequence
from pathlib import Path
from typing import Any

import numpy as np
from matplotlib.animation import FuncAnimation, PillowWriter
from matplotlib.axes import Axes
from matplotlib.collections import LineCollection
from matplotlib.colors import LinearSegmentedColormap
from matplotlib.figure import Figure
from matplotlib.patches import Circle as CirclePatch
from matplotlib.patches import Rectangle
from matplotlib.ticker import MaxNLocator
from mpl_toolkits.mplot3d.art3d import Line3DCollection

from .apf import APFResult, PotentialField
from .birrt import BiRRTResult
from .geometry import AnyWorld, World, World3D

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
GRID = "#e7e7e7"
POTENTIAL_CMAP = LinearSegmentedColormap.from_list(
    "potential", ["#cce3fd", "#84b9f3", "#338ced", "#1b64be", "#0e3d7e"]
)

#: Default camera of the 3-D plots: elevation and azimuth in degrees.
DEFAULT_VIEW = (24.0, -58.0)


def figure_size(world: AnyWorld, width: float = 8.0, *, profile: bool = False) -> tuple[float, float]:
    """A figure size for `world` (room for title and legend).

    The figure is wider when a side panel is added: the potential profile in 2-D, and in 3-D
    the projection panels (which always accompany the 3-D view).
    """
    side = 4.5 if (profile or world.dim == 3) else 0.0
    if world.dim == 3:
        return (width + side, 0.8 * width + 1.4)
    aspect = (world.ymax - world.ymin) / (world.xmax - world.xmin)
    return (width + side, float(np.clip(0.8 * width * aspect + 1.4, 4.0, 12.0)))


def new_figure(figsize: tuple[float, float] = (8.0, 7.8)) -> Figure:
    return Figure(figsize=figsize, layout="constrained")


# -- 2-D ---------------------------------------------------------------------------------------


def draw_world(ax: Axes, world: World) -> None:
    """Bounds, obstacles and an equal-aspect frame (2-D)."""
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


# -- 3-D ---------------------------------------------------------------------------------------

_UNIT_SPHERE: tuple[np.ndarray, np.ndarray, np.ndarray] | None = None


def _unit_sphere(n_u: int = 28, n_v: int = 16) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    global _UNIT_SPHERE
    if _UNIT_SPHERE is None:
        u = np.linspace(0.0, 2.0 * np.pi, n_u)
        v = np.linspace(0.0, np.pi, n_v)
        _UNIT_SPHERE = (np.outer(np.cos(u), np.sin(v)), np.outer(np.sin(u), np.sin(v)),
                        np.outer(np.ones_like(u), np.cos(v)))
    return _UNIT_SPHERE


def box_edges(lower: np.ndarray, upper: np.ndarray) -> np.ndarray:
    """The 12 edges of an axis-aligned box as segments, shape (12, 2, 3)."""
    corners = np.array([[x, y, z] for x in (lower[0], upper[0]) for y in (lower[1], upper[1])
                        for z in (lower[2], upper[2])])
    pairs = [(i, j) for i in range(8) for j in range(i + 1, 8) if np.count_nonzero(corners[i] != corners[j]) == 1]
    return np.array([[corners[i], corners[j]] for i, j in pairs])


def draw_world_3d(ax: Any, world: World3D, view: Sequence[float] = DEFAULT_VIEW) -> None:
    """Bounding box, translucent spheres and an equal-aspect 3-D frame."""
    ax.add_collection3d(Line3DCollection(box_edges(world.lower, world.upper), colors=MUTED, linewidths=0.8,
                                         zorder=1))
    ux, uy, uz = _unit_sphere()
    for c in world.obstacles:
        ax.plot_surface(c.x + c.r * ux, c.y + c.r * uy, c.z + c.r * uz, color=OBSTACLE_FILL, alpha=0.45,
                        linewidth=0, antialiased=True, shade=True, zorder=2)
    for setter, lo, hi in zip((ax.set_xlim, ax.set_ylim, ax.set_zlim), world.lower, world.upper, strict=True):
        setter(lo, hi)
    ax.set_box_aspect(tuple(world.upper - world.lower))
    ax.set_xlabel("x")
    ax.set_ylabel("y")
    ax.set_zlabel("z")
    ax.tick_params(colors=MUTED)
    ax.view_init(elev=view[0], azim=view[1])


def _world_axes(fig: Figure, world: AnyWorld, view: Sequence[float], spec: Any = 111) -> Any:
    """A subplot of `fig` drawn with the world (2-D or 3-D)."""
    if world.dim == 3:
        ax = fig.add_subplot(spec, projection="3d", computed_zorder=False)
        draw_world_3d(ax, world, view)  # type: ignore[arg-type]
    else:
        ax = fig.add_subplot(spec)
        draw_world(ax, world)  # type: ignore[arg-type]
    return ax


def _project(points: np.ndarray, cols: tuple[int, int] | None) -> np.ndarray:
    """The coordinates `cols` of an array of points (all coordinates when `cols` is None)."""
    return points if cols is None else points[..., list(cols)]


def _plot_path(ax: Any, path: np.ndarray, *args: Any, cols: tuple[int, int] | None = None, **kwargs: Any) -> Any:
    """Line through the rows of `path` in 2-D or 3-D (or its projection on `cols`)."""
    return ax.plot(*_project(np.asarray(path), cols).T, *args, **kwargs)


PROJECTIONS = (((0, 1), "top view (x, y)"), ((0, 2), "side view (x, z)"))


def _projection_axes(fig: Figure, world: World3D, spec: Any, cols: tuple[int, int], title: str) -> Axes:
    """A 2-D panel with the shadows of the spheres on the plane of two axes."""
    ax = fig.add_subplot(spec)
    lo, hi = world.lower[list(cols)], world.upper[list(cols)]
    ax.add_patch(Rectangle(lo, *(hi - lo), fill=False, edgecolor=MUTED, linewidth=1.0, zorder=1))
    for c in world.obstacles:
        centre = np.asarray(c.centre)[list(cols)]
        ax.add_patch(CirclePatch(centre, c.r, facecolor=OBSTACLE_FILL, edgecolor=OBSTACLE_EDGE, linewidth=0.8,
                                 alpha=0.45, zorder=3))
    pad = 0.03 * float(np.max(hi - lo))
    ax.set_xlim(lo[0] - pad, hi[0] + pad)
    ax.set_ylim(lo[1] - pad, hi[1] + pad)
    ax.set_aspect("equal")
    ax.set_xlabel("xyz"[cols[0]])
    ax.set_ylabel("xyz"[cols[1]])
    ax.set_title(title, loc="left", fontsize=9)
    ax.tick_params(colors=MUTED, labelsize=8)
    for spine in ax.spines.values():
        spine.set_visible(False)
    return ax


def _draw_endpoints(ax: Any, start: Sequence[float], goal: Sequence[float],
                    cols: tuple[int, int] | None = None, size: float = 1.0) -> None:
    ax.plot(*_project(np.asarray(start, dtype=float), cols), "o", markersize=10 * size, color=START_COLOUR,
            markeredgecolor="white", markeredgewidth=1.5, zorder=6, label="start")
    ax.plot(*_project(np.asarray(goal, dtype=float), cols), "*", markersize=16 * size, color=GOAL_COLOUR,
            markeredgecolor="white", markeredgewidth=1.0, zorder=6, label="goal")


def _legend_below(ax: Any) -> None:
    handles, labels = ax.get_legend_handles_labels()
    three_d = hasattr(ax, "get_zlim")
    ax.legend(handles, labels, loc="upper center", bbox_to_anchor=(0.5, 0.02 if three_d else -0.1),
              ncol=min(len(labels), 6), frameon=False)


def _tree_collection(ax: Any, dim: int, segments: np.ndarray, colour: str, label: str) -> Any:
    cls = Line3DCollection if dim == 3 else LineCollection
    collection = cls(segments, colors=colour, linewidths=0.8, alpha=0.7, zorder=2, label=label)
    if dim == 3:
        ax.add_collection3d(collection)
    else:
        ax.add_collection(collection)
    return collection


def plot_birrt(
    world: AnyWorld,
    result: BiRRTResult,
    fig: Figure | None = None,
    *,
    upto: int | None = None,
    view: Sequence[float] = DEFAULT_VIEW,
) -> Figure:
    """Both trees, the raw tree path and the (smoothed) path; works without a path too.

    With `upto`, the trees are shown as they were after that many iterations (the path is
    drawn only once the iterations are complete).
    """
    fig = new_figure(figure_size(world)) if fig is None else fig
    spec = fig.add_gridspec(2, 2, width_ratios=[2.2, 1.0]) if world.dim == 3 else None
    ax = _world_axes(fig, world, view, spec[:, 0] if spec is not None else 111)
    finished = upto is None or upto >= result.iterations
    _birrt_layers(ax, world, result, upto)
    if result.success and finished:
        title = f"Bi-RRT: path length {result.length:.2f} after {result.iterations} iterations"
    elif result.success or not finished:
        title = f"Bi-RRT: iteration {upto} of {result.iterations}"
    else:
        title = f"Bi-RRT: no path after {result.iterations} iterations"
    ax.set_title(title, loc="left", fontsize=11)
    _legend_below(ax)
    if spec is not None:
        for row, (cols, name) in enumerate(PROJECTIONS):
            small = _projection_axes(fig, world, spec[row, 1], cols, name)  # type: ignore[arg-type]
            _birrt_layers(small, world, result, upto, cols=cols, size=0.6)
    return fig


def _birrt_layers(ax: Any, world: AnyWorld, result: BiRRTResult, upto: int | None,
                  cols: tuple[int, int] | None = None, size: float = 1.0) -> None:
    """Trees, paths and end points on a 2-D/3-D axes, or projected on the coordinates `cols`."""
    dim = 2 if cols is not None else world.dim
    for tree, colour, label in ((result.start_tree, START_COLOUR, "start tree"),
                                (result.goal_tree, GOAL_COLOUR, "goal tree")):
        segments = tree.edges(upto)
        if len(segments):
            _tree_collection(ax, dim, _project(segments, cols), colour, label)
    if result.success and (upto is None or upto >= result.iterations):
        if result.raw_path is not None and not np.array_equal(result.raw_path, result.path):
            _plot_path(ax, result.raw_path, "--", cols=cols, color=MUTED, linewidth=1.2 * size, zorder=4,
                       label="tree path")
        _plot_path(ax, result.path, "-", cols=cols, color=INK, linewidth=2.2 * size, zorder=5, label="path")
    _draw_endpoints(ax, result.start_tree.root, result.goal_tree.root, cols, size)


def _potential_contours(ax: Axes, fig: Figure, potential_field: PotentialField, resolution: int = 300) -> None:
    """Filled contour bands of the 2-D potential, clipped so the repulsive peaks do not swamp it."""
    w = potential_field.world
    # Sample U on a fine lattice for display, independent of the planning grid.
    xs = np.linspace(w.lower[0], w.upper[0], resolution)
    ys = np.linspace(w.lower[1], w.upper[1], resolution)
    u = potential_field.potential(np.stack(np.meshgrid(xs, ys, indexing="ij"), axis=-1))
    # Clip at the largest attractive value in the world: above it only the unbounded
    # repulsive peaks remain, and showing them in full would wash out everything else.
    corners = np.array([[x, y] for x in (w.lower[0], w.upper[0]) for y in (w.lower[1], w.upper[1])])
    cap = float(np.max(potential_field.attractive(corners)))
    shown = np.minimum(np.where(np.isfinite(u), u, np.nan), cap)
    bands = ax.contourf(xs, ys, shown.T, levels=MaxNLocator(14).tick_values(0.0, cap), cmap=POTENTIAL_CMAP,
                        zorder=0)
    fig.colorbar(bands, ax=ax, shrink=0.8, label="potential U (clipped at the attractive maximum)")


def _profile_axes(fig: Figure, result: APFResult, upto: int | None, spec: Any) -> None:
    """U at every visited point against the move number."""
    ax = fig.add_subplot(spec)
    energies = result.potential
    if energies is None or len(energies) == 0:
        return
    last = len(energies) if upto is None else min(len(energies), upto + 1)
    values = np.asarray(energies[:last], dtype=float)
    ax.plot(np.arange(last), values, color=GOAL_COLOUR, linewidth=2.0)
    if np.all(values[np.isfinite(values)] > 0):
        ax.set_yscale("log")
    if result.status != "reached" and last == len(energies):
        ax.plot(last - 1, values[-1], "X", color=STUCK_COLOUR, markersize=10, markeredgecolor="white")
    ax.set_xlabel("move")
    ax.set_ylabel("potential U at the robot")
    ax.set_title("Potential along the path", loc="left", fontsize=11)
    ax.grid(True, color=GRID, linewidth=0.8)
    ax.tick_params(colors=MUTED)
    for side in ("top", "right"):
        ax.spines[side].set_visible(False)


def plot_apf(
    potential_field: PotentialField,
    start: Sequence[float],
    result: APFResult,
    fig: Figure | None = None,
    *,
    upto: int | None = None,
    profile: bool = True,
    view: Sequence[float] = DEFAULT_VIEW,
    contour_resolution: int = 300,
) -> Figure:
    """The world with the path, plus the potential U along the path.

    In 2-D the map shows the potential as filled contour bands (clipped so that the
    repulsive peaks do not swamp it).  `upto` draws only the first moves of the path.
    """
    world = potential_field.world
    if fig is None:
        fig = new_figure(figure_size(world, 9.0 if world.dim == 2 else 8.0, profile=profile))
    rows = 3 if world.dim == 3 and profile else 2 if world.dim == 3 else 1
    spec = fig.add_gridspec(rows, 2, width_ratios=[2.2, 1.0]) if (profile or world.dim == 3) else None
    ax = _world_axes(fig, world, view, spec[:, 0] if spec is not None else 111)
    if world.dim == 2:
        _potential_contours(ax, fig, potential_field, contour_resolution)
    _apf_layers(ax, potential_field, start, result, upto, 2.2, 1.0)
    mode = "grid" if result.grid is not None else "continuous"
    ax.set_title(f"APF ({potential_field.shape}, {mode}): {result.status.replace('_', ' ')} after "
                 f"{result.steps} moves", loc="left", fontsize=11)
    _legend_below(ax)
    if spec is not None:
        if world.dim == 3:
            for row, (cols, name) in enumerate(PROJECTIONS):
                small = _projection_axes(fig, world, spec[row, 1], cols, name)  # type: ignore[arg-type]
                _apf_layers(small, potential_field, start, result, upto, 1.4, 0.6, cols=cols)
        if profile:
            _profile_axes(fig, result, upto, spec[rows - 1, 1])
    return fig


def _apf_layers(ax: Any, potential_field: PotentialField, start: Sequence[float], result: APFResult,
                upto: int | None, line_width: float, size: float, cols: tuple[int, int] | None = None) -> None:
    """The (partial) path, the stuck marker and the end points on `ax` (optionally projected)."""
    path = result.path if upto is None else result.path[: upto + 1]
    complete = upto is None or upto >= len(result.path) - 1
    colour = GOAL_COLOUR if potential_field.world.dim == 2 else INK
    _plot_path(ax, path, "-", cols=cols, color=colour, linewidth=line_width, zorder=5, label="path")
    if result.status != "reached" and complete:
        ax.plot(*_project(np.asarray(path[-1]), cols), "X", markersize=12 * size, color=STUCK_COLOUR,
                markeredgecolor="white", zorder=7,
                label="stuck" if result.status == "local_minimum" else "move limit")
    _draw_endpoints(ax, start, potential_field.goal, cols, size)


# -- animations --------------------------------------------------------------------------------


def frame_counts(total: int, frames: int) -> list[int]:
    """`frames` increasing counts in 0..total (always ending at `total`), for animations."""
    frames = max(2, min(frames, total + 1))
    return sorted({round(v) for v in np.linspace(0, total, frames)})


def save_animation(
    path: str | Path,
    make_frame: Callable[[Figure, int], None],
    n_frames: int,
    figsize: tuple[float, float],
    fps: int = 15,
    dpi: int = 80,
    hold: int = 8,
) -> None:
    """Write a GIF: frame i is drawn by `make_frame(fig, i)` on a fresh figure.

    The last frame is repeated `hold` times so that the result stays visible.  Missing
    parent folders are created.
    """
    target = Path(path)
    target.parent.mkdir(parents=True, exist_ok=True)
    fig = Figure(figsize=figsize, dpi=dpi, layout="constrained")
    total = n_frames + hold

    def update(i: int) -> list[Any]:
        fig.clear()
        make_frame(fig, min(i, n_frames - 1))
        return []

    FuncAnimation(fig, update, frames=total, blit=False).save(target, writer=PillowWriter(fps=fps))


def animate_birrt(world: AnyWorld, result: BiRRTResult, path: str | Path, *, frames: int = 40,
                  fps: int = 15, view: Sequence[float] = DEFAULT_VIEW, spin: bool = True) -> None:
    """GIF of the two trees growing; in 3-D the camera turns slowly when `spin` is true."""
    steps = frame_counts(result.iterations, frames)

    def draw(fig: Figure, i: int) -> None:
        azim = view[1] + (90.0 * i / max(1, len(steps) - 1) if spin and world.dim == 3 else 0.0)
        plot_birrt(world, result, fig, upto=steps[i], view=(view[0], azim))

    save_animation(path, draw, len(steps), figure_size(world, 6.5), fps=fps)


def animate_apf(potential_field: PotentialField, start: Sequence[float], result: APFResult, path: str | Path, *,
                frames: int = 40, fps: int = 15, view: Sequence[float] = DEFAULT_VIEW, spin: bool = True) -> None:
    """GIF of the robot descending the potential, with the potential profile growing beside it."""
    world = potential_field.world
    steps = frame_counts(len(result.path) - 1, frames)

    def draw(fig: Figure, i: int) -> None:
        azim = view[1] + (90.0 * i / max(1, len(steps) - 1) if spin and world.dim == 3 else 0.0)
        plot_apf(potential_field, start, result, fig, upto=steps[i], view=(view[0], azim),
                 contour_resolution=110)

    save_animation(path, draw, len(steps), figure_size(world, 6.5, profile=True), fps=fps)
