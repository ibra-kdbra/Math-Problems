import os
import sys
from pathlib import Path

# Make the lenia package importable from any working directory, and plot without a display.
PYTHON_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(PYTHON_DIR))
os.environ.setdefault("MPLBACKEND", "Agg")
