"""The notebooks run from top to bottom without errors (headless, short runs) and are stored without outputs."""
import time
from pathlib import Path

import pytest

PYTHON_DIR = Path(__file__).resolve().parents[1]
NOTEBOOKS = {"tour.ipynb": 6, "analysis.ipynb": 6}   # notebook -> images it must produce


@pytest.mark.parametrize("name", sorted(NOTEBOOKS))
def test_notebook_runs_headless(name, monkeypatch):
    nbformat = pytest.importorskip("nbformat")
    nbclient = pytest.importorskip("nbclient")
    pytest.importorskip("ipykernel")
    pytest.importorskip("ipywidgets")
    notebook_path = PYTHON_DIR / name
    monkeypatch.setenv("LENIA_TOUR_FRAMES", "8")
    monkeypatch.setenv("MPLBACKEND", "module://matplotlib_inline.backend_inline")
    monkeypatch.setenv("PYTHONPATH", str(PYTHON_DIR))
    notebook = nbformat.read(notebook_path, as_version=4)
    assert all(not cell.get("outputs") and cell.get("execution_count") is None
               for cell in notebook.cells if cell.cell_type == "code"), "store the notebook without outputs"
    start = time.monotonic()
    nbclient.NotebookClient(notebook, timeout=180, kernel_name="python3",
                            resources={"metadata": {"path": str(PYTHON_DIR)}}).execute()
    elapsed = time.monotonic() - start
    outputs = [o for c in notebook.cells if c.cell_type == "code" for o in c.get("outputs", [])]
    assert [o for o in outputs if o.output_type == "error"] == []
    images = [o for o in outputs if "image/png" in o.get("data", {})]
    assert len(images) >= NOTEBOOKS[name]
    assert elapsed < 240
