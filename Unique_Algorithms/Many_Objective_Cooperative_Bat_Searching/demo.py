"""Run the many-objective cooperative bat search (same command line as ``Main.py``).

    python3 demo.py --problem zdt1 --iterations 200 --seed 1
    python3 demo.py --problem dtlz2 --objectives 3 --plot /tmp/front.png
"""

import sys

from cli import main

if __name__ == "__main__":
    sys.exit(main(prog="demo.py"))
