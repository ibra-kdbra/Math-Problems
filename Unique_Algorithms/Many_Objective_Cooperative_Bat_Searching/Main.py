"""Run the many-objective cooperative bat search from the command line.

    python3 Main.py --problem dtlz2 --objectives 5 --iterations 300
    python3 Main.py --help
"""

import sys

from cli import main

if __name__ == "__main__":
    sys.exit(main(prog="Main.py"))
