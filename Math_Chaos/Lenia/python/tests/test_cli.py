"""The command line interface, run as a subprocess the way a user runs it."""
import subprocess

import pytest
import sys
from pathlib import Path

from lenia.catalogue import CATALOGUE_PATH, WEB_DATA_PATH, read_catalogue

PYTHON_DIR = Path(__file__).resolve().parents[1]


def lenia(*args, check=True):
    return subprocess.run([sys.executable, "-m", "lenia", *args], cwd=PYTHON_DIR, capture_output=True, text=True,
                          check=check, timeout=300)


def test_list_shows_every_creature():
    out = lenia("list").stdout
    for creature in read_catalogue():
        assert creature.id in out


def test_run_writes_png_and_gif(tmp_path):
    creature = read_catalogue()[0]
    png, gif = tmp_path / "end.png", tmp_path / "movie.gif"
    out = lenia("run", creature.id, "--steps", "40", "--report", "20", "--size", "96",
                "--png", str(png), "--gif", str(gif), "--frames", "8").stdout
    assert "    40 " in out
    assert png.read_bytes()[:8] == b"\x89PNG\r\n\x1a\n"
    assert gif.read_bytes()[:6] == b"GIF89a"


def test_run_a_soup_with_rule_options():
    out = lenia("run", "--steps", "20", "--size", "64", "-R", "8", "--mu", "0.2", "--sigma", "0.03",
                "--peaks", "0.5,1", "--kernel", "exponential", "--growth", "gaussian").stdout
    assert '"peaks": [0.5, 1.0]' in out and '"kernel": "exponential"' in out


def test_unknown_creature_is_an_error():
    done = lenia("run", "no-such-creature", check=False)
    assert done.returncode == 2 and "no creature named" in done.stderr


def test_discover_and_export(tmp_path):
    out_file = tmp_path / "found.json"
    out = lenia("discover", "--seeds", "2", "--steps", "60", "--size", "64", "--out", str(out_file)).stdout
    assert "soups:" in out and out_file.exists()
    js = tmp_path / "creatures.js"
    lenia("export-js", "--out", str(js))
    assert js.read_text(encoding="utf-8") == WEB_DATA_PATH.read_text(encoding="utf-8")


def test_list_filters_and_show():
    out = lenia("list", "--kind", "rotator").stdout
    assert "rotator" in out and "glider" not in out
    out = lenia("list", "--family", "life").stdout
    assert "life-glider" in out and "comet" not in out
    out = lenia("show", "comet").stdout
    assert "glider" in out and "polynomial" in out and "@" in out


def test_run_writes_statistics_and_3d_figures(tmp_path):
    files = {k: tmp_path / f"{k}.png" for k in ("stats", "traj", "surf", "over")}
    csv = tmp_path / "s.csv"
    lenia("run", "comet", "--steps", "60", "--size", "64", "--csv", str(csv), "--stats-png", str(files["stats"]),
          "--trajectory", str(files["traj"]), "--surface", str(files["surf"]), "--field", "growth",
          "--overview", str(files["over"]), "--axes", "mass,speed,area", "--stat-names", "mass,rotation")
    for path in files.values():
        assert path.read_bytes()[:8] == b"\x89PNG\r\n\x1a\n"
    lines = csv.read_text().splitlines()
    assert len(lines) == 1 + 1 + 12 and lines[0].startswith("step,time,mass")


def test_life_rule_from_the_command_line():
    out = lenia("run", "life-glider", "--steps", "8", "--size", "16", "--report", "4").stdout
    assert '"kernel": "life"' in out and "     8 " in out


@pytest.mark.parametrize("args, message", [
    (["run", "comet", "--mu", "7"], "mu must be between"),
    (["run", "comet", "--size", "1"], "size must be between"),
    (["run", "comet", "--peaks", "a,b"], "peaks"),
    (["run", "comet", "--stat-names", "nope", "--stats-png", "x.png", "--steps", "5"], "unknown statistic"),
    (["discover", "--seeds", "0"], "between 1 and"),
])
def test_bad_options_give_clear_errors(args, message):
    done = lenia(*args, check=False)
    assert done.returncode == 2 and message in done.stderr and "Traceback" not in done.stderr


def test_validate_merge_and_life(tmp_path):
    life = tmp_path / "life.json"
    lenia("life", "--out", str(life))
    out = lenia("validate", str(life)).stdout
    assert "9 creature(s)" in out
    merged = tmp_path / "merged.json"
    lenia("merge", str(life), str(CATALOGUE_PATH), "--out", str(merged))
    assert len(read_catalogue(merged)) == len(read_catalogue())     # same ids: later files replace earlier ones
    bad = tmp_path / "bad.json"
    bad.write_text("{}")
    done = lenia("validate", str(bad), check=False)
    assert done.returncode == 2 and "not a" in done.stderr


def test_gallery(tmp_path):
    png = tmp_path / "g.png"
    lenia("gallery", "--png", str(png), "--kind", "rotator", "--steps", "10", "--columns", "3")
    assert png.read_bytes()[:8] == b"\x89PNG\r\n\x1a\n"
