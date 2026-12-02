"""Tests for kmap_solver (run with ``python3 -m pytest`` from the project folder)."""

import random
import time
from itertools import product

import pytest

import brute_force
from kmap_solver import KMap


def solve(n, on, dc=()):
    return KMap(n, set(on), set(dc))


def sop_sets(kmap):
    return {frozenset(sop) for sop in kmap.get_all_min_sop_forms()}


def text_sets(kmap):
    return {frozenset(map(kmap.translate_implicant, sop)) for sop in kmap.get_all_min_sop_forms()}


def check_against_brute_force(n, on, dc):
    kmap = solve(n, on, dc)
    assert set(kmap.prime_implicants) == brute_force.prime_implicants(n, on, dc)
    assert set(kmap.essential_prime_implicants) == brute_force.essential_prime_implicants(n, on, dc)
    expected, _ = brute_force.minimum_covers(n, on, dc)
    assert sop_sets(kmap) == expected, (n, sorted(on), sorted(dc))


# --- textbook and README examples -------------------------------------------


def test_wikipedia_example():
    # f(A,B,C,D) = sum m(4,8,10,11,12,15) + d(9,14)
    kmap = solve(4, [4, 8, 10, 11, 12, 15], [9, 14])
    assert {kmap.translate_implicant(p) for p in kmap.essential_prime_implicants} == {"AC", "BC'D'"}
    assert {kmap.translate_implicant(p) for p in kmap.prime_implicants} == {
        "AC", "BC'D'", "AB'", "AD'"}
    assert text_sets(kmap) == {
        frozenset({"AC", "BC'D'", "AB'"}),
        frozenset({"AC", "BC'D'", "AD'"}),
    }


def test_readme_examples():
    assert text_sets(solve(4, [0, 1, 2, 3, 4], [8, 9, 10, 11])) == {frozenset({"B'", "A'C'D'"})}
    assert text_sets(solve(3, [0, 4, 2, 6, 7])) == {frozenset({"C'", "AB"})}
    assert text_sets(solve(4, [0, 1, 2, 3, 4], [5, 6, 7, 8])) == {frozenset({"A'"})}


def test_constant_functions():
    zero = solve(3, [], [1, 5])
    assert zero.get_all_min_sop_forms() == [[]]
    assert zero.translate_sop([]) == "0"
    one = solve(3, range(8))
    assert one.get_all_min_sop_forms() == [["---"]]
    assert one.translate_sop(["---"]) == "1"
    assert solve(2, [1, 2], [0, 3]).get_all_min_sop_forms() == [["--"]]


def test_audit_case_is_minimal_and_complete():
    # Seed-dependent before the fix: one hash order returned C'D + AB' + BC' + A'CD'
    # (9 literals) instead of the 8-literal forms.
    kmap = solve(4, [1, 4, 5, 6, 8, 9, 10, 11, 12, 13], [2, 7])
    assert text_sets(kmap) == {
        frozenset({"C'D", "AB'", "A'B", "AC'"}),
        frozenset({"C'D", "AB'", "A'B", "BC'"}),
    }
    for sop in kmap.get_all_min_sop_forms():
        assert brute_force.cost(sop) == (4, 8)


def test_cyclic_function_returns_every_tie():
    # sum m(0,1,2,5,6,7): the classic cyclic chart with two minimal covers
    kmap = solve(3, [0, 1, 2, 5, 6, 7])
    assert kmap.essential_prime_implicants == []
    assert text_sets(kmap) == {
        frozenset({"A'B'", "BC'", "AC"}),
        frozenset({"A'C'", "B'C", "AB"}),
    }


# --- brute-force cross-checks ------------------------------------------------


@pytest.mark.parametrize("n", [1, 2])
def test_all_functions_with_dont_cares_small(n):
    for labels in product("01d", repeat=2**n):
        on = {i for i, x in enumerate(labels) if x == "1"}
        dc = {i for i, x in enumerate(labels) if x == "d"}
        check_against_brute_force(n, on, dc)


def test_all_three_variable_functions_with_dont_cares():
    for labels in product("01d", repeat=8):  # 3**8 = 6561 functions
        on = {i for i, x in enumerate(labels) if x == "1"}
        dc = {i for i, x in enumerate(labels) if x == "d"}
        check_against_brute_force(3, on, dc)


def test_random_four_variable_functions():
    rng = random.Random(20261130)
    for _ in range(1000):
        labels = [rng.choice("01d") for _ in range(16)]
        on = {i for i, x in enumerate(labels) if x == "1"}
        dc = {i for i, x in enumerate(labels) if x == "d"}
        check_against_brute_force(4, on, dc)


