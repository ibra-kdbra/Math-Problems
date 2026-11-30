# Quine-McCluskey algorithm

Python implementation of the [Quine–McCluskey algorithm](https://en.wikipedia.org/wiki/Quine%E2%80%93McCluskey_algorithm) to find:

* The Prime Implicants
* The Essential Prime Implicants
* All minimum sum of products forms: every cover of the minterms by prime implicants with the
  fewest terms and, among those, the fewest literals

Needs Python 3.10 or newer and nothing outside the standard library.

## How it works

1. **Prime implicants.** Minterms and don't-cares are merged into larger cubes (`0`, `1`, `-` per
   variable) whenever two cubes have the same `-` positions and differ in exactly one bit; cubes
   that never merge are prime. Each cube's merge partners are found by setting one of its 0 bits
   and looking the result up, so a pass is linear in the number of cubes.
2. **Essential prime implicants** are the primes that are the only cover of some minterm.
3. **Minimum covers.** The minterms left after the essentials form a cover table. Rows and
   columns that cannot change the answer are removed (a prime that covers a subset of another
   prime's minterms with more literals, a minterm whose primes include all primes of another
   minterm), then a branch and bound search lists every cheapest cover. It splits the table into
   independent parts whenever it can and cuts branches with two lower bounds (minterms that
   share no prime need distinct terms; a minterm needs at least 1/k of a term whose prime covers
   k open minterms).

Output is the same on every run (implicants are sorted by literal count, then alphabetically).

### Limits

Variables are named `A` to `Z`, so at most 26 variables are accepted, and sparse functions of
that many variables are fine. Prime implicants are cheap (0.04 s for a random 12-variable function with
2000 minterms); the minimum cover is the hard part, since finding it is NP-hard. Measured on random
functions (Python 3.13):

| Variables | Minterms set | Time for all minimum forms |
| --- | --- | --- |
| 8 | about 1/3 | under 0.1 s (40 functions), about 20 MB |
| 8 | about 1/2 | up to about 3 s |
| 9 | about 1/3 | under 0.5 s |
| 9 | about 1/2 | over a minute |
| 10 or more | 1/3 or more | usually over a minute |

The number of minimum forms can be huge (86 million for one random 10-variable function); they are
found as combinations of independent parts and printed one at a time, so memory stays small. Use
`--limit N` to print only the first N.

## How to use

You can choose whether you want to run it interactively or not.

To use the interactive mode, run it without arguments: ``python3 main.py``. Each answer is
checked (number of variables 1 to 26, terms between 0 and 2^n - 1) and asked again if it is
not valid.

For non-interactive use, run ``python3 main.py`` with the number of variables as the first
argument, then the minterms, and finally the don't-cares, which are optional.

For example:
``python3 main.py 4 0 1 2 3 4 -d 5 6 7 8``
**4** is the number of variables, the minterms are **{0,1,2,3,4}**, and the dont-cares are **{5,6,7,8}**.

A function without minterms prints `SOP 1: 0`; one that is true everywhere prints `SOP 1: 1`.
`--limit N` prints only the first N minimum sums of products and how many more there are.

## Sample runs

``python3 main.py`` (interactive; 4 variables, minterms `0 1 2 3 6 7 8 9 11 13 14 15`, no don't-cares):

```text
RESULTS:

EPI 1 = AD
EPI 2 = B'C'
EPI 3 = BC

PI 1 = A'B'
PI 2 = A'C
PI 3 = AD
PI 4 = B'C'
PI 5 = B'D
PI 6 = BC
PI 7 = CD

SOP 1: AD + B'C' + BC + A'B'
SOP 2: AD + B'C' + BC + A'C
```

``python3 main.py 4 0 1 2 3 4 -d 8 9 10 11``:

```text
RESULTS:

EPI 1 = B'
EPI 2 = A'C'D'

PI 1 = B'
PI 2 = A'C'D'

SOP 1: B' + A'C'D'
```

``python3 main.py 3 0 4 2 6 7``:

```text
RESULTS:

EPI 1 = C'
EPI 2 = AB

PI 1 = C'
PI 2 = AB

SOP 1: C' + AB
```

## Tests

```sh
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/python -m pytest              # about a minute; add -m "not slow" to skip the exhaustive check
```

The tests compare the prime implicants, essential prime implicants and the full set of minimum
covers with an independent brute-force minimiser (`tests/brute_force.py`) on every function of up
to 3 variables with don't-cares, every function of 4 variables without don't-cares and 1000
random 4-variable functions with don't-cares; check that no result costs more than SymPy's
`SOPform` for random 3 to 6 variable functions; check that the output does not depend on
`PYTHONHASHSEED`; and cover the command line and interactive input checks.
