"""Ready-made worlds used by the command-line tools, the Streamlit app and the tests."""

from __future__ import annotations

from dataclasses import dataclass

from .geometry import AnyWorld, Circle, Sphere, World, World3D


@dataclass(frozen=True)
class Scenario:
    world: AnyWorld
    start: tuple[float, ...]
    goal: tuple[float, ...]
    description: str

    @property
    def dim(self) -> int:
        return self.world.dim


def _discs(*specs: tuple[float, float, float]) -> tuple[Circle, ...]:
    return tuple(Circle(x, y, r) for x, y, r in specs)


def _balls(*specs: tuple[float, float, float, float]) -> tuple[Sphere, ...]:
    return tuple(Sphere(x, y, z, r) for x, y, z, r in specs)


# A wall of spheres at x = 15 on a 4 x 4 lattice (y, z in 2.5, 7.5, 12.5, 17.5) with the
# sphere at (y, z) = (12.5, 7.5) left out: the only window of the wall, off the straight line.
_WALL = tuple(
    (15.0, y, z, 3.2) for y in (2.5, 7.5, 12.5, 17.5) for z in (2.5, 7.5, 12.5, 17.5)
    if (y, z) != (12.5, 7.5)
)

SCENARIOS: dict[str, Scenario] = {
    # Scattered discs that block the straight line from corner to corner.
    "scattered": Scenario(
        World.from_size(30, 30, _discs(
            (7.0, 5.0, 2.5), (5.0, 15.0, 3.0), (14.5, 12.0, 3.5),
            (23.0, 7.0, 3.0), (21.0, 19.5, 3.0), (12.0, 23.0, 2.5), (27.0, 15.0, 1.5),
        )),
        (2.0, 2.0),
        (27.0, 27.0),
        "Seven discs scattered across a 30 x 30 world.",
    ),
    # A wall of discs with a single gap that is narrow compared with the world.
    "gap": Scenario(
        World.from_size(30, 20, _discs(
            (15.0, 1.5, 2.0), (15.0, 5.0, 2.0), (15.0, 8.0, 1.5),
            (15.0, 13.0, 1.5), (15.0, 16.0, 2.0), (15.0, 19.0, 2.0),
        )),
        (3.0, 3.0),
        (27.0, 3.0),
        "A wall of discs with one gap, between y = 9.5 and y = 11.5.",
    ),
    # A cup facing the start: the classic local-minimum trap for potential fields.
    "cup": Scenario(
        World.from_size(30, 20, _discs(
            (18.0, 10.0, 1.7), (17.0, 13.0, 1.7), (17.0, 7.0, 1.7),
            (15.0, 15.0, 1.7), (15.0, 5.0, 1.7),
        )),
        (3.0, 10.0),
        (27.0, 10.0),
        "Discs forming a cup that opens towards the start, with the goal behind it.",
    ),
    # Spheres scattered through a cube so that the diagonal from corner to corner is blocked.
    "scattered3d": Scenario(
        World3D.from_size(30, 30, 30, _balls(
            (8.0, 6.0, 9.0, 3.0), (15.0, 13.0, 16.5, 3.5), (22.0, 24.0, 21.0, 3.0),
            (7.0, 18.0, 10.0, 3.0), (20.0, 8.0, 17.0, 3.0), (12.0, 22.0, 20.0, 2.5),
            (24.0, 14.0, 6.0, 2.5), (14.0, 6.0, 24.0, 2.5),
        )),
        (2.0, 2.0, 2.0),
        (27.0, 27.0, 27.0),
        "Eight spheres scattered through a 30 x 30 x 30 world, several close to the diagonal.",
    ),
    # A wall of spheres with a single window that is not on the straight line.
    "wall3d": Scenario(
        World3D.from_size(30, 20, 20, _balls(*_WALL)),
        (3.0, 7.5, 7.5),
        (27.0, 7.5, 7.5),
        "A wall of fifteen spheres at x = 15 with one window around (y, z) = (12.5, 7.5).",
    ),
    # A cup of spheres opening towards the start: the local-minimum trap in three dimensions.
    "cup3d": Scenario(
        World3D.from_size(30, 20, 20, _balls(
            (18.0, 10.0, 10.0, 2.4),
            (16.0, 13.5, 10.0, 2.4), (16.0, 6.5, 10.0, 2.4), (16.0, 10.0, 13.5, 2.4), (16.0, 10.0, 6.5, 2.4),
            (14.0, 15.5, 10.0, 2.4), (14.0, 4.5, 10.0, 2.4), (14.0, 10.0, 15.5, 2.4), (14.0, 10.0, 4.5, 2.4),
            (14.0, 14.0, 14.0, 2.4), (14.0, 6.0, 14.0, 2.4), (14.0, 14.0, 6.0, 2.4), (14.0, 6.0, 6.0, 2.4),
        )),
        (3.0, 10.0, 10.0),
        (27.0, 10.0, 10.0),
        "Spheres forming a cup that opens towards the start, with the goal behind it.",
    ),
}

DEFAULT_SCENARIO = "scattered"
DEFAULT_SCENARIO_3D = "scattered3d"


def default_scenario(dim: int) -> str:
    """Name of the scenario used when none is chosen: 2-D `scattered`, 3-D `scattered3d`."""
    return DEFAULT_SCENARIO if dim == 2 else DEFAULT_SCENARIO_3D
