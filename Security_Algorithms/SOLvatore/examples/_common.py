"""Shared by the example scripts: make ``solvatore`` importable from the project directory and
print a distinguisher in the classic three-line format."""

import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))

from solvatore.search import Distinguisher  # noqa: E402


def report(found: Distinguisher) -> None:
    print("Found distinguisher!")
    print("Constant Bits: ", len(found.constant), found.constant)
    print("Balanced Bits: ", len(found.balanced), list(found.balanced))
