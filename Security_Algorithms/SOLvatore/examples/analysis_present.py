"""9-round PRESENT with every choice of one constant input bit (the 28 positions 0-19, 32-35 and
48-51 give a distinguisher). Usage: python examples/analysis_present.py [ROUNDS]"""

import sys

from _common import report

from solvatore import IntegralSearch
from solvatore.ciphers import get


def main(rounds: int = 9) -> int:
    search = IntegralSearch(get("present"), rounds)
    count = 0
    for found in search.distinguishers(rounds, 1):
        report(found)
        count += 1
    if not count:
        print("No Distinguisher found!")
    return count


if __name__ == "__main__":
    main(int(sys.argv[1]) if len(sys.argv) > 1 else 9)
