"""Artificial potential field planning in 2-D and 3-D.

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
let s_i = |q - c_i| - r_i be the distance to its surface (a disc in 2-D, a ball in 3-D);
with influence radius rho_0

    U_rep,i = 1/2 * k_rep * (1/s_i - 1/rho_0)^2    if 0 < s_i <= rho_0
    U_rep,i = 0                                     if s_i > rho_0
    U_rep,i = +inf                                  inside the obstacle.

Two descent schemes are offered:

grid        the world is sampled on a lattice with spacing h; the robot moves to the
            neighbour (8 in 2-D, 26 in 3-D) with the lowest potential, and is stuck when
            no neighbour is lower (a local minimum of the sampled field).  The potential
            is evaluated only at the nodes the robot looks at, so the cost depends on
            the length of the path and not on the size of the lattice.
continuous  normalised gradient steps q <- q - step * grad U / |grad U| with
            step halving until U decreases; the robot is stuck when even a tiny step
            cannot lower U or when it stops making headway.

In both schemes every move strictly lowers U, so the robot can never cycle, and a
move cap bounds the run.  The robot arrives when the goal is one move away along a
free segment; it then steps onto the goal and stops.
"""

from __future__ import annotations

import itertools
import math
from collections.abc import Sequence
from dataclasses import dataclass, field

import numpy as np

from .geometry import AnyWorld, Point, format_point, path_length

# Limits against mistyped values: moves are kept in memory, and the full lattice is only
# materialised on request (APFResult.potential_grid).
MAX_MOVES = 5_000_000
MAX_LATTICE_NODES = 5_000_000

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
    """Attractive plus repulsive potential over a 2-D or 3-D world with round obstacles."""

    world: AnyWorld
    goal: tuple[float, ...]
    shape: str = "conical"
    k_att: float = 1.0
    k_rep: float = 10.0
    influence: float = 2.0  # rho_0, measured from an obstacle's surface
    switch_distance: float = 5.0  # d*, used by the combined shape only

    def __post_init__(self) -> None:
        object.__setattr__(self, "shape", normalise_shape(self.shape))
        goal = np.asarray(self.goal, dtype=float).ravel()
        if goal.size != self.world.dim or not np.all(np.isfinite(goal)):
            raise ValueError(f"the goal needs {self.world.dim} finite coordinates")
        object.__setattr__(self, "goal", tuple(float(v) for v in goal))
        for name in ("k_att", "k_rep", "influence", "switch_distance"):
            if not math.isfinite(getattr(self, name)):
                raise ValueError(f"{name} must be finite")
        if self.k_att <= 0 or self.k_rep < 0:
            raise ValueError("need k_att > 0 and k_rep >= 0")
        if self.influence <= 0 or self.switch_distance <= 0:
            raise ValueError("influence and switch_distance must be positive")

    @property
    def dim(self) -> int:
        return self.world.dim

    # -- potentials (vectorised over points of shape (..., dim)) -------------------

    def attractive(self, points: np.ndarray) -> np.ndarray:
        q = np.asarray(points, dtype=float)
        rho = np.linalg.norm(q - np.asarray(self.goal), axis=-1)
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
        offsets = q[..., None, :] - world.centres  # (..., n, dim)
        surface = np.linalg.norm(offsets, axis=-1) - world.radii  # s_i, (..., n)
        with np.errstate(divide="ignore", invalid="ignore"):
            terms = 0.5 * self.k_rep * (1.0 / surface - 1.0 / self.influence) ** 2
        terms = np.where(surface > self.influence, 0.0, terms)
        terms = np.where(surface <= 0.0, np.inf, terms)
        return terms.sum(axis=-1)

    def potential(self, points: np.ndarray) -> np.ndarray:
        """U(q); +inf inside obstacles and outside the world."""
        q = np.asarray(points, dtype=float)
        total = self.attractive(q) + self.repulsive(q)
        outside = np.any((q < self.world.lower) | (q > self.world.upper), axis=-1)
        return np.where(outside, np.inf, total)

    def gradient(self, point: Point) -> np.ndarray:
        """Analytic gradient of U at a free point."""
        q = np.asarray(point, dtype=float).reshape(self.dim)
        to_goal = q - np.asarray(self.goal)
        rho = math.hypot(*to_goal)
        if self.shape == "paraboloid" or (self.shape == "combined" and rho <= self.switch_distance):
            grad = self.k_att * to_goal
        elif rho == 0.0:
            grad = np.zeros(self.dim)  # the cone's apex: the goal itself
        else:
            scale = self.k_att if self.shape == "conical" else self.k_att * self.switch_distance
            grad = scale * to_goal / rho

        # dU_rep,i/ds = k_rep (1/rho_0 - 1/s) / s^2, and grad s = (q - c_i) / |q - c_i|.
        world = self.world
        if len(world.radii):
            away = q - world.centres  # (n, dim)
            dist = np.sqrt(np.einsum("ij,ij->i", away, away))
            s = dist - world.radii
            if np.any(s <= 0.0):
                raise ValueError("the gradient is undefined inside an obstacle")
            near = s <= self.influence
            if np.any(near):
                weight = self.k_rep * (1.0 / self.influence - 1.0 / s[near]) / s[near] ** 2 / dist[near]
                grad = grad + weight @ away[near]
        return grad


