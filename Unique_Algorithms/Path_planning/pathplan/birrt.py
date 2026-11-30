"""Bidirectional rapidly-exploring random trees in the RRT-Connect style.

Reference: J. J. Kuffner and S. M. LaValle, "RRT-Connect: An efficient approach to
single-query path planning", Proc. IEEE ICRA 2000, pp. 995-1001.

One tree is rooted at the start and one at the goal.  In every iteration the active
tree takes one EXTEND step towards a random sample; if that adds a node q_new, the
other tree runs CONNECT, i.e. repeats EXTEND towards q_new until it is blocked or
reaches q_new exactly.  Reaching it joins the trees with collision-free edges and the
path is read off by walking parent links back to both roots.  The trees then swap
roles, so both grow towards each other.
"""

from __future__ import annotations

import enum
import math
from dataclasses import dataclass

import numpy as np

from .geometry import Point, World, path_length


class Tree:
    """A tree of 2-D points stored in a growable array with parent indices."""

    def __init__(self, root: Point, capacity: int = 256) -> None:
        self._points = np.empty((max(capacity, 1), 2))
        self._points[0] = root
        self.parent: list[int] = [-1]

    def __len__(self) -> int:
        return len(self.parent)

    @property
    def points(self) -> np.ndarray:
        """The node coordinates, shape (len(self), 2); index 0 is the root."""
        return self._points[: len(self.parent)]

    @property
    def root(self) -> np.ndarray:
        return self._points[0]

    def add(self, point: Point, parent: int) -> int:
        n = len(self.parent)
        if n == len(self._points):  # double the storage when full
            self._points = np.concatenate([self._points, np.empty_like(self._points)])
        self._points[n] = point
        self.parent.append(parent)
        return n

    def nearest(self, q: Point) -> int:
        """Index of the node closest to q (brute force; fine for a few thousand nodes)."""
        offsets = self.points - np.asarray(q, dtype=float)
        return int(np.argmin(np.einsum("ij,ij->i", offsets, offsets)))

    def branch(self, index: int) -> np.ndarray:
        """Points on the tree path from the root to node `index`, root first."""
        chain = []
        while index != -1:
            chain.append(index)
            index = self.parent[index]
        return self._points[chain[::-1]].copy()

    def edges(self) -> np.ndarray:
        """All edges as an array of segments, shape (len(self) - 1, 2, 2)."""
        child = np.arange(1, len(self))
        parent = np.asarray(self.parent[1:], dtype=int)
        return np.stack([self._points[parent], self._points[child]], axis=1)


class Step(enum.Enum):
    TRAPPED = "trapped"  # the edge towards the target would collide
    ADVANCED = "advanced"  # moved one step towards the target
    REACHED = "reached"  # the target itself is now in the tree


def steer(q_from: Point, q_to: Point, step: float) -> tuple[np.ndarray, bool]:
    """Move from q_from towards q_to by at most `step`.

    Returns the new point and whether it is q_to itself.  The heading comes from
    atan2(dy, dx), which is defined in every direction (including dx = 0).
    """
    q_from = np.asarray(q_from, dtype=float)
    q_to = np.asarray(q_to, dtype=float)
    dx, dy = q_to - q_from
    if math.hypot(dx, dy) <= step:
        return q_to.copy(), True
    heading = math.atan2(dy, dx)
    return q_from + step * np.array([math.cos(heading), math.sin(heading)]), False


def extend(tree: Tree, target: Point, world: World, step: float) -> tuple[Step, int]:
    """One EXTEND step of `tree` towards `target`; returns the outcome and the node index."""
    i_near = tree.nearest(target)
    q_near = tree.points[i_near]
    q_new, at_target = steer(q_near, target, step)
    if at_target and np.array_equal(q_new, q_near):
        return Step.REACHED, i_near  # the target is already a node
    if not world.segment_free(q_near, q_new):
        return Step.TRAPPED, -1
    i_new = tree.add(q_new, i_near)
    return (Step.REACHED if at_target else Step.ADVANCED), i_new


def connect(tree: Tree, target: Point, world: World, step: float) -> tuple[Step, int]:
    """CONNECT: extend greedily until blocked or at `target`.

    Each ADVANCED step leaves a node exactly `step` closer to the target than the
    previous nearest node, so the loop ends after at most ceil(distance / step) steps.
    """
    while True:
        outcome, index = extend(tree, target, world, step)
        if outcome is not Step.ADVANCED:
            return outcome, index


