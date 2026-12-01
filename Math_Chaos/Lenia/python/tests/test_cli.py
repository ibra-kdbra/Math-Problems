"""The command line interface, run as a subprocess the way a user runs it."""
import subprocess
import sys
from pathlib import Path

from lenia.catalogue import WEB_DATA_PATH, read_catalogue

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
