import os
import sys
from pathlib import Path

# Headless plotting, and make chaos.py / parameters.py importable from any working directory.
os.environ.setdefault("MPLBACKEND", "Agg")
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
