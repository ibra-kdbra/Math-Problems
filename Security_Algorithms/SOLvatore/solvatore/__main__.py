"""``python -m solvatore``: see :mod:`solvatore.cli`."""

import sys

from .cli import main, parse_bits  # noqa: F401  (parse_bits stays importable from here)

if __name__ == "__main__":
    sys.exit(main())
