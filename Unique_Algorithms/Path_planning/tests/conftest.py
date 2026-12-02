import os
from pathlib import Path

import pytest

# Headless plotting everywhere, including the CLI subprocesses started by the tests.
os.environ["MPLBACKEND"] = "Agg"

PROJECT = Path(__file__).resolve().parent.parent


def snapshot(root: Path) -> dict[str, float]:
    """Files under root (ignoring bytecode caches) with their modification times."""
    return {
        str(p.relative_to(root)): p.stat().st_mtime
        for p in root.rglob("*")
        if p.is_file() and "__pycache__" not in p.parts
    }


@pytest.fixture
def project_untouched():
    """Fail the test if it adds, removes or modifies any file in the project folder."""
    before = snapshot(PROJECT)
    yield
    assert snapshot(PROJECT) == before
