"""The browser (JavaScript) and Octave versions compute the same numbers as the NumPy package.

Skipped when node or octave-cli is not installed.
"""
import json
import shutil
import subprocess
from pathlib import Path

import numpy as np
import pytest

from lenia import analysis
from lenia.catalogue import read_catalogue
from lenia.model import LIFE_RULE, Automaton, Rule

PROJECT = Path(__file__).resolve().parents[2]
NODE = shutil.which("node")
OCTAVE = shutil.which("octave-cli")

NODE_SCRIPT = r"""
const Model = require(process.argv[1]);
const input = JSON.parse(require('fs').readFileSync(0, 'utf8'));
const world = new Model.World(input.rows, input.cols, input.rule);
world.cells.set(input.cells);
const potential = Array.from(world.fields().potential);
world.step(input.steps);
process.stdout.write(JSON.stringify({ potential, cells: Array.from(world.cells), time: world.time }));
"""


@pytest.mark.skipif(NODE is None, reason="node is not installed")
@pytest.mark.parametrize("rule", [
    Rule(radius=6, peaks=(1.0,), mu=0.15, sigma=0.02, dt=0.2),
    Rule(radius=9, peaks=(0.5, 1.0, 0.75), mu=0.25, sigma=0.04, dt=0.1, kernel="exponential", growth="gaussian"),
    Rule(radius=5, kernel="rectangle", growth="rectangle", mu=0.3, sigma=0.06, dt=0.25),
    LIFE_RULE,
])
def test_browser_model_matches_numpy(rule):
    rows, cols, steps = 32, 64, 6
    cells = np.random.default_rng(11).random((rows, cols)) * 0.6
    payload = {"rows": rows, "cols": cols, "rule": rule.to_dict(), "cells": cells.ravel().tolist(), "steps": steps}
    done = subprocess.run([NODE, "-e", NODE_SCRIPT, str(PROJECT / "web" / "js" / "model.js")],
                          input=json.dumps(payload), capture_output=True, text=True, check=True)
    result = json.loads(done.stdout)
    world = Automaton(rule, (rows, cols), state=cells)
    np.testing.assert_allclose(np.reshape(result["potential"], (rows, cols)), world.potential(), atol=1e-12)
    world.step(steps)
    np.testing.assert_allclose(np.reshape(result["cells"], (rows, cols)), world.state, atol=1e-9)
    assert result["time"] == pytest.approx(world.time)


@pytest.mark.skipif(OCTAVE is None, reason="octave-cli is not installed")
def test_octave_script_matches_numpy():
    creature = next(c for c in read_catalogue() if c.kind == "glider")
    steps, side = 120, 64
    command = (f"addpath('{PROJECT / 'octave'}'); [w, s] = lenia_run('{creature.id}', {steps}, {side}); "
               "fprintf('%.15g\\n', w.'); fprintf('stats %d %.15g %.15g\\n', s(end, [1 3 5]));")
    done = subprocess.run([OCTAVE, "--no-gui", "--quiet", "--no-init-file", "--eval", command],
                          capture_output=True, text=True, check=True, timeout=120)
    lines = done.stdout.split()
    stats_at = lines.index("stats")
    octave_world = np.array(lines[:stats_at], dtype=float).reshape(side, side)
    world = Automaton(creature.rule, (side, side))
    world.place(creature.cells)
    world.step(steps)
    np.testing.assert_allclose(octave_world, world.state, atol=1e-8)
    assert int(lines[stats_at + 1]) == steps
    assert float(lines[stats_at + 2]) == pytest.approx(world.state.sum(), rel=1e-9)


STATS_SCRIPT = r"""
const Model = require(process.argv[1]);
const Stats = require(process.argv[2]);
const Pattern = require(process.argv[3]);
const input = JSON.parse(require('fs').readFileSync(0, 'utf8'));
const world = new Model.World(input.side, input.side, input.entry.rule);
world.place(Pattern.decodeCells(input.entry), input.entry.rows, input.entry.cols);
const recorder = new Stats.Recorder();
recorder.record(world);
for (let i = 0; i < input.hops; i++) { world.step(input.every); recorder.record(world); }
process.stdout.write(JSON.stringify({ names: Object.keys(Stats.STATISTICS), samples: recorder.samples }));
"""

FIELD_NAMES = {"growth_area": "growthArea", "growth_density": "growthDensity", "angular_speed": "angularSpeed"}


def python_statistics(creature, side, hops, every):
    world = Automaton(creature.rule, (side, side))
    world.place(creature.cells)
    tracker = analysis.Tracker()
    tracker.record(world)
    for _ in range(hops):
        world.step(every)
        tracker.record(world)
    return tracker


