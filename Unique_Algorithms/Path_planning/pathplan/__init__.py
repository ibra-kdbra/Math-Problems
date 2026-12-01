"""Two path planners for a point robot among round obstacles, in 2-D and 3-D.

* `plan_birrt`: bidirectional rapidly-exploring random trees (RRT-Connect).
* `plan_apf`: artificial potential field descent on a grid or in continuous space.

The workspace is a `World` (rectangle with discs) or a `World3D` (box with spheres).
Plotting lives in `pathplan.plotting` (imports matplotlib); everything else needs
only NumPy.
"""

from .apf import (
    APFResult,
    Grid,
    PotentialField,
    descend_continuous,
    descend_grid,
    neighbour_offsets,
    normalise_shape,
    plan_apf,
)
from .birrt import BiRRTResult, Tree, plan_birrt, shortcut, steer
from .geometry import (
    AnyWorld,
    Circle,
    Sphere,
    World,
    World3D,
    format_point,
    parse_circles,
    parse_obstacles,
    parse_spheres,
    path_length,
    segment_circle_distance,
    segment_hits_circle,
    segment_hits_sphere,
    segment_sphere_distance,
)
from .scenarios import DEFAULT_SCENARIO, DEFAULT_SCENARIO_3D, SCENARIOS, Scenario, default_scenario

__all__ = [
    "DEFAULT_SCENARIO", "DEFAULT_SCENARIO_3D", "SCENARIOS", "APFResult", "AnyWorld", "BiRRTResult",
    "Circle", "Grid", "PotentialField", "Scenario", "Sphere", "Tree", "World", "World3D",
    "default_scenario", "descend_continuous", "descend_grid", "format_point", "neighbour_offsets",
    "normalise_shape", "parse_circles", "parse_obstacles", "parse_spheres", "path_length", "plan_apf",
    "plan_birrt", "segment_circle_distance", "segment_hits_circle", "segment_hits_sphere",
    "segment_sphere_distance", "shortcut", "steer",
]
