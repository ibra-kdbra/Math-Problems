"""The Tk front end: options, button numbers, and a scripted session under a virtual display
(skipped without tkinter, or without a display or xvfb-run)."""

import datetime as dt
import multiprocessing
import os
import shutil
import subprocess
import sys

import pytest

tk = pytest.importorskip("tkinter")

HERE = os.path.dirname(os.path.abspath(__file__))


def test_importing_framework_does_not_open_a_window():
    import framework

    assert framework.mouse_buttons("x11", 8.6) == (3, 2)
    assert framework.mouse_buttons("win32", 8.6) == (3, 2)
    assert framework.mouse_buttons("aqua", 8.6) == (2, 3)  # Tk 8 on macOS: the right button is 2
    assert framework.mouse_buttons("aqua", 9.0) == (3, 2)


def test_command_line_options():
    import framework

    args = framework.parse_args(["-m", "3E-4", "-x", "-0.7", "-y", "0.2", "-he", "50"])
    assert (args.radius, args.x, args.y, args.height, args.width) == (3e-4, -0.7, 0.2, 50, None)
    args = framework.parse_args([])
    assert (args.x, args.y, args.radius, args.iterations) == (-0.75, 0.0, 1.5, 200)
    assert (args.out, args.save, args.noMulti) == ("output", False, False)
    args = framework.parse_args(["--radius", "0.5", "-wi", "320", "-i", "50", "-s", "-nm", "-o", "pics"])
    assert (args.radius, args.width, args.iterations, args.save, args.noMulti, args.out) == (
        0.5, 320, 50, True, True, "pics")
    for bad in (["-i", "0"], ["-r", "0"], ["-wi", "-3"]):
        with pytest.raises(SystemExit):
            framework.parse_args(bad)


def test_default_image_size():
    import framework

    assert framework.default_size(None, None, 1000) == (900, 900)
    assert framework.default_size(None, 50, 1000) == (50, 50)
    assert framework.default_size(80, None, 1000) == (80, 80)
    assert framework.default_size(80, 60, 1000) == (80, 60)


def test_save_names_are_unique_and_portable(tmp_path):
    import framework

    when = dt.datetime(2026, 1, 2, 3, 4, 5)
    first = framework.save_path(str(tmp_path), when)
    assert os.path.basename(first) == "2026-01-02_03-04-05.png"
    open(first, "wb").close()
    second = framework.save_path(str(tmp_path), when)
    assert os.path.basename(second) == "2026-01-02_03-04-05_2.png"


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
    # with save_all, each drawn image is saved: the first view, the zoom in, the zoom out and the
    # new palette; the S key saves one more
    assert len(saved) == 5, (saved, result.stdout)
    assert all(name.endswith(".png") and ":" not in name for name in saved)
    from PIL import Image

    with Image.open(tmp_path / saved[0]) as image:
        assert image.size == (320, 240)
        assert len(image.getcolors(10000)) > 10
    assert "view: -x -0.75 -y 0.0 -r 1.5 -i 120" in result.stdout
    assert "view: -x 0.25 -y -0.75 -r 0.15 -i 120" in result.stdout  # the zoom: the point at (240, 180)


@pytest.mark.skipif(shutil.which("xvfb-run") is None and not os.environ.get("DISPLAY"),
                    reason="needs a display or xvfb-run")
def test_mouse_and_keys_drive_the_window():
    command = [sys.executable, os.path.join(HERE, "gui_drive.py")]
    if not os.environ.get("DISPLAY"):
        command = ["xvfb-run", "-a", *command]
    result = subprocess.run(command, capture_output=True, text=True, timeout=180, check=False)
    assert result.returncode == 0 and "FAIL" not in result.stdout, result.stdout + result.stderr
    assert result.stdout.count("ok   ") >= 17, result.stdout
