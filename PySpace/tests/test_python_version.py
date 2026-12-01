"""The sources use only syntax of Python 3.10.

``ast.parse(..., feature_version=(3, 10))`` rejects syntax that is newer (``except*``,
``type`` statements, generic class syntax, ...). Library calls newer than 3.10 are checked
with ``vermin -t=3.10- --no-tips pyspace ray_marcher_demo.py tools tests`` (vermin 1.6.0), which
reports 3.10 as the minimum.
"""

import ast
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
SOURCES = sorted([*ROOT.glob("pyspace/**/*.py"), *ROOT.glob("tests/*.py"), *ROOT.glob("tools/*.py"),
                  ROOT / "ray_marcher_demo.py"])


def test_there_are_sources_to_check():
    assert len(SOURCES) > 25


@pytest.mark.parametrize("path", SOURCES, ids=lambda p: str(p.relative_to(ROOT)))
def test_parses_as_python_3_10(path):
    ast.parse(path.read_text(encoding="utf-8"), filename=str(path), feature_version=(3, 10))
