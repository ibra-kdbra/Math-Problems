"""HIGHT: start from every one-constant-bit distinguisher and fix more input bits while some
output bit stays balanced (18 rounds is the longest with one constant bit).
Usage: python examples/analysis_optimal.py [ROUNDS [BEAM [LEVELS]]]"""

import sys

from _common import report

from solvatore import IntegralSearch
from solvatore.analysis import grow_constants
from solvatore.ciphers import get


def main(rounds: int = 18, beam: int = 8, levels: int | None = None) -> int:
    search = IntegralSearch(get("hight"), rounds)
    final = grow_constants(search, rounds, beam=beam, levels=levels)
    for found in final:
        report(found)
    print("Finished Search.")
    return len(final)


if __name__ == "__main__":
    main(*(int(a) for a in sys.argv[1:4]))
