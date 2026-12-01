"""PySpace: describe 3D fractals in Python as folds, shapes and orbit traps, compile them to a
GLSL distance estimator and ray march them in real time.

    from pyspace import *
    sponge = Object()
    for _ in range(6):
        sponge.add(FoldAbs()).add(FoldMenger())
        sponge.add(FoldScaleTranslate(3.0, (-2, -2, -2))).add(FoldPlane((0, 0, 1), -1))
    sponge.add(Box(1.0, colour=(0.9, 0.6, 0.3)))
"""

from .folds import (Fold, FoldAbs, FoldBox, FoldInversion, FoldMenger, FoldPlane, FoldRepeatX,
                    FoldRepeatXYZ, FoldRepeatY, FoldRepeatZ, FoldRotateX, FoldRotateY, FoldRotateZ,
                    FoldScaleOrigin, FoldScaleTranslate, FoldSierpinski, FoldSphere, FoldTranslate)
from .options import RenderOptions
from .orbits import (OrbitInitInf, OrbitInitNegInf, OrbitInitZero, OrbitMax, OrbitMaxAbs, OrbitMin,
                     OrbitMinAbs, OrbitSum, OrbitSumAbs, OrbitTrap)
from .scene import Object
from .shapes import (Box, InfCross, InfCrossXY, InfLine, Shape, Sphere, Tetrahedron, XHalfSpace,
                     XPlane, YHalfSpace, YPlane, ZHalfSpace, ZPlane)

__all__ = [
    "Fold", "FoldAbs", "FoldBox", "FoldInversion", "FoldMenger", "FoldPlane", "FoldRepeatX",
    "FoldRepeatXYZ", "FoldRepeatY", "FoldRepeatZ", "FoldRotateX", "FoldRotateY", "FoldRotateZ",
    "FoldScaleOrigin", "FoldScaleTranslate", "FoldSierpinski", "FoldSphere", "FoldTranslate",
    "RenderOptions",
    "OrbitInitInf", "OrbitInitNegInf", "OrbitInitZero", "OrbitMax", "OrbitMaxAbs", "OrbitMin",
    "OrbitMinAbs", "OrbitSum", "OrbitSumAbs", "OrbitTrap",
    "Object",
    "Box", "InfCross", "InfCrossXY", "InfLine", "Shape", "Sphere", "Tetrahedron", "XHalfSpace",
    "XPlane", "YHalfSpace", "YPlane", "ZHalfSpace", "ZPlane",
]
