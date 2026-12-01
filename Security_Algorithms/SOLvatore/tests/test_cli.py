"""The command line."""

import pytest

from solvatore.__main__ import main, parse_bits


def test_bit_lists():
    assert parse_bits("0-3,7, 10-11") == [0, 1, 2, 3, 7, 10, 11]
    assert parse_bits("5") == [5]
    with pytest.raises(ValueError):
        parse_bits("3-1")


def test_balanced(capsys):
    assert main(["balanced", "present", "-r", "9", "-c", "1"]) == 0
    assert "4 balanced bits 0,4,8,12" in capsys.readouterr().out


def test_balanced_with_active_bits(capsys):
    assert main(["balanced", "simon32", "-r", "3", "-a", "1-31"]) == 0
    assert "31 active bits" in capsys.readouterr().out


def test_scan_and_rounds(capsys):
    assert main(["scan", "present", "-r", "9", "-p", "18-21"]) == 0
    out = capsys.readouterr().out
    assert "constant 18 " in out and "constant 19 " in out and "2 distinguisher(s)" in out
    assert main(["rounds", "simon32", "-m", "3"]) == 0
    assert "up to at least 3 rounds" in capsys.readouterr().out


def test_grow(capsys):
    assert main(["grow", "simon32", "-r", "9", "-s", "16", "-b", "2", "-l", "1"]) == 0
    out = capsys.readouterr().out
    assert "1 constant bit(s)" in out and "most constant bits" in out


def test_list_and_errors(capsys):
    assert main(["list"]) == 0
    assert "present" in capsys.readouterr().out
    assert main(["balanced", "no-such-cipher", "-r", "1"]) == 2
