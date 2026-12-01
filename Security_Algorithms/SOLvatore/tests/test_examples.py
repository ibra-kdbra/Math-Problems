"""The example scripts, run with few rounds."""

import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent / "examples"))

import analysis_optimal  # noqa: E402
import analysis_present  # noqa: E402
import analysis_skinny  # noqa: E402


def test_present_example(capsys):
    assert analysis_present.main(5) == 64
    out = capsys.readouterr().out
    assert out.count("Found distinguisher!") == 64 and "Constant Bits:  1 (0,)" in out
    assert "Balanced Bits:  64 [0, 1, 2" in out


def test_skinny_example(capsys):
    assert analysis_skinny.main(10, 24) is False
    assert "No Distinguisher found!" in capsys.readouterr().out
    assert analysis_skinny.main(3, 24) is True
    assert "Found distinguisher!" in capsys.readouterr().out


def test_optimal_example(capsys):
    assert analysis_optimal.main(8, 1, 1) >= 1
    out = capsys.readouterr().out
    assert "Found distinguisher!" in out and out.rstrip().endswith("Finished Search.")
