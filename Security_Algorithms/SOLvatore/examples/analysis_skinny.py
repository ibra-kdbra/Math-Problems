"""10-round SKINNY-64 with the four bits of one nibble constant (bits 24-27: no balanced bit).
Usage: python examples/analysis_skinny.py [ROUNDS [FIRST_BIT]]"""

import sys

from _common import report

from solvatore import IntegralSearch
from solvatore.ciphers import get
from solvatore.search import Distinguisher


def main(rounds: int = 10, first: int = 24) -> bool:
    search = IntegralSearch(get("skinny64"), rounds)
    constant = tuple(range(first, first + 4))
    balanced = search.balanced_bits(search.active_bits(constant), rounds)
    if not balanced:
        print("No Distinguisher found!")
        return False
    report(Distinguisher(rounds, constant, tuple(balanced)))
    return True


if __name__ == "__main__":
    main(*(int(a) for a in sys.argv[1:3]))
