"""Symmetries, the scan over constant bits and the parallel scan."""

import pytest

from solvatore import IntegralSearch, parallel
from solvatore.ciphers import get
from solvatore.primitive import Primitive
from solvatore.symmetry import SymmetryGroup, close_group


def test_group_closure_of_a_rotation():
    rotation = tuple((i + 1) % 8 for i in range(8))
    group = close_group([rotation], 8)
    assert len(group) == 8 and group[0] == tuple(range(8))


def test_symmetry_group_orbits():
    rotation = [(i + 1) % 4 if i < 4 else 4 + (i - 3) % 4 for i in range(8)]
    group = SymmetryGroup([rotation], 8, range(8))
    assert group.images([0]) == [(0,), (1,), (2,), (3,)]
    assert group.is_representative((0,)) and not group.is_representative((1,))
    assert group.expand((0,), (1, 5))[1] == ((1,), (2, 6))
    # a pool that the symmetry does not preserve switches it off
    assert len(SymmetryGroup([rotation], 8, [0, 1])) == 1


def test_add_symmetry_rejects_wrong_permutations():
    primitive = Primitive("t", 4)
    primitive.xor(0, 1)
    with pytest.raises(ValueError):
        primitive.add_symmetry([1, 2, 3, 0])
    with pytest.raises(ValueError):
        primitive.add_symmetry([0, 0, 1, 2])


@pytest.mark.parametrize("name", ["simon32", "simeck32", "keccak50", "keccak1600", "ascon"])
def test_declared_symmetries_hold(name):
    primitive = get(name)
    assert primitive.symmetries
    for mapping in primitive.symmetries:
        primitive.add_symmetry(mapping, trials=8)


def test_symmetric_scan_equals_full_scan():
    search = IntegralSearch(get("simon32"), 9)
    reduced = list(search.distinguishers(9, 1))
    full = list(search.distinguishers(9, 1, symmetry=False))
    assert sorted(reduced, key=lambda d: d.constant) == full
    assert len(full) == 32


def test_symmetric_scan_with_two_constants():
    search = IntegralSearch(get("simeck32"), 6)
    reduced = list(search.distinguishers(6, 2, range(0, 16)))
    full = list(search.distinguishers(6, 2, range(0, 16), symmetry=False))
    assert sorted(reduced, key=lambda d: d.constant) == full


def test_scan_limit():
    search = IntegralSearch(get("toy"), 1)
    with pytest.raises(ValueError, match="more than the limit"):
        search.candidate_sets(8, max_sets=100)
    with pytest.raises(ValueError):
        search.candidate_sets(17)


def test_parallel_scan_equals_sequential_scan():
    primitive = get("present")
    sequential = list(parallel.scan(primitive, 4, 1, jobs=1))
    assert len(sequential) == 64
    assert list(parallel.scan(primitive, 4, 1, jobs=2)) == sequential


def test_progress_callback():
    calls = []
    list(parallel.scan(get("toy"), 2, 1, jobs=1, progress=lambda done, total: calls.append((done, total))))
    assert calls[-1] == (16, 16)