@dataclass(frozen=True)
class Grid:
    """The lattice x_i = xmin + i*h, y_j = ymin + j*h (, z_k = zmin + k*h) covering the world.

    Indices are lattice coordinates; world points are mapped to the nearest node with
    round((x - xmin) / h), and back with xmin + i*h.
    """

    world: AnyWorld
    h: float
    shape: tuple[int, ...] = field(init=False)

    def __post_init__(self) -> None:
        if not (math.isfinite(self.h) and self.h > 0):
            raise ValueError("grid size must be positive")
        extent = self.world.upper - self.world.lower
        counts = tuple(math.floor(float(e) / self.h + 1e-9) + 1 for e in extent)
        if min(counts) < 2:
            raise ValueError("grid size is larger than the world")
        object.__setattr__(self, "shape", counts)

    @property
    def n_nodes(self) -> int:
        return math.prod(self.shape)

    def to_index(self, p: Point) -> tuple[int, ...]:
        raw = np.rint((np.asarray(p, dtype=float) - self.world.lower) / self.h).astype(int)
        return tuple(int(min(max(i, 0), n - 1)) for i, n in zip(raw, self.shape, strict=True))

    def to_world(self, index: Sequence[int]) -> np.ndarray:
        return self.world.lower + self.h * np.asarray(index, dtype=float)

    def nodes(self) -> np.ndarray:
        """World coordinates of every node, shape (nx, ny[, nz], dim), indexed by lattice index."""
        if self.n_nodes > MAX_LATTICE_NODES:
            raise ValueError(f"the lattice has {self.n_nodes} nodes; the limit for a full listing is "
                             f"{MAX_LATTICE_NODES}")
        axes = [lo + self.h * np.arange(n) for lo, n in zip(self.world.lower, self.shape, strict=True)]
        return np.stack(np.meshgrid(*axes, indexing="ij"), axis=-1)


@dataclass
class APFResult:
    """Outcome of a descent.

    status is REACHED, LOCAL_MINIMUM or MAX_STEPS.  `path` holds the visited points
    in world coordinates, shape (k, dim); in grid mode they are lattice nodes, the first
    being the node nearest the start.  `potential` holds U at every point of `path`.
    """

    status: str
    path: np.ndarray
    steps: int
    message: str
    goal: tuple[float, ...]
    grid: Grid | None = None
    field: PotentialField | None = None
    potential: np.ndarray | None = None
    _potential_grid: np.ndarray | None = None

    @property
    def success(self) -> bool:
        return self.status == REACHED

    @property
    def length(self) -> float:
        return path_length(self.path)

    @property
    def final_distance(self) -> float:
        return math.hypot(*(self.path[-1] - np.asarray(self.goal)))

    @property
    def potential_grid(self) -> np.ndarray | None:
        """U at every lattice node (grid mode only), computed on first use.

        Raises ValueError for a lattice of more than MAX_LATTICE_NODES nodes.
        """
        if self.grid is None or self.field is None:
            return None
        if self._potential_grid is None:
            self._potential_grid = self.field.potential(self.grid.nodes())
        return self._potential_grid


def _report(status: str, path: np.ndarray, goal: tuple[float, ...], max_steps: int, why: str = "") -> str:
    moves = len(path) - 1
    if status == REACHED:
        return f"Reached the goal in {moves} moves (path length {path_length(path):.2f})."
    where = format_point(path[-1])
    gap = math.hypot(*(path[-1] - np.asarray(goal)))
    if status == LOCAL_MINIMUM:
        return f"Stuck in a local minimum at {where}, {gap:.2f} from the goal, after {moves} moves: {why}"
    return f"Stopped after the maximum of {max_steps} moves at {where}, {gap:.2f} from the goal."


