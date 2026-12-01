"""pytest set-up: import the package from the project directory and skip slow tests by default.

Tests marked ``slow`` (full scans that take minutes) run only with SOLVATORE_SLOW=1.
"""

import os
import pathlib
import sys

import pytest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))


def pytest_configure(config):
    config.addinivalue_line("markers", "slow: takes minutes; run with SOLVATORE_SLOW=1")


def pytest_collection_modifyitems(config, items):
    if os.environ.get("SOLVATORE_SLOW") == "1":
        return
    skip = pytest.mark.skip(reason="slow; set SOLVATORE_SLOW=1 to run")
    for item in items:
        if "slow" in item.keywords:
            item.add_marker(skip)
