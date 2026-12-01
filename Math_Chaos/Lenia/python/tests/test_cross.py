"""The browser (JavaScript) and Octave versions compute the same numbers as the NumPy package.

Skipped when node or octave-cli is not installed.
"""
import json
import shutil
import subprocess
from pathlib import Path

import numpy as np
import pytest

from lenia.catalogue import read_catalogue
from lenia.model import Automaton, Rule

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