def _validate(world: AnyWorld, start: Point, goal: Point, max_steps: int) -> tuple[np.ndarray, np.ndarray]:
    if not 0 <= max_steps <= MAX_MOVES:
        raise ValueError(f"max_steps must lie in 0..{MAX_MOVES}")
    points = []
    for name, p in (("start", start), ("goal", goal)):
        p = np.asarray(p, dtype=float)
        if p.shape != (world.dim,):
            raise ValueError(f"{name} needs {world.dim} coordinates for a {world.dim}-D world")
        if not np.all(np.isfinite(p)):
            raise ValueError(f"{name} must be finite")
        if not world.in_bounds(p):
            raise ValueError(f"{name} {format_point(p)} lies outside the world")
        if not world.point_free(p):
            raise ValueError(f"{name} {format_point(p)} lies inside an obstacle")
        points.append(p)
    return points[0], points[1]


def neighbour_offsets(dim: int) -> np.ndarray:
    """The 3^dim - 1 lattice offsets of the neighbourhood, in a fixed order so that ties are
    broken reproducibly: 8 neighbours in 2-D, 26 in 3-D."""
    return np.array([o for o in itertools.product((-1, 0, 1), repeat=dim) if any(o)], dtype=int)


def descend_grid(
    potential_field: PotentialField, start: Point, grid_size: float, max_steps: int = 1000
) -> APFResult:
    """Steepest descent over the lattice with spacing `grid_size` (8-connected in 2-D, 26 in 3-D).

    The potential is evaluated at the neighbours of the current node only.
    """
    world, goal_xy = potential_field.world, potential_field.goal
    start, goal = _validate(world, start, goal_xy, max_steps)
    grid = Grid(world, grid_size)

    here, target = grid.to_index(start), grid.to_index(goal)
    for name, idx in (("start", here), ("goal", target)):
        if not world.point_free(grid.to_world(idx)):
            raise ValueError(
                f"the {name} snaps to grid node {format_point(grid.to_world(idx))}, which is inside an "
                "obstacle; use a smaller grid size"
            )

    offsets = neighbour_offsets(world.dim)
    shape = np.asarray(grid.shape)
    lower = world.lower
    visited = [here]
    energies = [float(potential_field.potential(grid.to_world(here)))]
    while True:
        if here == target:
            status, why = REACHED, ""
            break
        if len(visited) - 1 >= max_steps:
            status, why = MAX_STEPS, ""
            break
        p_here = grid.to_world(here)
        # Arrival: the goal node is a neighbour reachable along a free edge.
        if max(abs(t - h) for t, h in zip(target, here, strict=True)) == 1 and world.segment_free(
            p_here, grid.to_world(target)
        ):
            here = target
            visited.append(here)
            energies.append(float(potential_field.potential(grid.to_world(here))))
            continue
        cand = np.asarray(here) + offsets
        cand = cand[np.all((cand >= 0) & (cand < shape), axis=1)]
        points = lower + grid_size * cand
        u = potential_field.potential(points)
        best = None
        lower_idx = np.flatnonzero(u < energies[-1])
        # Ascending U, ties in neighbour order: the first free move is the steepest one.
        for k in lower_idx[np.argsort(u[lower_idx], kind="stable")]:
            if world.segment_free(p_here, points[k]):
                best = int(k)
                break
        if best is None:
            status, why = LOCAL_MINIMUM, "no neighbouring grid node has a lower potential."
            break
        here = tuple(int(v) for v in cand[best])  # U strictly decreases, so no node is visited twice
        visited.append(here)
        energies.append(float(u[best]))

    path = np.array([grid.to_world(idx) for idx in visited])
    message = _report(status, path, goal_xy, max_steps, why)
    return APFResult(status, path, len(path) - 1, message, goal_xy, grid, potential_field, np.array(energies))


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
    energies = [u_here]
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
            energies.append(float(potential_field.potential(q)))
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
        energies.append(u_here)
        if len(path) > stall_window and math.hypot(*(path[-1] - path[-1 - stall_window])) < step:
            status, why = LOCAL_MINIMUM, f"less than one step of progress in the last {stall_window} moves."
            break
    path = np.array(path)
    message = _report(status, path, goal_xy, max_steps, why)
    return APFResult(status, path, len(path) - 1, message, goal_xy, None, potential_field, np.array(energies))


def plan_apf(
    world: AnyWorld,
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
    potential_field = PotentialField(world, tuple(np.asarray(goal, dtype=float).ravel()), shape, k_att,
                                     k_rep, influence, switch_distance)
    mode = str(mode).strip().lower()
    if mode == "grid":
        return descend_grid(potential_field, start, grid_size, max_steps)
    if mode == "continuous":
        return descend_continuous(potential_field, start, step, max_steps)
    raise ValueError(f"unknown mode {mode!r}; use one of {', '.join(MODES)}")
