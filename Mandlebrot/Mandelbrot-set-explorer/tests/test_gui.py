"""The Tk front end, run under a virtual display (skipped without tkinter or xvfb-run)."""

import multiprocessing
import os
import shutil
import subprocess
import sys

import pytest

tk = pytest.importorskip("tkinter")

HERE = os.path.dirname(os.path.abspath(__file__))


def test_importing_framework_does_not_start_the_app():
    import framework

    assert framework.mouse_buttons("x11", 8.6) == (3, 2)
    assert framework.mouse_buttons("win32", 8.6) == (3, 2)
    assert framework.mouse_buttons("aqua", 8.6) == (2, 3)  # Tk 8.6 on macOS: right button is 2
    assert framework.mouse_buttons("aqua", 9.0) == (3, 2)


def test_command_line_options():
    import framework

    args = framework.parse_args(["-m", "3E-4", "-x", "-0.7", "-y", "0.2", "-he", "50"])
    assert (args.radius, args.x, args.y, args.height, args.width) == (3e-4, -0.7, 0.2, 50, None)
    assert framework.parse_args(["--radius", "0.5"]).radius == 0.5
    assert framework.parse_args([]).out == "output"


@pytest.mark.skipif(shutil.which("xvfb-run") is None and not os.environ.get("DISPLAY"),
                    reason="needs a display or xvfb-run")
@pytest.mark.parametrize("method", multiprocessing.get_all_start_methods())
def test_render_zoom_and_save_with_every_start_method(method, tmp_path):
    command = [sys.executable, os.path.join(HERE, "gui_check.py"), method, str(tmp_path)]
    if not os.environ.get("DISPLAY"):
        command = ["xvfb-run", "-a", *command]
    result = subprocess.run(command, capture_output=True, text=True, timeout=120, check=False)
    assert result.returncode == 0, result.stderr
    saved = sorted(os.listdir(tmp_path))
    # -s saves each of the 3 drawn images (first, zoom in, zoom out) plus palette change and 's'
    assert len(saved) == 5, (saved, result.stdout)
    assert all(name.endswith(".png") and ":" not in name for name in saved)
    from PIL import Image

    with Image.open(tmp_path / saved[0]) as image:
        assert image.size == (80, 60)
        assert len(image.getcolors(10000)) > 10
