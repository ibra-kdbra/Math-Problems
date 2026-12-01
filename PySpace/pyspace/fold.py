"""Folds under their module name ``pyspace.fold``: the classes of ``pyspace.folds``."""

from .folds import (Fold, FoldAbs, FoldBox, FoldInversion, FoldMenger, FoldPlane, FoldRepeatX,
                    FoldRepeatXYZ, FoldRepeatY, FoldRepeatZ, FoldRotateX, FoldRotateY,
                    FoldRotateZ, FoldScaleOrigin, FoldScaleTranslate, FoldSierpinski, FoldSphere,
                    FoldTranslate)

__all__ = [
    "Fold", "FoldAbs", "FoldBox", "FoldInversion", "FoldMenger", "FoldPlane", "FoldRepeatX",
    "FoldRepeatXYZ", "FoldRepeatY", "FoldRepeatZ", "FoldRotateX", "FoldRotateY", "FoldRotateZ",
    "FoldScaleOrigin", "FoldScaleTranslate", "FoldSierpinski", "FoldSphere", "FoldTranslate"
]
