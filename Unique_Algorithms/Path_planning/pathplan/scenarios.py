"""Ready-made worlds used by the command-line tools, the Streamlit app and the tests."""

from __future__ import annotations

from dataclasses import dataclass

from .geometry import Circle, World


@dataclass(frozen=True)
class Scenario:
    world: World
    start: tuple[float, float]
    goal: tuple[float, float]
    description: str


def _discs(*specs: tuple[float, float, float]) -> tuple[Circle, ...]:
    return tuple(Circle(x, y, r) for x, y, r in specs)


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
}

DEFAULT_SCENARIO = "scattered"
