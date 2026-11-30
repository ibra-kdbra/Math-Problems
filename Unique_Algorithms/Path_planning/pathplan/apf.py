"""Artificial potential field planning.

Reference: O. Khatib, "Real-time obstacle avoidance for manipulators and mobile
robots", International Journal of Robotics Research 5(1), 1986, pp. 90-98.
The attractive shapes follow H. Choset et al., "Principles of Robot Motion", MIT
Press 2005, chapter 4.

The robot descends the total potential

    U(q) = U_att(q) + sum_i U_rep,i(q)

from the start.  With rho = |q - q_goal| the attractive part is one of

    conical      U_att = k_att * rho
    paraboloid   U_att = 1/2 * k_att * rho^2
    combined     U_att = 1/2 * k_att * rho^2                        if rho <= d*
                 U_att = k_att * d* * rho - 1/2 * k_att * d*^2       otherwise

(the combined shape is quadratic near the goal and conical far away, with a
continuous gradient at rho = d*).  For a disc obstacle with centre c_i and radius r_i
let s_i = |q - c_i| - r_i be the distance to its surface; with influence radius rho_0

    U_rep,i = 1/2 * k_rep * (1/s_i - 1/rho_0)^2    if 0 < s_i <= rho_0
    U_rep,i = 0                                     if s_i > rho_0
    U_rep,i = +inf                                  inside the obstacle.

Two descent schemes are offered:

grid        the world is sampled on a lattice with spacing h; the robot moves to the
            8-neighbour with the lowest potential, and is stuck when no neighbour is
            lower (a local minimum of the sampled field).
continuous  normalised gradient steps q <- q - step * grad U / |grad U| with
            step halving until U decreases; the robot is stuck when even a tiny step
            cannot lower U or when it stops making headway.

In both schemes every move strictly lowers U, so the robot can never cycle, and a
move cap bounds the run.  The robot arrives when the goal is one move away along a
free segment; it then steps onto the goal and stops.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field

import numpy as np

from .geometry import Point, World, path_length

SHAPES = ("conical", "paraboloid", "combined")
_SHAPE_NAMES = {
    "c": "conical",
    "cone": "conical",
    "conical": "conical",
    "p": "paraboloid",
    "parabolic": "paraboloid",
    "paraboloid": "paraboloid",
    "quadratic": "paraboloid",
    "combined": "combined",
}

MODES = ("grid", "continuous")

REACHED = "reached"
LOCAL_MINIMUM = "local_minimum"
MAX_STEPS = "max_steps"


def normalise_shape(name: str) -> str:
    """Map a user-facing name ('c', 'Conical', 'p', 'Paraboloid', ...) to a shape in SHAPES."""
    key = str(name).strip().lower()
    if key not in _SHAPE_NAMES:
        raise ValueError(f"unknown attractive potential {name!r}; use one of {', '.join(SHAPES)}")
    return _SHAPE_NAMES[key]


@dataclass(frozen=True)
class PotentialField:
    """Attractive plus repulsive potential over a world with circular obstacles."""

    world: World
    goal: tuple[float, float]
    shape: str = "conical"
    k_att: float = 1.0
    k_rep: float = 10.0
    influence: float = 2.0  # rho_0, measured from an obstacle's surface
    switch_distance: float = 5.0  # d*, used by the combined shape only

    def __post_init__(self) -> None:
        object.__setattr__(self, "shape", normalise_shape(self.shape))
        object.__setattr__(self, "goal", (float(self.goal[0]), float(self.goal[1])))
        if self.k_att <= 0 or self.k_rep < 0:
            raise ValueError("need k_att > 0 and k_rep >= 0")
        if self.influence <= 0 or self.switch_distance <= 0:
            raise ValueError("influence and switch_distance must be positive")

    # -- potentials (vectorised over points of shape (..., 2)) ---------------------

    def attractive(self, points: np.ndarray) -> np.ndarray:
        q = np.asarray(points, dtype=float)
        rho = np.hypot(q[..., 0] - self.goal[0], q[..., 1] - self.goal[1])
        if self.shape == "conical":
            return self.k_att * rho
        if self.shape == "paraboloid":
            return 0.5 * self.k_att * rho**2
        d = self.switch_distance
        return np.where(rho <= d, 0.5 * self.k_att * rho**2, self.k_att * d * rho - 0.5 * self.k_att * d**2)

    def repulsive(self, points: np.ndarray) -> np.ndarray:
        q = np.asarray(points, dtype=float)
        world = self.world
        if not world.obstacles:
            return np.zeros(q.shape[:-1])
        offsets = q[..., None, :] - world.centres  # (..., n, 2)
        surface = np.hypot(offsets[..., 0], offsets[..., 1]) - world.radii  # s_i, (..., n)
        with np.errstate(divide="ignore", invalid="ignore"):
            terms = 0.5 * self.k_rep * (1.0 / surface - 1.0 / self.influence) ** 2
        terms = np.where(surface > self.influence, 0.0, terms)
        terms = np.where(surface <= 0.0, np.inf, terms)
        return terms.sum(axis=-1)

    def potential(self, points: np.ndarray) -> np.ndarray:
        """U(q); +inf inside obstacles and outside the world."""
        q = np.asarray(points, dtype=float)
        total = self.attractive(q) + self.repulsive(q)
        w = self.world
        outside = (q[..., 0] < w.xmin) | (q[..., 0] > w.xmax) | (q[..., 1] < w.ymin) | (q[..., 1] > w.ymax)
        return np.where(outside, np.inf, total)

    def gradient(self, point: Point) -> np.ndarray:
        """Analytic gradient of U at a free point."""
        q = np.asarray(point, dtype=float).reshape(2)
        to_goal = q - np.asarray(self.goal)
        rho = math.hypot(*to_goal)
        if self.shape == "paraboloid" or (self.shape == "combined" and rho <= self.switch_distance):
            grad = self.k_att * to_goal
        elif rho == 0.0:
            grad = np.zeros(2)  # the cone's apex: the goal itself
        else:
            scale = self.k_att if self.shape == "conical" else self.k_att * self.switch_distance
            grad = scale * to_goal / rho

        # dU_rep,i/ds = k_rep (1/rho_0 - 1/s) / s^2, and grad s = (q - c_i) / |q - c_i|.
        for (cx, cy), r in zip(self.world.centres, self.world.radii, strict=True):
            away = q - (cx, cy)
            dist = math.hypot(*away)
            s = dist - r
            if s <= 0.0:
                raise ValueError("the gradient is undefined inside an obstacle")
            if s <= self.influence:
                grad = grad + self.k_rep * (1.0 / self.influence - 1.0 / s) / s**2 * away / dist
        return grad


@dataclass(frozen=True)
class Grid:
    """The lattice x_i = xmin + i*h, y_j = ymin + j*h covering the world.

    Indices (i, j) are lattice coordinates; world points are mapped to the nearest
    node with round((x - xmin) / h), and back with xmin + i*h.
    """

    world: World
    h: float
    shape: tuple[int, int] = field(init=False)

    def __post_init__(self) -> None:
        if not self.h > 0:
            raise ValueError("grid size must be positive")
        w = self.world
        nx = int(math.floor((w.xmax - w.xmin) / self.h + 1e-9)) + 1
        ny = int(math.floor((w.ymax - w.ymin) / self.h + 1e-9)) + 1
        if nx < 2 or ny < 2:
            raise ValueError("grid size is larger than the world")
        object.__setattr__(self, "shape", (nx, ny))

    def to_index(self, p: Point) -> tuple[int, int]:
        w = self.world
        i = int(round((float(p[0]) - w.xmin) / self.h))
        j = int(round((float(p[1]) - w.ymin) / self.h))
        return min(max(i, 0), self.shape[0] - 1), min(max(j, 0), self.shape[1] - 1)

    def to_world(self, index: tuple[int, int]) -> np.ndarray:
        return np.array([self.world.xmin + index[0] * self.h, self.world.ymin + index[1] * self.h])

    def nodes(self) -> np.ndarray:
        """World coordinates of every node, shape (nx, ny, 2), indexed [i, j]."""
        xs = self.world.xmin + self.h * np.arange(self.shape[0])
        ys = self.world.ymin + self.h * np.arange(self.shape[1])
        return np.stack(np.meshgrid(xs, ys, indexing="ij"), axis=-1)


@dataclass
class APFResult:
    """Outcome of a descent.

    status is REACHED, LOCAL_MINIMUM or MAX_STEPS.  `path` holds the visited points
    in world coordinates, shape (k, 2); in grid mode they are lattice nodes, the first
    being the node nearest the start.
    """

    status: str
    path: np.ndarray
    steps: int
    message: str
    goal: tuple[float, float]
    grid: Grid | None = None
    potential_grid: np.ndarray | None = None  # U at grid.nodes(), grid mode only

    @property
    def success(self) -> bool:
        return self.status == REACHED

    @property
    def length(self) -> float:
        return path_length(self.path)

    @property
    def final_distance(self) -> float:
        return math.hypot(*(self.path[-1] - np.asarray(self.goal)))


def _report(status: str, path: np.ndarray, goal: tuple[float, float], max_steps: int, why: str = "") -> str:
    moves = len(path) - 1
    if status == REACHED:
        return f"Reached the goal in {moves} moves (path length {path_length(path):.2f})."
    x, y = path[-1]
    gap = math.hypot(x - goal[0], y - goal[1])
    if status == LOCAL_MINIMUM:
        return (
            f"Stuck in a local minimum at ({x:.2f}, {y:.2f}), {gap:.2f} from the goal, "
            f"after {moves} moves: {why}"
        )
    return f"Stopped after the maximum of {max_steps} moves at ({x:.2f}, {y:.2f}), {gap:.2f} from the goal."


def _validate(world: World, start: Point, goal: Point, max_steps: int) -> tuple[np.ndarray, np.ndarray]:
    if max_steps < 0:
        raise ValueError("max_steps must be non-negative")
    points = []
    for name, p in (("start", start), ("goal", goal)):
        p = np.asarray(p, dtype=float).reshape(2)
        if not world.in_bounds(p):
            raise ValueError(f"{name} ({p[0]:g}, {p[1]:g}) lies outside the world")
        if not world.point_free(p):
            raise ValueError(f"{name} ({p[0]:g}, {p[1]:g}) lies inside an obstacle")
        points.append(p)
    return points[0], points[1]


# The 8-neighbourhood, in a fixed order so that ties are broken reproducibly.
_NEIGHBOURS = tuple((di, dj) for di in (-1, 0, 1) for dj in (-1, 0, 1) if (di, dj) != (0, 0))


def descend_grid(
    potential_field: PotentialField, start: Point, grid_size: float, max_steps: int = 1000
) -> APFResult:
    """Steepest descent over the 8-connected lattice with spacing `grid_size`."""
    world, goal_xy = potential_field.world, potential_field.goal
    start, goal = _validate(world, start, goal_xy, max_steps)
    grid = Grid(world, grid_size)
    u = potential_field.potential(grid.nodes())

    here, target = grid.to_index(start), grid.to_index(goal)
    for name, idx in (("start", here), ("goal", target)):
        if not world.point_free(grid.to_world(idx)):
            x, y = grid.to_world(idx)
            raise ValueError(
                f"the {name} snaps to grid node ({x:g}, {y:g}), which is inside an obstacle; "
                "use a smaller grid size"
            )

    visited = [here]
    while True:
        if here == target:
            status, why = REACHED, ""
            break
        if len(visited) - 1 >= max_steps:
            status, why = MAX_STEPS, ""
            break
        p_here = grid.to_world(here)
        # Arrival: the goal node is a neighbour reachable along a free edge.
        if max(abs(target[0] - here[0]), abs(target[1] - here[1])) == 1 and world.segment_free(
            p_here, grid.to_world(target)
        ):
            here = target
            visited.append(here)
            continue
        best, best_u = None, u[here]
        for di, dj in _NEIGHBOURS:
            i, j = here[0] + di, here[1] + dj
            if not (0 <= i < grid.shape[0] and 0 <= j < grid.shape[1]):
                continue
            if u[i, j] < best_u and world.segment_free(p_here, grid.to_world((i, j))):
                best, best_u = (i, j), u[i, j]
        if best is None:
            status, why = LOCAL_MINIMUM, "no neighbouring grid node has a lower potential."
            break
        here = best  # U strictly decreases along the walk, so no node is visited twice
        visited.append(here)

    path = np.array([grid.to_world(idx) for idx in visited])
    message = _report(status, path, goal_xy, max_steps, why)
    return APFResult(status, path, len(path) - 1, message, goal_xy, grid, u)


def descend_continuous(
    potential_field: PotentialField,
    start: Point,
    step: float = 0.25,
    max_steps: int = 2000,
    min_step_fraction: float = 1.0 / 256.0,
    stall_window: int = 25,
) -> APFResult:
    """Normalised gradient descent with step halving (a simple backtracking line search).

    A move of length alpha along -grad U / |grad U| is accepted if the segment is
    collision-free and U drops; otherwise alpha is halved down to
    step * min_step_fraction.  The robot is declared stuck when no such move exists,
    when the gradient vanishes away from the goal, or when it has covered less than
    one step of net distance in the last `stall_window` moves.
    """
    if not step > 0:
        raise ValueError("step must be positive")
    world, goal_xy = potential_field.world, potential_field.goal
    q, goal = _validate(world, start, goal_xy, max_steps)
    u_here = float(potential_field.potential(q))
    path = [q]
    while True:
        gap = math.hypot(*(goal - q))
        if gap == 0.0:
            status, why = REACHED, ""
            break
        if len(path) - 1 >= max_steps:
            status, why = MAX_STEPS, ""
            break
        if gap <= step and world.segment_free(q, goal):  # arrival
            q = goal.copy()
            path.append(q)
            continue
        grad = potential_field.gradient(q)
        norm = math.hypot(*grad)
        if norm < 1e-12:
            status, why = LOCAL_MINIMUM, "the gradient vanishes here."
            break
        direction = -grad / norm
        alpha = step
        while alpha >= step * min_step_fraction:
            candidate = q + alpha * direction
            if world.segment_free(q, candidate):
                u_candidate = float(potential_field.potential(candidate))
                if u_candidate < u_here:
                    break
            alpha /= 2.0
        else:
            status, why = LOCAL_MINIMUM, "no step along -grad U lowers the potential."
            break
        q, u_here = candidate, u_candidate
        path.append(q)
        if len(path) > stall_window and math.hypot(*(path[-1] - path[-1 - stall_window])) < step:
            status, why = LOCAL_MINIMUM, f"less than one step of progress in the last {stall_window} moves."
            break
    path = np.array(path)
    message = _report(status, path, goal_xy, max_steps, why)
    return APFResult(status, path, len(path) - 1, message, goal_xy)


def plan_apf(
    world: World,
    start: Point,
    goal: Point,
    *,
    shape: str = "conical",
    k_att: float = 1.0,
    k_rep: float = 10.0,
    influence: float = 2.0,
    switch_distance: float = 5.0,
    mode: str = "grid",
    grid_size: float = 0.5,
    step: float = 0.25,
    max_steps: int = 1000,
) -> APFResult:
    """Build the potential field and descend it with the chosen scheme.

    The run always terminates: after reaching the goal, in a local minimum, or after
    `max_steps` moves.  Raises ValueError for invalid inputs (start or goal blocked,
    unknown shape or mode, non-positive sizes).
    """
    potential_field = PotentialField(
        world, (float(goal[0]), float(goal[1])), shape, k_att, k_rep, influence, switch_distance
    )
    mode = str(mode).strip().lower()
    if mode == "grid":
        return descend_grid(potential_field, start, grid_size, max_steps)
    if mode == "continuous":
        return descend_continuous(potential_field, start, step, max_steps)
    raise ValueError(f"unknown mode {mode!r}; use one of {', '.join(MODES)}")
