"""OpenGL checks, each run in a subprocess, under xvfb-run when there is no display."""

import os
import shutil
import subprocess
import sys

import pytest

os.environ.setdefault("PYGAME_HIDE_SUPPORT_PROMPT", "1")
pygame = pytest.importorskip("pygame")

HERE = os.path.dirname(os.path.abspath(__file__))
DEMO = os.path.join(os.path.dirname(HERE), "ray_marcher_demo.py")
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


def colour_count(image):
    width, height = image.get_size()
    return len({tuple(image.get_at((x, y)))[:3] for x in range(0, width, 16) for y in range(0, height, 16)})


def test_every_example_and_render_option_compiles_and_draws(tmp_path):
    result = run_with_display([os.path.join(HERE, "gl_check.py")], tmp_path)
    assert result.returncode == 0, result.stdout + result.stderr
    assert result.stdout.count("compiled, linked") == 16, result.stdout
    assert result.stdout.count("variant ") == 7, result.stdout


def test_gpu_matches_the_python_evaluator(tmp_path):
    result = run_with_display([os.path.join(HERE, "gpu_probe.py")], tmp_path)
    if result.returncode == 2:
        pytest.skip("this OpenGL context has no float framebuffers")
    assert result.returncode == 0, result.stdout + result.stderr
    assert result.stdout.count(" agree on ") == 9, result.stdout


def test_render_option_writes_one_frame(tmp_path):
    result = run_with_display([DEMO, "menger", "--size", "200x150", "--render", "menger.png"], tmp_path)
    assert result.returncode == 0, result.stdout + result.stderr
    image = pygame.image.load(str(tmp_path / "menger.png"))
    assert image.get_size() == (200, 150)
    assert colour_count(image) > 10


def test_playback_without_recording_and_screenshot_key(tmp_path):
    # p (no recording yet) must not stop the demo; c saves a screenshot; Esc quits
    result = run_with_display([os.path.join(HERE, "demo_check.py"), "p", "c", "escape"], tmp_path)
    assert "No recording found" in result.stdout, result.stdout + result.stderr
    assert "Traceback" not in result.stderr, result.stderr
    assert result.returncode == 0
    image = pygame.image.load(str(tmp_path / "screenshot.png"))
    assert image.get_size() == (640, 480)
    assert colour_count(image) > 10, "the screenshot is blank"


def test_record_and_play_back(tmp_path):
    # r starts and r stops a recording (one frame); p plays it back at two frames per
    # recorded frame, saving each, and then the demo ends
    result = run_with_display([os.path.join(HERE, "demo_check.py"), "r", "r", "p"], tmp_path)
    assert result.returncode == 0, result.stdout + result.stderr
    assert "Finished Recording." in result.stdout
    frames = sorted((tmp_path / "playback").glob("frame*.png"))
    assert [f.name for f in frames] == ["frame0000.png", "frame0001.png"]
    image = pygame.image.load(str(frames[0]))
    assert colour_count(image) > 10, "the saved frame is blank"
    assert (tmp_path / "recording.npy").is_file() and (tmp_path / "rec_vars.npy").is_file()


def test_tone_mapping_on_the_gpu_matches_the_reference_curve(tmp_path):
    result = run_with_display([os.path.join(HERE, "tone_check.py")], tmp_path)
    assert result.returncode == 0, result.stdout + result.stderr
    assert result.stdout.count(" ok") == 3, result.stdout


def test_overlay_pieces_draw_what_they_should(tmp_path):
    result = run_with_display([os.path.join(HERE, "overlay_check.py")], tmp_path)
    assert result.returncode == 0, result.stdout + result.stderr
    assert result.stdout.count(" ok") == 5, result.stdout


def test_scene_switch_tone_mapping_help_and_stats_keys(tmp_path):
    # F1 and H toggle the help, F3 the statistics; N and B switch scenes and T the tone mapping
    result = run_with_display([os.path.join(HERE, "demo_check.py"), "f1", "f3", "n", "t", "b", "h", "c", "escape"],
                              tmp_path)
    assert result.returncode == 0, result.stdout + result.stderr
    assert "Traceback" not in result.stderr, result.stderr
    assert result.stdout.count("Scene: ") == 2, result.stdout
    assert "Tone mapping: reinhard" in result.stdout, result.stdout
    image = pygame.image.load(str(tmp_path / "screenshot.png"))
    assert image.get_size() == (640, 480)
    assert colour_count(image) > 10


def test_flying_with_adaptive_resolution_still_saves_full_size_frames(tmp_path):
    # the options are accepted; --no-adaptive and a low target frame rate both render a frame
    for extra in (["--no-adaptive"], ["--target-fps", "5"], ["--tone-mapping", "aces", "--contact-shadows", "0.6"]):
        result = run_with_display([DEMO, "menger", "--size", "160x120", "--render", "frame.png", *extra], tmp_path)
        assert result.returncode == 0, result.stdout + result.stderr
        assert pygame.image.load(str(tmp_path / "frame.png")).get_size() == (160, 120)
    result = run_with_display([DEMO, "menger", "--target-fps", "0"], tmp_path)
    assert result.returncode == 2 and "--target-fps" in result.stdout + result.stderr
