"""Command-line and interactive behaviour of main.py."""

import os
import subprocess
import sys

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def run(args, stdin=""):
    return subprocess.run([sys.executable, "main.py", *args], cwd=HERE, input=stdin,
                          capture_output=True, text=True, check=False)


def sops(stdout):
    return [line.split(": ", 1)[1] for line in stdout.splitlines() if line.startswith("SOP ")]


def test_batch_mode_readme_example():
    result = run(["4", "0", "1", "2", "3", "4", "-d", "8", "9", "10", "11"])
    assert result.returncode == 0
    assert sops(result.stdout) == ["B' + A'C'D'"]


def test_batch_mode_rejects_out_of_range_terms():
    for args in (["3", "1", "9"], ["3", "1", "-d", "8"], ["27", "1"], ["0", "0"], ["3", "x"]):
        result = run(args)
        assert result.returncode == 2, args
        assert "error" in result.stderr


def test_overlapping_minterms_and_dont_cares_are_rejected():
    result = run(["3", "1", "2", "-d", "2"])
    assert result.returncode != 0 and "not disjoint" in result.stderr


def test_interactive_mode_rejects_out_of_range_minterm_and_asks_again():
    result = run([], stdin="3\n1 9\n1\n\n")
    assert result.returncode == 0
    assert "9 is out of range" in result.stdout
    assert sops(result.stdout) == ["A'B'C"]


def test_interactive_mode_rejects_bad_variable_count():
    result = run([], stdin="27\n0\n2\n1\n\n")
    assert result.stdout.count("error:") == 2
    assert sops(result.stdout) == ["A'B"]


def test_interactive_mode_stops_cleanly_at_end_of_input():
    result = run([], stdin="3\n1 9\n")
    assert result.returncode == 1
    assert "input ended" in result.stderr
    assert "Traceback" not in result.stderr


def test_function_without_minterms_prints_zero():
    assert sops(run([], stdin="3\n\n1\n").stdout) == ["0"]
    assert sops(run(["3", "-d", "1"]).stdout) == ["0"]


def test_limit_prints_the_first_forms_and_the_number_left():
    args = ["4", "0", "1", "2", "3", "6", "7", "8", "9", "11", "13", "14", "15"]
    everything = sops(run(args).stdout)
    assert everything == ["AD + B'C' + BC + A'B'", "AD + B'C' + BC + A'C"]
    limited = run([*args, "--limit", "1"]).stdout
    assert sops(limited) == everything[:1]
    assert "... and 1 more minimum sums of products" in limited
    assert run([*args, "--limit", "-1"]).returncode == 2
