import sys
from argparse import ArgumentParser, ArgumentTypeError
from itertools import islice

from kmap_solver import MAX_VARIABLES, KMap


def parse_num_of_variables(text):
    """Number of variables: an integer from 1 to 26 (one letter each)."""
    try:
        value = int(text)
    except ValueError:
        raise ArgumentTypeError(f"not an integer: {text!r}") from None
    if not 1 <= value <= MAX_VARIABLES:
        raise ArgumentTypeError(
            f"the number of variables must be between 1 and {MAX_VARIABLES}, got {value}"
        )
    return value


def parse_limit(text):
    """--limit: a whole number, 0 or more."""
    try:
        value = int(text)
    except ValueError:
        raise ArgumentTypeError(f"not an integer: {text!r}") from None
    if value < 0:
        raise ArgumentTypeError(f"the limit cannot be negative, got {value}")
    return value


def parse_terms(text, num_of_variables):
    """Space-separated minterm numbers, each in 0 .. 2**num_of_variables - 1."""
    bit_limit = 2**num_of_variables - 1
    terms = set()
    for word in text.split():
        try:
            term = int(word)
        except ValueError:
            raise ArgumentTypeError(f"not an integer: {word!r}") from None
        if not 0 <= term <= bit_limit:
            raise ArgumentTypeError(
                f"{term} is out of range: terms must be between 0 and {bit_limit} "
                f"for {num_of_variables} variables"
            )
        terms.add(term)
    return terms


def ask(prompt, parse):
    """Prompt until the answer parses; exit cleanly at end of input."""
    while True:
        try:
            answer = input(prompt)
        except EOFError:
            sys.exit("\nerror: input ended before all values were given")
        try:
            return parse(answer)
        except ArgumentTypeError as error:
            print(f"error: {error}")


def main():
    parser = ArgumentParser(
        description="find prime implicants, essential prime implicants, and all minimum sum of products forms.",
        epilog="Run without arguments for interactive mode.",
    )
    parser.add_argument(
        "num_of_variables",
        metavar="v",
        type=parse_num_of_variables,
        help=f"Number of variables in the kmap (1 to {MAX_VARIABLES})",
    )
    parser.add_argument("minterms", metavar="m", nargs="*", help="Minterms")
    # don't cares are optional
    parser.add_argument(
        "-d", "--dont-cares", metavar="d", nargs="*", default=[], help="Don't cares"
    )
    parser.add_argument(
        "-l",
        "--limit",
        metavar="N",
        type=parse_limit,
        help="Print at most N minimum sums of products (default: all)",
    )

    if len(sys.argv) > 1:
        args = parser.parse_args()
        limit = args.limit
        num_of_variables = args.num_of_variables
        try:
            minterms = parse_terms(" ".join(args.minterms), num_of_variables)
            dont_cares = parse_terms(" ".join(args.dont_cares), num_of_variables)
        except ArgumentTypeError as error:
            parser.error(str(error))

    else:
        limit = None
        num_of_variables = ask(
            f"Enter the number of variables (Between 1 to {MAX_VARIABLES}): ",
            parse_num_of_variables,
        )
        bit_limit = (2**num_of_variables) - 1
        minterms = ask(
            f"Enter the minterms (Between 0 to {bit_limit}): ",
            lambda text: parse_terms(text, num_of_variables),
        )
        dont_cares = ask(
            f"Enter the dont cares (Between 0 to {bit_limit}): ",
            lambda text: parse_terms(text, num_of_variables),
        )

    intersection = minterms & dont_cares
    if intersection:
        sys.exit(
            f"error: minterms and dont_cares are not disjoint {sorted(intersection)}"
        )

    my_kmap = KMap(num_of_variables, minterms, dont_cares)

    PIs = list(map(my_kmap.translate_implicant, my_kmap.prime_implicants))
    EPIs = list(map(my_kmap.translate_implicant, my_kmap.essential_prime_implicants))

    print("\nRESULTS:\n")

    if len(EPIs) == 0:
        print("No essential prime implicants")
    else:
        for i, EPI in enumerate(EPIs):
            print(f"EPI {i+1} = {EPI}")

    print()
    if len(PIs) == 0:
        print("No prime implicants")
    for i, PI in enumerate(PIs):
        print(f"PI {i+1} = {PI}")

    print()
    for i, sop in enumerate(islice(my_kmap.iter_min_sop_forms(), limit)):
        print(f"SOP {i+1}: {my_kmap.translate_sop(sop)}")
    if limit is not None:
        hidden = my_kmap.count_min_sop_forms() - limit
        if hidden > 0:
            print(f"... and {hidden} more minimum sums of products")

    print()


if __name__ == "__main__":
    main()
