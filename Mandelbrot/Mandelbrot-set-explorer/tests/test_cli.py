"""The command line, the `mandelbrot` module and headless rendering (no window needed)."""

import importlib
import json
import os
import subprocess
import sys

import framework
import numpy as np
import pytest
import render

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)


def test_importing_framework_needs_no_tkinter_or_display():
    code = ("import sys; sys.modules['tkinter'] = None; import framework; "
            "framework.parse_args([]); print('ok')")
    result = subprocess.run([sys.executable, "-c", code], cwd=ROOT, capture_output=True, text=True, check=False)
    assert result.stdout.strip() == "ok", result.stderr


def test_new_options():
    args = framework.parse_args(["--palette", "fire", "--no-smooth", "--workers", "2", "--render", "x.png"])
    assert (args.palette, args.smooth, args.workers, args.render) == ("fire", False, 2, "x.png")
    args = framework.parse_args([])
    assert (args.palette, args.smooth, args.workers, args.render) == ("random", True, None, None)
    assert framework.parse_args(["--smooth"]).smooth is True


@pytest.mark.parametrize("bad", [
    ["-i", "0"], ["-i", "2000000"], ["-r", "0"], ["-r", "-1"], ["-r", "1e-20"], ["-r", "9"], ["-wi", "-3"],
    ["-wi", "20000"], ["-wi", "10000", "-he", "10000"], ["-x", "5"], ["-y", "-9"], ["-x", "nan"],
    ["--workers", "0"], ["--workers", "999"], ["--palette", "plaid"], ["--palette", "/no/such/file.json"],
])
def test_bad_options_are_refused(bad):
    with pytest.raises(SystemExit):
        framework.parse_args(bad)


def test_palette_option_accepts_a_palette_file(tmp_path):
    from palette import preset_palette, save_palette

    path = tmp_path / "mine.json"
    save_palette(path, preset_palette("ice"))
    assert framework.parse_args(["--palette", str(path)]).palette == str(path)
    path.write_text("{}")
    with pytest.raises(SystemExit):
        framework.parse_args(["--palette", str(path)])


def test_help_lists_every_option(capsys):
    with pytest.raises(SystemExit) as stop:
        framework.parse_args(["--help"])
    assert stop.value.code == 0
    text = capsys.readouterr().out
    for option in ["--iterations", "-x", "-y", "--radius", "--magnification", "--width", "--height", "--save", "--out",
                   "--noMulti", "--workers", "--seed", "--palette", "--smooth", "--render", "examples"]:
        assert option in text, option


def test_render_to_file_is_headless_repeatable_and_respects_the_view(tmp_path):
    from PIL import Image

    out = tmp_path / "sub" / "a.png"
    args = framework.parse_args(["--render", str(out), "-wi", "120", "-he", "80", "-x", "-0.7436", "-y", "0.1318",
                                 "-r", "3e-3", "-i", "400", "--palette", "fire", "-nm"])
    framework.render_to_file(args, str(out))
    with Image.open(out) as image:
        assert image.size == (120, 80)
        first = np.asarray(image).copy()
    framework.render_to_file(args, str(out))
    with Image.open(out) as image:
        assert np.array_equal(np.asarray(image), first)
    # the picture is the smooth rendering of that view in the fire palette
    from palette import paint, preset_palette

    view = render.View(x=-0.7436, y=0.1318, radius=3e-3, width=120, height=80, iterations=400)
    assert np.array_equal(first, paint(render.smooth_escape_times(view), preset_palette("fire")))


def test_command_line_render_runs_as_a_script(tmp_path):
    out = tmp_path / "b.png"
    result = subprocess.run([sys.executable, os.path.join(ROOT, "framework.py"), "--render", str(out), "-wi", "64",
                             "-he", "48", "-i", "80", "--seed", "2", "-nm"], capture_output=True, text=True,
                            check=False, cwd=tmp_path)
    assert result.returncode == 0, result.stderr
    assert out.exists() and "saved" in result.stdout


def test_the_mandelbrot_module_exports_the_explorer_api():
    m = importlib.import_module("mandelbrot")
    assert m.Mandelbrot is render.View is m.View
    assert m.escape_time is render.escape_time and m.escape_times is render.escape_times
    assert m.INSIDE == -1 and m.BAILOUT == 4.0
    assert m.Renderer is render.Renderer and m.known_inside is render.known_inside
    for name in m.__all__:
        assert hasattr(m, name), name
    # the documented behaviour of the names
    assert m.escape_time(2, 0, 100) == 2 and m.escape_time(0, 0, 100) == m.INSIDE
    view = m.Mandelbrot(width=20, height=10, iterations=50)
    counts = m.escape_times(view)
    assert counts.shape == (10, 20) and (counts == m.INSIDE).any()
    palette = m.random_palette()
    assert m.colorize(counts, palette).shape == (10, 20, 3)


def test_palette_files_are_plain_json(tmp_path):
    from palette import preset_palette, save_palette

    save_palette(tmp_path / "p.json", preset_palette("grey"))
    document = json.loads((tmp_path / "p.json").read_text())
    assert set(document) == {"format", "colours"}