@pytest.mark.slow
def test_all_four_variable_functions_without_dont_cares():
    for bits in range(2**16):
        on = {i for i in range(16) if bits >> i & 1}
        kmap = solve(4, on)
        expected, _ = brute_force.minimum_covers(4, on, ())
        assert sop_sets(kmap) == expected, sorted(on)


# --- independent reference: SymPy's SOPform ----------------------------------


def sympy_cost(n, on, dc):
    sympy = pytest.importorskip("sympy")
    names = sympy.symbols(" ".join(chr(ord("A") + i) for i in range(n)))
    names = names if isinstance(names, tuple) else (names,)
    expr = sympy.SOPform(names, [list(map(int, format(m, f"0{n}b"))) for m in sorted(on)],
                         [list(map(int, format(m, f"0{n}b"))) for m in sorted(dc)])
    if expr in (sympy.true, sympy.false):
        return (int(expr == sympy.true), 0), expr, names
    terms = expr.args if isinstance(expr, sympy.Or) else (expr,)
    lits = sum(len(t.args) if isinstance(t, sympy.And) else 1 for t in terms)
    return (len(terms), lits), expr, names


@pytest.mark.parametrize("n", [3, 4, 5, 6])
def test_never_worse_than_sympy_sopform(n):
    sympy = pytest.importorskip("sympy")
    rng = random.Random(n)
    for _ in range(60):
        labels = [rng.choice("01d") for _ in range(2**n)]
        on = {i for i, x in enumerate(labels) if x == "1"}
        dc = {i for i, x in enumerate(labels) if x == "d"}
        reference, expr, names = sympy_cost(n, on, dc)
        evaluate = sympy.lambdify(names, expr)
        # SymPy's form is correct on the care set ...
        for m in set(range(2**n)) - dc:
            assert bool(evaluate(*(bit == "1" for bit in format(m, f"0{n}b")))) == (m in on)
        # ... and every form returned here is correct and no more expensive
        kmap = solve(n, on, dc)
        for sop in kmap.get_all_min_sop_forms():
            assert brute_force.cost(sop) <= reference
            covered = set().union(*(brute_force.cube_points(term) for term in sop))
            assert on <= covered <= on | dc


# --- determinism, size and input validation ----------------------------------


def test_output_is_deterministic_across_hash_seeds():
    import os
    import subprocess
    import sys

    here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    outputs = set()
    for seed in range(0, 41, 4):
        env = dict(os.environ, PYTHONHASHSEED=str(seed))
        result = subprocess.run(
            [sys.executable, "main.py", "4", "1", "4", "5", "6", "8", "9", "10", "11", "12", "13",
             "-d", "2", "7"],
            cwd=here, env=env, capture_output=True, text=True, check=True)
        outputs.add(result.stdout)
    assert len(outputs) == 1


@pytest.mark.parametrize("seed", range(5))
def test_eight_variable_random_function_is_fast(seed):
    rng = random.Random(seed)
    on = {m for m in range(256) if rng.random() < 1 / 3}
    start = time.perf_counter()
    kmap = solve(8, on)
    sops = kmap.get_all_min_sop_forms()
    assert time.perf_counter() - start < 5
    assert len(sops) == kmap.count_min_sop_forms() == len({frozenset(sop) for sop in sops})
    assert all(kmap.is_covering_all_minterms(sop) for sop in sops)
    assert len({brute_force.cost(sop) for sop in sops}) == 1


def test_huge_numbers_of_minimum_forms_are_counted_without_listing_them():
    # The cyclic 3-variable chart sum m(0,1,2,5,6,7) (2 minimum covers) repeated
    # under the 16 even-parity values of 5 more variables: no two copies touch, so
    # there are 2**16 minimum forms of 16 * 3 terms with 5 + 2 literals each.
    blocks = [b for b in range(32) if bin(b).count("1") % 2 == 0]
    on = {block << 3 | m for block in blocks for m in (0, 1, 2, 5, 6, 7)}
    kmap = solve(8, on)
    assert kmap.count_min_sop_forms() == 2**16
    first = next(kmap.iter_min_sop_forms())
    assert brute_force.cost(first) == (48, 48 * 7)
    assert kmap.is_covering_all_minterms(first)


def test_many_variables_with_sparse_minterms():
    kmap = solve(26, [0, 1, 2**25, 2**26 - 1])
    assert sop_sets(kmap) == {frozenset({"0" * 25 + "-", "-" + "0" * 25, "1" * 26})}
    assert kmap.translate_implicant("1" * 26) == "ABCDEFGHIJKLMNOPQRSTUVWXYZ"


@pytest.mark.parametrize("n, on, dc", [
    (0, [0], []), (27, [0], []), (3, [9], []), (3, [1], [8]), (3, [-1], []), (3, [1], [1]),
])
def test_invalid_input_is_rejected(n, on, dc):
    with pytest.raises(ValueError):
        solve(n, on, dc)
