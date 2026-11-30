"""Run the two command-line tools as a user would, headless and from another folder."""

import os
import re
import subprocess
import sys

import pytest

from conftest import PROJECT


def run(script, *args, cwd):
    env = {**os.environ, "MPLBACKEND": "Agg", "PYTHONDONTWRITEBYTECODE": "1"}
    return subprocess.run([sys.executable, str(PROJECT / script), *args], cwd=cwd, env=env,
                          capture_output=True, text=True, timeout=60)


def test_birrt_saves_where_asked(tmp_path, project_untouched):
    target = tmp_path / "plots" / "nested" / "rrt.png"  # parent folders do not exist yet
    proc = run("bi_rrt.py", "-i", "500", "--seed", "4", "--save", str(target), cwd=tmp_path)
    assert proc.returncode == 0, proc.stderr
    assert "seed 4: Path found" in proc.stdout
    assert target.read_bytes()[:8] == b"\x89PNG\r\n\x1a\n"
    assert sorted(p.name for p in tmp_path.rglob("*")) == ["nested", "plots", "rrt.png"]


def test_birrt_without_save_writes_nothing(tmp_path, project_untouched):
    proc = run("bi_rrt.py", "-i", "0", "--seed", "1", cwd=tmp_path)
    assert proc.returncode == 1
    assert "No path found after 0 iterations" in proc.stdout
    assert list(tmp_path.iterdir()) == []


def test_apf_saves_svg_relative_to_cwd(tmp_path, project_untouched):
    proc = run("pf.py", "-g", "1.0", "-f", "p", "--save", "apf.svg", cwd=tmp_path)
    assert proc.returncode == 0, proc.stderr
    assert "Reached the goal" in proc.stdout
    assert (tmp_path / "apf.svg").read_text().lstrip().startswith("<?xml")


def moves(proc):
    return int(re.search(r"in (\d+) moves", proc.stdout).group(1))


def test_apf_grid_option_is_used(tmp_path):
    fine = run("pf.py", "-g", "0.5", cwd=tmp_path)
    coarse = run("pf.py", "-g", "1.0", cwd=tmp_path)
    assert fine.returncode == coarse.returncode == 0
    assert moves(coarse) < moves(fine)


def test_apf_reports_trap(tmp_path, project_untouched):
    proc = run("pf.py", "--scenario", "cup", "-m", "continuous", cwd=tmp_path)
    assert proc.returncode == 1
    assert "Stuck in a local minimum" in proc.stdout


def test_custom_world(tmp_path):
    proc = run("pf.py", "--size", "20", "10", "--obstacles", "10,5,2", "--start", "1", "5", "--goal", "19", "5.5",
               cwd=tmp_path)
    assert proc.returncode == 0, proc.stdout + proc.stderr


@pytest.mark.parametrize(
    "script, args",
    [
        ("pf.py", ["-f", "xyz"]),
        ("pf.py", ["-g", "0"]),
        ("pf.py", ["--start", "7", "5"]),  # inside an obstacle of the default scenario
        ("pf.py", ["--obstacles", "1,2"]),
        ("bi_rrt.py", ["-b", "2"]),
        ("bi_rrt.py", ["-i", "-3"]),
        ("bi_rrt.py", ["--goal", "40", "40"]),
    ],
)
def test_bad_arguments_exit_with_usage_error(tmp_path, script, args):
    proc = run(script, *args, cwd=tmp_path)
    assert proc.returncode == 2
    assert "error:" in proc.stderr
    assert "Traceback" not in proc.stderr
