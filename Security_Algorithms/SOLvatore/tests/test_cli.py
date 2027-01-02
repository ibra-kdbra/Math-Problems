"""The command line."""

import json
import os
import stat

import pytest

from solvatore.__main__ import main, parse_bits
from solvatore.bits import compact
from solvatore.cli import write_json_atomically
from solvatore.progress import Progress, format_duration


def test_bit_lists():
    assert parse_bits("0-3,7, 10-11") == [0, 1, 2, 3, 7, 10, 11]
    assert parse_bits("5") == [5]
    assert parse_bits("") == []
    assert compact([0, 1, 2, 5, 7, 8]) == "0-2,5,7-8" and compact([]) == "-"
    for bad in ("3-1", "a", "1-b", "-4", "0-99999999999", "1,,x"):
        with pytest.raises(ValueError):
            parse_bits(bad)


def test_balanced(capsys):
    assert main(["balanced", "present", "-r", "9", "-c", "1"]) == 0
    assert "4 balanced bits 0,4,8,12" in capsys.readouterr().out


def test_balanced_with_active_bits(capsys):
    assert main(["balanced", "simon32", "-r", "3", "-a", "1-31"]) == 0
    assert "31 active bits" in capsys.readouterr().out


def test_balanced_json_and_report_file(capsys, tmp_path):
    report = tmp_path / "report.json"
    assert main(["balanced", "present", "-r", "9", "-c", "1", "--json", "-o", str(report)]) == 0
    line = json.loads(capsys.readouterr().out)
    assert line["balanced"] == [0, 4, 8, 12] and line["constant"] == [1] and line["rounds"] == 9
    saved = json.loads(report.read_text())
    assert saved["command"] == "balanced" and saved["records"][0]["balanced"] == [0, 4, 8, 12]
    assert not list(tmp_path.glob("*.tmp"))


@pytest.mark.skipif(os.name == "nt", reason="Windows has no umask")
@pytest.mark.parametrize("mask, mode", [(0o022, 0o644), (0o077, 0o600)])
def test_a_report_follows_the_umask(tmp_path, mask, mode):
    before = os.umask(mask)
    try:
        write_json_atomically(tmp_path / "report.json", {})
        assert os.umask(mask) == mask  # unchanged
    finally:
        os.umask(before)
    assert stat.S_IMODE((tmp_path / "report.json").stat().st_mode) == mode


def test_scan_and_rounds(capsys):
    assert main(["scan", "present", "-r", "9", "-p", "18-21"]) == 0
    out = capsys.readouterr().out
    assert "constant 18 " in out and "constant 19 " in out and "2 distinguisher(s)" in out
    assert main(["rounds", "simon32", "-m", "3"]) == 0
    assert "up to at least 3 rounds" in capsys.readouterr().out


def test_scan_json_lines_with_symmetry(capsys):
    assert main(["scan", "simon32", "-r", "10", "--json"]) == 0
    records = [json.loads(line) for line in capsys.readouterr().out.splitlines()]
    assert records[-1]["type"] == "summary" and records[-1]["distinguishers"] == 32
    assert [r["constant"] for r in records[:-1]] == [[i] for i in range(32)]


def test_rounds_jobs(capsys):
    assert main(["rounds", "toy", "-m", "6", "-j", "2"]) == 0
    assert "longest distinguisher with 1 constant bit(s): 4 rounds" in capsys.readouterr().out


def test_scan_jobs(capsys):
    assert main(["scan", "toy", "-r", "2", "-j", "2"]) == 0
    assert "16 distinguisher(s)" in capsys.readouterr().out


def test_grow(capsys):
    assert main(["grow", "simon32", "-r", "9", "-s", "16", "-b", "2", "-l", "1"]) == 0
    out = capsys.readouterr().out
    assert "1 constant bit(s)" in out and "most constant bits" in out


def test_reach(capsys):
    assert main(["reach", "present", "-r", "1", "--start", "0-63", "--end", "0-63"]) == 0
    assert "a division trail exists" in capsys.readouterr().out
    assert main(["reach", "present", "-r", "1", "--start", "0", "--end", "0-63"]) == 0
    assert "no division trail" in capsys.readouterr().out


def test_list_info_and_aliases(capsys):
    assert main(["list"]) == 0
    out = capsys.readouterr().out
    assert "present" in out and "qarma64-s1" in out and "aliases:" in out
    assert main(["list", "--family", "Feistel", "--json"]) == 0
    rows = json.loads(capsys.readouterr().out)
    assert {r["name"] for r in rows} >= {"simon32", "lblock"} and all("Feistel" in r["family"] for r in rows)
    assert main(["info", "simon"]) == 0
    out = capsys.readouterr().out
    assert "simon32" in out and "symmetries" in out
    assert main(["info", "present", "--json"]) == 0
    info = json.loads(capsys.readouterr().out)
    assert info["state_bits"] == 64 and info["checked"] == "published test vectors"


@pytest.mark.parametrize("argv", [
    ["balanced", "no-such-cipher", "-r", "1"],
    ["balanced", "presnt", "-r", "1"],
    ["balanced", "present", "-r", "1", "-c", "64"],
    ["balanced", "present", "-r", "1", "-a", "0-70"],
    ["scan", "present", "-r", "1", "-k", "70"],
    ["scan", "keccak1600", "-r", "1", "-k", "8", "--no-symmetry"],
    ["balanced", "present", "-r", "1", "-c", "1", "-o", "/nonexistent/dir/out.json"],
])
def test_errors_are_reported_not_raised(argv, capsys):
    assert main(argv) == 2
    assert capsys.readouterr().err.startswith("error:")


def test_argument_validation_exits_with_usage_error(capsys):
    for argv in (["balanced", "present", "-r", "100000"], ["balanced", "present", "-r", "x"],
                 ["balanced", "present", "-r", "1", "-c", "3-1"], ["scan", "present", "-r", "1", "-j", "999"],
                 ["balanced", "present", "-r", "1", "-c", "1", "-a", "2"]):
        with pytest.raises(SystemExit) as raised:
            main(argv)
        assert raised.value.code == 2
    capsys.readouterr()


def test_hint_for_a_misspelled_name(capsys):
    main(["info", "presnt"])
    assert "did you mean present" in capsys.readouterr().err


def test_progress_lines():
    class Stream:
        def __init__(self):
            self.text = ""

        def write(self, text):
            self.text += text

        def flush(self):
            pass

    stream = Stream()
    progress = Progress("scan", True, stream, interval=0.0)
    progress.update(1, 4)
    progress.update(4, 4)
    assert "scan: 1/4 (25%)" in stream.text and "scan: 4/4 (100%)" in stream.text and "eta" in stream.text
    quiet = Stream()
    Progress("scan", False, quiet).update(1, 2)
    assert quiet.text == ""
    assert format_duration(5) == "5s" and format_duration(65) == "1m05s" and format_duration(3700) == "1h01m"


def test_progress_line_is_rewritten_and_cleared_on_a_terminal():
    class Terminal:
        text = ""

        def isatty(self):
            return True

        def write(self, text):
            self.text += text

        def flush(self):
            pass

    stream = Terminal()
    progress = Progress("scan", True, stream, interval=0.0)
    progress.update(1, 2)
    assert stream.text.startswith("\rscan: 1/2")
    progress.clear()
    assert stream.text.endswith("\r\x1b[K")
    before = stream.text
    progress.clear()                     # nothing left to erase
    assert stream.text == before
