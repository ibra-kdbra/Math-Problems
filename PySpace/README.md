# PySpace
GLSL Fractal Ray Marcher in Python

You describe a fractal in Python as a list of space folds, primitives and orbit traps; PySpace turns the
list into a GLSL distance-estimator function, splices it into a fragment shader (`pyspace/frag.glsl`)
and ray marches it on the GPU in a pygame window, so you can fly through the Mandelbox, the Menger
sponge, the Sierpinski tetrahedron and the other examples in `ray_marcher_demo.py`.

## Requirements

* Python 3.10 or newer (tested with 3.12 and 3.13)
* A graphics driver with OpenGL 2.1 and GLSL 1.20 (any desktop GPU; Mesa's software renderer works too,
  slowly: about one frame per second at 640x480)
* The packages in `requirements.txt`: PyOpenGL, pygame, NumPy (and pytest for the tests)

## Installation

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
```

On Windows use `py -3 -m venv .venv` and `.venv\Scripts\pip install -r requirements.txt`.

## Running

```bash
.venv/bin/python ray_marcher_demo.py
```

or `./run.sh` (Linux, macOS) or `Run.bat` (Windows), which use `.venv` when it exists. The window is
640x480 and starts at (0, 0, 12) looking down the -z axis.

## Controls

| Key | Action |
| --- | --- |
| Mouse | Look around (the cursor is hidden and kept in the window) |
| W / S | Move forward / back |
| A / D | Move left / right |
| Space (hold) | Move 10x faster |
| Insert / Delete | Increase / decrease live parameter `'0'` |
| Home / End | Increase / decrease live parameter `'1'` |
| Page Up / Page Down | Increase / decrease live parameter `'2'` |
| Keypad 7 / 4, 8 / 5, 9 / 6 | Increase / decrease live parameters `'3'`, `'4'`, `'5'` |
| Left Shift / Right Shift (hold) | Change live parameters 10x slower / faster |
| R | Start recording the camera path and live parameters; press again to stop and save `recording.npy` and `rec_vars.npy` |
| P | Play the recording back, saving every frame as `playback/frameNNNN.png`; the demo ends when it is done (without a recording it prints a hint) |
| C | Save a screenshot as `screenshot.png` |
| Esc | Quit |

Speed is limited by the distance to the fractal, so you slow down near the surface instead of flying
through it (`auto_velocity` at the top of the demo).

## Choosing a fractal

The demo renders `tree_planet()`. To see another example, change the line

```python
obj_render = tree_planet()
```

in `ray_marcher_demo.py` to one of `infinite_spheres()`, `butterweed_hills()`, `mandelbox()`,
`mausoleum()`, `menger()`, `tree_planet()`, `sierpinski_tetrahedron()`, `snow_stadium()` or
`test_fractal()`. `menger()` and `sierpinski_tetrahedron()` look small from the start position: fly closer with W.

A fractal is an `Object` to which you `add()` folds (`FoldAbs`, `FoldPlane`, `FoldBox`, `FoldSphere`,
`FoldMenger`, `FoldSierpinski`, `FoldScaleTranslate`, `FoldRotateX`, `FoldRepeatX`, ...), orbit traps for
colour (`OrbitInitInf`, `OrbitMinAbs`, `OrbitSum`, ...) and finally a primitive (`Sphere`, `Box`,
`Tetrahedron`, ...). For example the Menger sponge is

```python
obj = Object()
for _ in range(8):
    obj.add(FoldAbs())
    obj.add(FoldMenger())
    obj.add(FoldScaleTranslate(3.0, (-2, -2, 0)))
    obj.add(FoldPlane((0, 0, -1), -1))
obj.add(Box(2.0, color=(0.2, 0.5, 1)))
```

Any number can be replaced by a string such as `'0'` to make it a live parameter (see `test_fractal()`).

## Camera settings

Quality and effects are set on the `Camera` in the demo (`camera["ANTIALIASING_SAMPLES"] = 1`); all
options, with recommended ranges, are listed in `pyspace/camera.py`: anti-aliasing, ambient occlusion,
depth of field, fog, glow, shadows, reflections, motion blur, field of view, orthographic and
omni-directional stereo projections, and the ray marching limits (`MAX_MARCHES`, `MAX_DIST`, `MIN_DIST`).

## Tests

```bash
.venv/bin/python -m pytest
```

The tests check the distance estimators of the primitives, that every fold's `unfold` undoes its `fold`,
and `Object.NP` (nearest point) on folded spheres and the examples, without a GPU. The tests marked `gl`
compile and draw every example and drive the demo (screenshot, recording and playback); they run
under `xvfb-run` when there is no display and are skipped when neither is available.

## Videos
Examples: https://youtu.be/N8WWodGk9-g


## Origin and licence

This project is [HackerPoet/PySpace](https://github.com/HackerPoet/PySpace) by CodeParade, included under
the MIT licence in [`LICENSE`](LICENSE), which applies to this directory. Local changes: code formatting,
a 640×480 default window and a 60 fps cap, fixes to `Object.NP` and `FoldAbs.unfold`, screenshots and
playback frames read from OpenGL (they were saved black), a hint instead of a crash when playing back
without a recording, run scripts and tests. The example video above is CodeParade's.