@pytest.mark.skipif(NODE is None, reason="node is not installed")
@pytest.mark.parametrize("kind", ["glider", "rotator", "orbiter"])
def test_browser_statistics_match_python(kind):
    creature = next(c for c in read_catalogue() if c.kind == kind and c.rule.kernel != "life")
    hops, every = 24, 5
    payload = {"side": 128, "entry": creature.to_dict(), "hops": hops, "every": every}
    done = subprocess.run([NODE, "-e", STATS_SCRIPT, str(PROJECT / "web" / "js" / "model.js"),
                           str(PROJECT / "web" / "js" / "stats.js"), str(PROJECT / "web" / "js" / "pattern.js")],
                          input=json.dumps(payload), capture_output=True, text=True, check=True)
    result = json.loads(done.stdout)
    tracker = python_statistics(creature, 128, hops, every)
    assert len(result["samples"]) == len(tracker.samples)
    for name in analysis.STATISTICS:
        js_values = np.array([s[FIELD_NAMES.get(name, name)] for s in result["samples"]], dtype=float)
        py_values = tracker.column(name)
        scale = max(1.0, float(np.abs(py_values).max()))
        # Angles: compare modulo 360 (a heading of 0 and 360 are the same direction).
        diff = np.abs(js_values - py_values)
        if name == "heading":
            diff = np.minimum(diff, 360 - diff)
        assert diff.max() <= 1e-6 * scale, f"{name}: largest difference {diff.max()}"


@pytest.mark.skipif(OCTAVE is None, reason="octave-cli is not installed")
def test_octave_statistics_match_python():
    creature = next(c for c in read_catalogue() if c.kind == "glider" and c.rule.kernel != "life")
    steps, side = 100, 64
    command = (f"addpath('{PROJECT / 'octave'}'); [w, s, names] = lenia_run('{creature.id}', {steps}, {side}); "
               "fprintf('%d ', size(s)); fprintf('\\n'); fprintf('%.15g\\n', s.'); fprintf('kind %s\\n', lenia_kind(s, "
               f"{creature.rule.radius}, {side}));")
    done = subprocess.run([OCTAVE, "--no-gui", "--quiet", "--no-init-file", "--eval", command],
                          capture_output=True, text=True, check=True, timeout=180)
    lines = done.stdout.strip().split("\n")
    rows, columns = (int(v) for v in lines[0].split())
    table = np.array(lines[1:1 + rows * columns], dtype=float).reshape(rows, columns)
    tracker = python_statistics(creature, side, steps // 5, 5)
    assert rows == len(tracker.samples) and columns == len(analysis.STATISTICS)
    for k, name in enumerate(analysis.STATISTICS):
        py_values = tracker.column(name)
        diff = np.abs(table[:, k] - py_values)
        if name == "heading":
            diff = np.minimum(diff, 360 - diff)
        assert diff.max() <= 1e-6 * max(1.0, float(np.abs(py_values).max())), f"{name}: {diff.max()}"
    assert lines[-1].startswith("kind ")


@pytest.mark.skipif(OCTAVE is None or shutil.which("xvfb-run") is None or shutil.which("octave") is None,
                    reason="octave with a graphics toolkit and xvfb-run are not installed")
def test_octave_gui_runs_and_draws(tmp_path):
    shot = tmp_path / "gui.png"
    command = f"addpath('{PROJECT / 'octave'}'); lenia_gui('comet', struct('frames', 30, 'screenshot', '{shot}'));"
    done = subprocess.run(["xvfb-run", "-a", "octave", "--no-gui", "--quiet", "--no-init-file", "--eval", command],
                          capture_output=True, text=True, timeout=240)
    if done.returncode != 0:
        probe = subprocess.run(["xvfb-run", "-a", "octave", "--no-gui", "--quiet", "--no-init-file", "--eval",
                                "disp(available_graphics_toolkits()); disp(graphics_toolkit()); f = figure(); disp(ishghandle(f))"],
                               capture_output=True, text=True, timeout=120)
        pytest.fail(f"octave exited with {done.returncode}\nstdout:\n{done.stdout}\nstderr:\n{done.stderr}\n"
                    f"toolkit probe:\n{probe.stdout}\n{probe.stderr}", pytrace=False)
    assert shot.exists() and shot.read_bytes()[:8] == b"\x89PNG\r\n\x1a\n"


@pytest.mark.skipif(OCTAVE is None, reason="octave-cli is not installed")
def test_octave_runs_game_of_life():
    command = (f"addpath('{PROJECT / 'octave'}'); [w, s] = lenia_run('life-glider', 8, 16); "
               "fprintf('%.15g\\n', w.');")
    done = subprocess.run([OCTAVE, "--no-gui", "--quiet", "--no-init-file", "--eval", command],
                          capture_output=True, text=True, check=True, timeout=120)
    octave_world = np.array(done.stdout.split(), dtype=float).reshape(16, 16)
    creature = next(c for c in read_catalogue() if c.id == "life-glider")
    world = Automaton(creature.rule, (16, 16))
    world.place(creature.cells)
    world.step(8)
    np.testing.assert_allclose(octave_world, world.state, atol=1e-12)
