"""Two 2-D path planners for a point robot among circular obstacles.

* `plan_birrt`: bidirectional rapidly-exploring random trees (RRT-Connect).
* `plan_apf`: artificial potential field descent on a grid or in continuous space.

Plotting lives in `pathplan.plotting` (imports matplotlib); everything else needs
only NumPy.
"""

from .apf import (
    APFResult,
    Grid,
    PotentialField,
    descend_continuous,
    descend_grid,
    normalise_shape,
    plan_apf,
)
from .birrt import BiRRTResult, Tree, plan_birrt, shortcut, steer
from .geometry import (
    Circle,
    World,
    parse_circles,
    path_length,
    segment_circle_distance,
    segment_hits_circle,
)
from .scenarios import DEFAULT_SCENARIO, SCENARIOS, Scenario

__all__ = [
    "APFResult", "BiRRTResult", "Circle", "DEFAULT_SCENARIO", "Grid", "PotentialField",
    "SCENARIOS", "Scenario", "Tree", "World", "descend_continuous", "descend_grid",
    "normalise_shape", "parse_circles", "path_length", "plan_apf", "plan_birrt",
    "segment_circle_distance", "segment_hits_circle", "shortcut", "steer",
]
