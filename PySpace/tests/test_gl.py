"""OpenGL checks, run in a subprocess under xvfb-run when there is no display."""

import os
import shutil
import subprocess
import sys

import pytest

os.environ.setdefault("PYGAME_HIDE_SUPPORT_PROMPT", "1")
pygame = pytest.importorskip("pygame")

HERE = os.path.dirname(os.path.abspath(__file__))
HAVE_DISPLAY = bool(os.environ.get("DISPLAY")) or shutil.which("xvfb-run") is not None

pytestmark = [pytest.mark.gl, pytest.mark.skipif(not HAVE_DISPLAY, reason="needs a display or xvfb-run")]


def run_with_display(args, cwd, timeout=300):
    command = [sys.executable, *args]
    if not os.environ.get("DISPLAY"):
        command = ["xvfb-run", "-a", "-s", "-screen 0 1280x1024x24", *command]
    env = dict(os.environ, PYGAME_HIDE_SUPPORT_PROMPT="1")
    env.pop("SDL_VIDEODRIVER", None)  # the dummy driver has no OpenGL
    return subprocess.run(command, cwd=cwd, env=env, capture_output=True, text=True, timeout=timeout,
                          check=False)


def test_every_demo_fractal_compiles_and_draws(tmp_path):
    result = run_with_display([os.path.join(HERE, "gl_check.py")], tmp_path)
    assert result.returncode == 0, result.stdout + result.stderr
    assert result.stdout.count("compiled, linked") == 9, result.stdout


def test_playback_without_recording_and_screenshot_key(tmp_path):
    # p (no recording yet) must not stop the demo; c saves a screenshot; Esc quits
    result = run_with_display([os.path.join(HERE, "demo_check.py"), "p", "c", "escape"], tmp_path)
    assert "No recording found" in result.stdout, result.stdout + result.stderr
    assert "Traceback" not in result.stderr, result.stderr
    assert result.returncode == 0
    image = pygame.image.load(str(tmp_path / "screenshot.png"))
    assert image.get_size() == (640, 480)
    colours = {tuple(image.get_at((x, y)))[:3] for x in range(0, 640, 16) for y in range(0, 480, 16)}
    assert len(colours) > 10, "the screenshot is blank"


def test_record_and_play_back(tmp_path):
    # r starts and stops a recording; p plays it back, saving each frame, then the demo ends
    result = run_with_display([os.path.join(HERE, "demo_check.py"), "r", "r", "p"], tmp_path)
    assert result.returncode == 0, result.stdout + result.stderr
    assert "Finished Recording." in result.stdout
    frames = sorted((tmp_path / "playback").glob("frame*.png"))
    assert [f.name for f in frames] == ["frame0000.png", "frame0001.png"]
    image = pygame.image.load(str(frames[0]))
    colours = {tuple(image.get_at((x, y)))[:3] for x in range(0, 640, 16) for y in range(0, 480, 16)}
    assert len(colours) > 10, "the saved frame is blank"
