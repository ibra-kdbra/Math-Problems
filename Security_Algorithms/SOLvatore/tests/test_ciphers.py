"""Every cipher model imports on Python 3 and can be turned into a SAT model."""

import importlib
import pathlib

import pytest

from cipher_description import CipherDescription
from solvatore import Solvatore

CIPHER_DIR = pathlib.Path(__file__).resolve().parent.parent / "ciphers"
MODULES = sorted(p.stem for p in CIPHER_DIR.glob("*.py") if p.stem != "__init__")


def test_all_cipher_modules_are_found():
    assert len(MODULES) == 41   # 42 files with __init__.py


@pytest.mark.parametrize("name", MODULES)
def test_module_imports(name):
    importlib.import_module("ciphers." + name)


def module_descriptions():
    """(label, CipherDescription) for every description a module defines at import time."""
    found = []
    for name in MODULES:
        module = importlib.import_module("ciphers." + name)
        for attribute, value in sorted(vars(module).items()):
            if isinstance(value, CipherDescription):
                found.append(("{}.{}".format(name, attribute), value))
    return found


def generated_descriptions():
    """Descriptions that are only built by calling a generator function."""
    from ciphers import chacha, kreyvium, mantis, photon, prince, sparx, speck

    return [
        ("speck32", speck.generate_speck_version(16, 7, 2)),
        ("speck64", speck.generate_speck_version(32, 8, 3)),
        ("sparx64", sparx.sparx_version(64, 1, 3)),
        ("sparx128", sparx.sparx_version(128, 1, 4)),
        ("prince", prince.generate_Prince_version(1, 1)),
        ("mantis", mantis.generate_Mantis_version(1, 1)),
        ("photon100", photon.generate_photon_version(100)),
        ("chacha", chacha.generate_chacha(1)),
        ("kreyvium", kreyvium.generate_Kreyvium_version(1)),
    ]


@pytest.mark.parametrize("label,cipher", module_descriptions() + generated_descriptions(),
                         ids=lambda value: value if isinstance(value, str) else "")
def test_one_round_model_builds(label, cipher):
    solver = Solvatore()
    solver.load_cipher(cipher)
    solver.set_rounds(1)
    # building the clauses and one solver call must work; the answer itself is not checked here
    assert isinstance(solver.is_bit_balanced(0, 1, range(1, cipher.state_size)), bool)


@pytest.mark.slow
def test_misty_model_builds():
    from ciphers import misty

    cipher = misty.generate_misty(1)
    solver = Solvatore()
    solver.load_cipher(cipher)
    solver.set_rounds(1)
    solver.is_bit_balanced(0, 1, range(1, cipher.state_size))