def shortcut(path: np.ndarray, world: World) -> np.ndarray:
    """Greedy shortcut smoothing.

    From each kept vertex jump to the farthest later vertex that is visible along a
    collision-free straight segment.  Consecutive vertices of a valid path are always
    visible, so the result is valid, keeps both end points and is never longer.
    """
    path = np.asarray(path, dtype=float)
    kept = [0]
    i = 0
    while i < len(path) - 1:
        j = len(path) - 1
        while j > i + 1 and not world.segment_free(path[i], path[j]):
            j -= 1
        kept.append(j)
        i = j
    return path[kept].copy()


@dataclass
class BiRRTResult:
    """Outcome of `plan_birrt`.

    `path` runs from start to goal (smoothed when smoothing was requested) and
    `raw_path` is the unsmoothed tree path; both are None when no path was found.
    The two trees are returned in either case so they can be drawn.
    """

    success: bool
    path: np.ndarray | None
    raw_path: np.ndarray | None
    start_tree: Tree
    goal_tree: Tree
    iterations: int
    message: str

    @property
    def length(self) -> float:
        return path_length(self.path) if self.path is not None else math.inf


def _check_endpoint(world: World, name: str, p: Point) -> np.ndarray:
    p = np.asarray(p, dtype=float).reshape(2)
    if not world.in_bounds(p):
        raise ValueError(f"{name} ({p[0]:g}, {p[1]:g}) lies outside the world")
    if not world.point_free(p):
        raise ValueError(f"{name} ({p[0]:g}, {p[1]:g}) lies inside an obstacle")
    return p


def plan_birrt(
    world: World,
    start: Point,
    goal: Point,
    *,
    step: float = 1.0,
    max_iter: int = 1000,
    goal_bias: float = 0.05,
    seed: int | np.random.Generator | None = None,
    smooth: bool = True,
) -> BiRRTResult:
    """Plan a path with bidirectional RRT (RRT-Connect).

    step       largest edge length added by one EXTEND (world units)
    max_iter   number of sample-extend-connect iterations before giving up
    goal_bias  probability that a sample is the other tree's root instead of a
               uniform point of the world
    seed       seed or numpy Generator; equal seeds give identical results
    smooth     apply greedy shortcut smoothing to the found path

    Raises ValueError if start or goal is not a free point of the world or a
    parameter is out of range.
    """
    if not step > 0:
        raise ValueError("step must be positive")
    if not 0.0 <= goal_bias <= 1.0:
        raise ValueError("goal_bias must lie in [0, 1]")
    if max_iter < 0:
        raise ValueError("max_iter must be non-negative")
    start = _check_endpoint(world, "start", start)
    goal = _check_endpoint(world, "goal", goal)
    rng = seed if isinstance(seed, np.random.Generator) else np.random.default_rng(seed)

    trees = (Tree(start), Tree(goal))
    if np.array_equal(start, goal):
        path = np.array([start, goal])
        return BiRRTResult(True, path, path.copy(), *trees, 0, "Start and goal coincide.")

    active, other = 0, 1  # indices into `trees`; 0 grows from the start
    for iteration in range(1, max_iter + 1):
        if rng.random() < goal_bias:
            sample = trees[other].root
        else:
            sample = rng.uniform(world.lower, world.upper)

        outcome, i_new = extend(trees[active], sample, world, step)
        if outcome is not Step.TRAPPED:
            q_new = trees[active].points[i_new]
            joined, i_meet = connect(trees[other], q_new, world, step)
            if joined is Step.REACHED:
                # trees[other] now holds q_new as node i_meet: splice the two branches.
                head = trees[active].branch(i_new)
                tail = trees[other].branch(i_meet)[::-1]
                raw = np.concatenate([head, tail[1:]])
                if active == 1:  # the active tree was the goal tree
                    raw = raw[::-1].copy()
                path = shortcut(raw, world) if smooth else raw.copy()
                message = (
                    f"Path found after {iteration} iterations: {len(path)} waypoints, "
                    f"length {path_length(path):.2f}."
                )
                return BiRRTResult(True, path, raw, *trees, iteration, message)
        active, other = other, active

    message = (
        f"No path found after {max_iter} iterations "
        f"({len(trees[0]) + len(trees[1])} tree nodes); try more iterations or a larger step."
    )
    return BiRRTResult(False, None, None, *trees, max_iter, message)
