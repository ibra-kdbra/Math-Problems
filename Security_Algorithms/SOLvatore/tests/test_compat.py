"""The script-style interface (``CipherDescription`` and ``Solvatore``)."""

import pytest

from solvatore.ciphers import spn
from solvatore.compat import CipherDescription, Solvatore

PERMUTATION_CYCLES = []
seen = set()
for start in range(64):
    if start in seen:
        continue
    cycle, i = [], start
    while i not in seen:
        seen.add(i)
        cycle.append(i)
        i = 63 if i == 63 else 16 * i % 63
    if len(cycle) > 1:
        PERMUTATION_CYCLES.append([f"s{b}" for b in cycle])


def present_description():
    present = CipherDescription(64, "PRESENT")
    present.add_sbox("S-box", spn.PRESENT_SBOX)
    for i in range(16):
        bits = [f"s{4 * i + k}" for k in range(4)]
        present.apply_sbox("S-box", bits, bits)
    for cycle in PERMUTATION_CYCLES:
        present.apply_permutation(cycle)
    return present


def test_present_through_the_script_interface():
    solver = Solvatore()
    solver.load_cipher(present_description())
    solver.set_rounds(9)
    active = {i for i in range(64) if i != 1}
    assert [b for b in range(64) if solver.is_bit_balanced(b, 9, active)] == [0, 4, 8, 12]
    assert solver.is_reachable(active, [2], 9)
    assert solver.is_bit_balanced(0, 10 - 1, map(int, active))      # any iterable works


def test_description_matches_the_present_model():
    from solvatore.primitive import bits_of
    description = present_description().primitive
    reference = spn.present()
    state = bits_of(0x0123456789ABCDEF, 64)
    assert description.evaluate_round(state) == reference.evaluate_round(state)


def test_distinguisher_exists_and_reload():
    solver = Solvatore()
    solver.load_cipher(spn.toy())
    solver.set_rounds(2)
    exists, (constant, balanced) = solver.distinguisher_exists(2)
    assert exists and 0 <= constant < 16 and 0 <= balanced < 16
    solver.load_cipher(present_description())
    solver.set_rounds(3)
    assert solver._model().size == 64
    assert solver.is_bit_balanced(0, 3, range(64))           # the whole codebook sums to zero


def test_input_validation():
    description = CipherDescription(8)
    with pytest.raises(ValueError):
        description.apply_permutation(["s0", "s9"])
    with pytest.raises(ValueError):
        description.apply_permutation(["x1", "s2"])
    with pytest.raises(KeyError):
        description.apply_sbox("missing", ["s0"], ["s0"])
    with pytest.raises(ValueError):
        description.add_sbox("bad", [1, 2, 3])
    with pytest.raises(RuntimeError):
        Solvatore().set_rounds(3)
