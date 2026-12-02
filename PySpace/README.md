# PySpace

Real-time ray marching of 3D fractals, described in Python.

A scene is an `Object`: an ordered list of **folds** (maps that fold space onto part of
itself), **shapes** with signed distance functions, and **orbit traps** that colour the result.
PySpace evaluates that list in NumPy (distance estimate, nearest surface point, colour) and also
compiles it into a GLSL 1.20 distance estimator, which a fragment shader ray marches for every
pixel of a pygame OpenGL window that you fly through with the mouse and keyboard. Both versions
are generated from the same objects, and the tests check that they agree.

Nine example scenes come with the demo: `tree_planet` (the default), `mandelbox`, `menger`,
`sierpinski_tetrahedron`, `snow_stadium`, `infinite_spheres`, `mausoleum`, `butterweed_hills` and
`test_fractal`.

## Requirements

* Python 3.10 or newer (tested with 3.10, 3.12 and 3.13; `vermin` reports 3.10 as the minimum)
* OpenGL 2.1 with GLSL 1.20: any desktop GPU, or Mesa's software renderer (llvmpipe), which
  manages a few frames per second at 640 × 480. Headless, run under `xvfb-run` with Mesa's
  drivers (`apt install xvfb libgl1-mesa-dri`).
* The pinned packages in `requirements.txt`: PyOpenGL, pygame and NumPy (and pytest for the tests)

## Install and run

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/python ray_marcher_demo.py                       # tree_planet in a 640x480 window
.venv/bin/python ray_marcher_demo.py mandelbox --size 1280x720 --samples 2
.venv/bin/python ray_marcher_demo.py menger --render menger.png   # one frame to a file, no window loop
.venv/bin/python ray_marcher_demo.py mandelbox --tone-mapping aces --contact-shadows 0.8
```

`./run.sh` (Linux, macOS) and `Run.bat` (Windows) start the demo with `.venv` when it exists
and pass their arguments on. On Windows create the environment with `py -3 -m venv .venv` and
`.venv\Scripts\pip install -r requirements.txt`.

| Argument | Meaning |
| --- | --- |
| `SCENE` | one of the nine examples (default `tree_planet`) |
| `--size WxH` | window size (default `640x480`) |
| `--samples N` | anti-aliasing: N × N rays per pixel (default 1) |
| `--shadows K` | soft-shadow sharpness, `0` turns shadows off (default: the scene's choice) |
| `--tone-mapping MODE` | `none` (clamp), `reinhard` or `aces`: roll highlights off softly |
| `--contact-shadows K` | ambient occlusion from distance samples along the normal, `0` is off, 0.5 to 1 typical |
| `--no-adaptive` | always render at full resolution (see below) |
| `--target-fps N` | frame rate the adaptive resolution aims for (default 30) |
| `--render FILE` | render one frame from the start view to FILE (`.png` or `.jpg`) and exit |

Each example starts from its own viewpoint. The demo writes its screenshot and recordings to
the folder it is started from.

## Controls

| Key | Action |
| --- | --- |
| Mouse | Look around (the cursor is hidden and kept in the window) |
| W / S, A / D | Fly forward / back, left / right |
| Space (hold) | Fly 10 times faster |
| Insert / Delete | Increase / decrease live parameter `'0'` |
| Home / End | Increase / decrease live parameter `'1'` |
| Page Up / Page Down | Increase / decrease live parameter `'2'` |
| Keypad 7 / 4, 8 / 5, 9 / 6 | Increase / decrease live parameters `'3'`, `'4'`, `'5'` |
| Left Shift / Right Shift (hold) | Change live parameters 10 times slower / faster |
| R | Start recording the flight; press again to stop and save `recording.npy` and `rec_vars.npy` |
| P | Play the recording back at two frames per recorded frame, saving each as `playback/frameNNNN.png`; the demo ends when done (without a recording it prints a hint) |
| C | Save the current frame as `screenshot.png` (full resolution, without the overlay) |
| F1 or H | Show or hide the help overlay |
| F3 | Show or hide the frame statistics: scene, size, resolution scale, frame time, samples, tone mapping |
| N / B | Next / previous scene, without restarting (not while recording or playing back) |
| T | Cycle the tone mapping: none, reinhard, aces |
| Esc | Quit |

The flying speed is the distance estimate at the camera (per second), so you slow down as you
approach a surface and never fly through it. Live parameters change at 0.5 per second.

**Adaptive resolution.** Ray marching costs time in proportion to the number of pixels. While you
fly (keys or mouse in use), the demo measures the frame time and, if it is above the target
(`--target-fps`, 30 by default), renders into a smaller texture and stretches it to the window; the
scale is $\sqrt{t_{\text{target}} / t_{\text{full}}}$, where $t_{\text{full}}$ is the frame time at full resolution
estimated from the last frames, in steps of 0.05 and never below 0.25. Twenty frames after you stop,
the picture is drawn at full resolution again. Screenshots and playback frames are always drawn at full
resolution. The text overlay is drawn by pyspace itself with a font found on the system.
`mandelbox` uses `'0'` as its scale and `test_fractal` uses all six; the other scenes ignore them.

## The mathematics

### Sphere tracing

A **distance estimator** $\mathrm{DE}(p)$ is a lower bound on the distance from $p$ to the
surface, so a ray $o + t\,d$ (with $|d| = 1$) can always advance by it without crossing the
surface:

$$t_0 = 0, \qquad t_{k+1} = t_k + \mathrm{DE}(o + t_k d).$$

The ray hits when $\mathrm{DE} < \varepsilon(t)$, where
$\varepsilon(t) = \max(\texttt{min\_distance},\ \texttt{detail}\cdot w_{\text{px}}(t))$ and
$w_{\text{px}}(t) = 2t\tan(\text{fov}/2)/H$ is the width of a pixel at distance $t$; finer
detail could not be seen anyway. It misses after `max_distance` or `max_steps`. Since a
1-Lipschitz function ($|\mathrm{DE}(a) - \mathrm{DE}(b)| \le |a - b|$) that is zero on the
surface is such a bound, every exact signed distance function qualifies, and so does the
minimum of several (a union of shapes).

### Points with a scale: $p = (x, y, z, w)$

Folds act on 4-vectors whose last component starts at 1 and is multiplied by the local scale
factor of every fold that stretches space. A shape evaluated in folded space then reports
$\mathrm{DE} = \mathrm{sd}(p_{xyz}) / p_w$: if the folds have magnified the neighbourhood of a
point by $\lambda$, a distance measured there is $\lambda$ times the distance in the world.

### Folds

| Fold | Map | Scale factor |
| --- | --- | --- |
| `FoldPlane(n, d)` | if $p\cdot\hat n < d$: $p \mapsto p - 2(p\cdot\hat n - d)\hat n$ | 1 |
| `FoldAbs(c)` | $p \mapsto \lvert p - c\rvert + c$ (per coordinate) | 1 |
| `FoldMenger()` | sort so that $x \ge y \ge z$ (mirrors $x = y$, $x = z$, $y = z$) | 1 |
| `FoldSierpinski()` | mirrors $x + y = 0$, $x + z = 0$, $y + z = 0$, keeping the side of $(1, 1, 1)$ | 1 |
| `FoldBox(r)` | $p \mapsto 2\,\mathrm{clamp}(p, -r, r) - p$ | 1 |
| `FoldSphere(m, f)` | $p \mapsto k\,p$, $k = \mathrm{clamp}(f^2/\lvert p\rvert^2,\ 1,\ f^2/m^2)$ | $k$ |
| `FoldInversion(R)` | $p \mapsto R^2 p / \lvert p\rvert^2$ | $R^2/\lvert p\rvert^2$ |
| `FoldScaleTranslate(s, t)` | $p \mapsto s\,p + t$ | $\lvert s\rvert$ |
| `FoldTranslate(t)` | $p \mapsto p + t$ | 1 |
| `FoldScaleOrigin(s)` | $p \mapsto s\,p + c$, $c$ the world point being evaluated | $w \mapsto \lvert s\rvert w + 1$ |
| `FoldRotateX/Y/Z(a)` | rotation by $a$ radians about the axis (right-handed) | 1 |
| `FoldRepeatX/Y/Z/XYZ(m)` | $x \mapsto ((x + m/2) \bmod m) - m/2$ on the named axes | 1 |

Reflections and rotations are isometries on each piece and continuous where the pieces meet,
so they never increase distances: whatever is built after them keeps a valid estimate, and
uniform scalings are accounted for by $w$. `FoldSphere`, `FoldInversion` and `FoldScaleOrigin`
are not similarities, so their estimates are approximations (`step_scale` < 1 helps when they
overshoot).

### Fractals as repeated folds

Repeating "fold, then scale" $n$ times in front of a shape builds the $n$-th stage of an
iterated function system: the fold maps every copy onto one representative, and the scaling
undoes one contraction of the system.

* **Menger sponge** (`menger`). The sponge keeps 20 of the 27 sub-cubes of $[-1, 1]^3$. After
  `FoldAbs` and `FoldMenger` a point lies in the wedge $x \ge y \ge z \ge 0$, whose kept sub-cubes
  are centred at $(\tfrac23, \tfrac23, \tfrac23)$ and $(\tfrac23, \tfrac23, 0)$.
  $p \mapsto 3p - (2, 2, 2)$ maps the first onto the whole cube and the second onto the cube
  centred at $(0, 0, -2)$, which the plane fold $z < -1 \Rightarrow z \mapsto -2 - z$ lays onto the
  first. Eight passes and a `Box(1.0)` give stage 8.
* **Sierpinski tetrahedron** (`sierpinski_tetrahedron`). The four contractions
  $x \mapsto (x + v_i)/2$ towards the vertices $v_i$ of the tetrahedron
  $(1,1,1), (1,-1,-1), (-1,1,-1), (-1,-1,1)$. The mirror $y + z = 0$ swaps $v_1$ and $v_2$ and
  the half-space $y + z \ge 0$ is the set of points closer to $v_1$; with the other two mirrors,
  `FoldSierpinski` sends every point towards $v_1$, and $p \mapsto 2p - v_1$ undoes the
  contraction.
* **Vicsek fractal** (the ice crystal of `snow_stadium`): the centre cube and its six face
  neighbours. Same idea, with the mirror $x = \tfrac13$ laying the centre cube onto
  the face cube at $(\tfrac23, 0, 0)$, then $p \mapsto 3p - (2, 0, 0)$.
* **Mandelbox** (`mandelbox`). The iteration $z \mapsto s \cdot \mathrm{sphere}(\mathrm{box}(z)) + c$
  with running derivative $w \mapsto \lvert s\rvert\,k\,w + 1$ (written with `FoldBox(1)`,
  `FoldSphere(0.5, 1)` and `FoldScaleOrigin(s)`, 16 times). The estimate after the last pass
  is $\lvert z\rvert / w$, a `Sphere(0.0)`. The scale $s$ is live parameter `'0'` (2 to start).
* **Trees** (`tree_planet`, `butterweed_hills`). Each level adds a trunk segment, then mirrors
  $x$ and $z$ (four quadrants), turns the quadrant's diagonal onto the $x$ axis, tilts the
  branch out by a rotation about $z$ and scales up by $1/0.68$: four children per branch. On
  the planet, `FoldAbs` followed by `FoldMenger` maps the sphere onto one 48th of itself, so
  five trees planted in that wedge become 98.

### Orbit traps

Every `Object` carries a colour accumulator `orbit` (a 3-vector, zero at the start). An
`OrbitInitZero`, `OrbitInitInf` or `OrbitInitNegInf` resets it; `OrbitMin`, `OrbitMax` and `OrbitSum`
combine it with $v = (p_{xyz} - \text{origin}) \cdot \text{scale}$ (and the `Abs` variants with
$\lvert v\rvert$), for example $\text{orbit} \leftarrow \min(\text{orbit}, \lvert v\rvert)$.
Placed inside a loop of folds, a trap records the smallest, largest or summed coordinates of
the point's orbit. A shape with `colour="orbit"` is painted with the value it finds.

### Shading

* Normal: the gradient of the estimate from four samples at the corners of a tetrahedron,
  $n \propto \sum_i k_i\,\mathrm{DE}(x + h k_i)$ for $k \in \{(1,-1,-1), (-1,-1,1), (-1,1,-1), (1,1,1)\}$,
  $h = \varepsilon(t)$; it has the accuracy of central differences with six samples.
* Light: $\text{albedo}\cdot(\text{ambient} + L\,\max(n\cdot l, 0)\,\text{shadow})\cdot\text{ao}
  + L\,\text{specular}\,\max(n\cdot h, 0)^{\text{shininess}}$ (Lambert plus Blinn-Phong).
* Soft shadows: march from the surface towards the light and keep
  $\min_j(k\,\mathrm{DE}_j / t_j)$, the narrowest angular gap the shadow ray found.
* Ambient occlusion: rays that needed many steps grazed other surfaces, so the light is tinted
  by $1 - e^{-\text{occlusion} \cdot \text{steps}}$ towards `occlusion_colour`. Contact shadows
  (`contact_shadows`) measure it directly: five samples at heights $h_i = i R / 5$ along the normal
  ($R$ = `contact_radius`) find how far the estimate falls short of the height, and the openness is
  $1 - \text{strength}\cdot\frac1R\sum_i 0.7^{\,i-1}\,(h_i - \mathrm{DE}(x + h_i n))$, clamped to $[0, 1]$.
* Fog $e^{-\text{fog}\,t}$, a glow on missed rays from their closest approach $\min_j \mathrm{DE}_j / t_j$,
  mirror reflections, exposure, tone mapping, gamma and vignetting.
* Tone mapping maps the exposed colour $c$ before the final clamp: `reinhard` is the extended Reinhard
  curve $c\,(1 + c/16)/(1 + c)$ (white point 4), `aces` is Narkowicz's fit of the ACES filmic curve
  $\dfrac{c\,(2.51c + 0.03)}{c\,(2.43c + 0.59) + 0.14}$. Both leave dark colours almost alone and bend
  highlights towards 1 instead of cutting them off; `none` is the plain clamp.
* Depth of field: a thin lens of radius `aperture` focused at `focus_distance`; motion blur:
  each sample's camera is interpolated between the previous and the current frame. The sample
  positions come from the $R_2$ low-discrepancy sequence, shifted per pixel by interleaved
  gradient noise.
* Projections: perspective, orthographic, and omni-directional stereo (two equirectangular
  panoramas, left eye on top, the eyes $\pm\frac12$`eye_separation` apart along
  $(\cos\lambda, 0, \sin\lambda)$ for longitude $\lambda$).

### Nearest points

`Object.nearest_point(p)` finds the shape with the smallest estimate, takes the exact nearest
point of that shape in its folded space (for the tetrahedron, the closest point on its four
triangles) and carries it back through the folds in reverse with each fold's `unfold`, which
uses the point the fold was applied to in order to pick the right branch.

## Writing a scene

```python
from pyspace import *

def spiral_sponge():
    obj = Object(OrbitInitInf())
    for _ in range(7):
        obj.add(FoldAbs()).add(FoldMenger())
        obj.add(FoldRotateY("0"))                       # live parameter '0', Insert / Delete
        obj.add(FoldScaleTranslate(2.5, (-2.0, -1.5, -1.0)))
        obj.add(OrbitMinAbs((0.8, 0.6, 0.4)))
    obj.add(Box(1.0, colour="orbit"))
    return obj

print(spiral_sponge().distance((0, 0, 8), live={"0": 0.3}))
```

Any number may be a string naming a live parameter; a vector may mix numbers and names, for
example `("3", 0.0, "4")`. To fly through your scene, add an entry to `EXAMPLES` in
`pyspace/examples.py` (builder, start position, look-at point, live-parameter defaults,
render-option overrides).

**Shapes** (`pyspace/shapes.py`; all take `colour=(r, g, b)` or `colour="orbit"`):
`Sphere(radius, centre)`, `Box(half_size, centre)` (number or 3-vector), `Tetrahedron(radius)`,
`InfCross(half_width)` and `InfCrossXY(half_width)` (infinite square bars along the axes),
`InfLine(radius, direction, centre)` (infinite cylinder), the sheets `XPlane/YPlane/ZPlane(offset)`
and the solid half-spaces `XHalfSpace/YHalfSpace/ZHalfSpace(offset)` ($x \le$ offset).

**Object** (`pyspace/scene.py`): `add(item)` (folds, shapes, orbit traps, nested objects; a
nested object works on a copy of the point), `distance(p, live)`, `nearest_point(p, live)`,
`colour(p, live)`, `live_names()`.

**Rendering** (`pyspace/renderer.py`): `Renderer(obj, RenderOptions(...))`, `build()`,
`draw(size, camera_pose, live)`; `read_pixels(size)` and `save_image(pixels, path)`.
`pyspace.compiler.fragment_shader(obj, options)` returns the GLSL source without OpenGL.
`pyspace/overlay.py` draws text panels and the scaled render target; `pyspace/adaptive.py` is the
resolution controller.

## Camera dictionary, `Shader` and alternative names

`Camera` is a dictionary with upper-case option names that produces `RenderOptions`:

```python
from pyspace import Camera, Object, Sphere
from pyspace.shader import Shader

camera = Camera()
camera["ANTIALIASING_SAMPLES"] = 2       # 2 x 2 rays per pixel
camera["MAX_MARCHES"] = 400
camera["SHADOWS_ENABLED"] = True         # soft shadows, sharpness 16
camera["TONE_MAPPING"] = "aces"
shader = Shader(Object(Sphere("0", colour=(1, 0.5, 0))), camera)
print(shader.source()[:20])              # the GLSL, without an OpenGL context
program = shader.compile()               # with a context
shader.set("0", 1.5)                     # a live parameter, uploaded by shader.draw(size, pose)
```

The names are listed in the table in `pyspace/camera.py`; among them `ANTIALIASING_SAMPLES`,
`MAX_MARCHES`, `MAX_DIST`, `MIN_DIST`, `LOD_MULTIPLIER`, `FIELD_OF_VIEW`, `EXPOSURE`, `TONE_MAPPING`, `GAMMA`,
`FOG_STRENGTH`, `GLOW_STRENGTH`, `SHADOW_SHARPNESS`, `AMBIENT_OCCLUSION_STRENGTH`, `DEPTH_OF_FIELD_STRENGTH`,
`MOTION_BLUR_STRENGTH`, `ORTHOGONAL_PROJECTION` and `ODS_MODE`. The field names of `RenderOptions` in upper
case (`SAMPLES`, `MAX_STEPS`, ...) work too. An unknown name raises `KeyError` and suggests the closest valid
ones; a value of the wrong kind raises `ValueError`.

Other spellings and names that are accepted:

* `color=` and `center=` mean `colour=` and `centre=` in every shape and fold (`Box(2.0, color=(0.2, 0.5, 1))`).
* `Object.DE(p)` and `Object.NP(p)` are `distance` and `nearest_point`.
* The modules `pyspace.fold`, `pyspace.geo`, `pyspace.coloring`, `pyspace.object`, `pyspace.camera`,
  `pyspace.shader` and `pyspace.util` re-export the classes of `folds`, `shapes`, `orbits`, `scene`,
  `camera`, `shader` and `flight`, so `from pyspace.fold import *` works.

## Render options

`RenderOptions` fields become `#define`s, so changing one means calling `Renderer.build()` again.

| Option | Default | Meaning |
| --- | --- | --- |
| `samples` | 1 | anti-aliasing, `samples`² rays per pixel |
| `max_steps`, `max_distance` | 300, 60 | marching limits |
| `min_distance`, `detail` | 1e-4, 0.5 | hit threshold $\varepsilon(t)$ (see above) |
| `step_scale` | 1.0 | fraction of the estimate to step |
| `projection` | `"perspective"` | or `"orthographic"` (`ortho_height`), `"ods"` (`eye_separation`) |
| `field_of_view` | 60 | vertical, degrees |
| `light_direction`, `light_colour` | (0.5, 0.8, 0.35), warm white | the sun |
| `ambient`, `diffuse` | 0.3, on | ambient level, Lambert shading |
| `specular`, `shininess` | 0.25, 40 | Blinn-Phong highlight |
| `shadows` | 0 (off) | soft-shadow sharpness $k$ (4 to 64) |
| `occlusion`, `occlusion_colour` | 0.015, black | step-count ambient occlusion |
| `contact_shadows`, `contact_radius` | 0 (off), 0.25 | ambient occlusion from distance samples (0.5 to 1), its reach |
| `reflections`, `reflectivity` | 0, 0.25 | mirror bounces |
| `background`, `zenith` | sky blues | sky gradient |
| `sun_strength`, `sun_sharpness` | 1, 600 | sun disc in the sky |
| `fog`, `glow`, `glow_colour`, `glow_width` | 0, 0, orange, 0.02 | atmosphere |
| `exposure`, `tone_mapping`, `gamma`, `vignette` | 1, `"none"`, 1, 0 | output; tone mapping is `"none"`, `"reinhard"` or `"aces"` |
| `aperture`, `focus_distance` | 0, 5 | depth of field |
| `motion_blur` | 0 | fraction of the last frame's motion the shutter is open |

## Performance

`tools/bench_frame.py SCENE --size WxH --scale S` times the rendering of the start view (CPU time and wall
clock per frame). With Mesa's llvmpipe on one thread (`LP_NUM_THREADS=1`), 256 × 192 pixels, CPU time per frame:

| scene | before | now | what changed |
| --- | ---: | ---: | --- |
| `tree_planet` | 76 ms | 71 ms | the closest-approach test only runs when the glow is on; four normal samples instead of six |
| `menger` | 15.7 ms | 14.0 ms | same |
| `mandelbox` | 80 ms | 77 ms | same |

The effects cost what they add: `contact_shadows` 0.8 makes `tree_planet` 12 % slower, shadows are 22 % of its
frame time, tone mapping is free. The adaptive resolution gives the large gain while flying: `tree_planet`
at 256 × 192 takes 72 ms at scale 1, 34 ms at 0.7, 17.5 ms at 0.5 and 9 ms at 0.35, so a scene that runs at
14 frames per second at full resolution runs at about 30 at scale 0.7 and about 57 at scale 0.5.

## Recordings

`recording.npy` holds a float32 array of shape (N, 4, 4), one camera pose per recorded frame:
the rows are the camera's right, up and back axes and its position (the camera looks along
−back). `rec_vars.npy` holds the six live parameters per frame, shape (N, 6). Playback renders
2N frames: positions are interpolated linearly, orientations by quaternion slerp. To make a
video, record a flight, start the demo with a larger `--size` and `--samples`, press P and
assemble `playback/frame*.png` with any video tool.

## Tests

```bash
.venv/bin/python -m pytest
```

* `test_geometry.py`: distances of the shapes, exact nearest points (the tetrahedron against
  20 000 sampled surface points), 1-Lipschitz estimates, `unfold` undoing `fold` for every fold,
  reflection folds never stretching space, live parameters, nested objects, orbit traps, and
  sound estimates at every example's start view.
* `test_fractals.py`: the Mandelbox against the plain iteration with its derivative, the
  Menger sponge against the base-3 digit test (inside exactly when no level has two middle
  digits), chaos-game points of the Menger, Sierpinski and Vicsek attractors lying inside,
  the infinite spheres against the nearest odd lattice point, and 1-Lipschitz estimates of six
  scenes.
* `test_compiler.py` and `test_flight.py`: the generated GLSL, render options, look-at, turning,
  quaternions, slerp, resampling and the recording files.
* `test_camera.py`: every `Camera` option name sets exactly its `RenderOptions` field, the switches
  (`ORTHOGONAL_PROJECTION`, `ODS_MODE`, `SHADOWS_ENABLED`), refused names with suggestions, wrong values,
  round trips, and the resulting shader defines.
* `test_aliases.py`: `color=` and `center=` in every shape and fold, `Object.DE` and `NP`, the module names
  (the same classes, `import *`), and `Shader` (live parameters, the GLSL text).
* `test_adaptive.py`: the resolution controller (a fast scene stays at 1, a slow one settles near
  $\sqrt{t_{\text{target}}/t_{\text{full}}}$, never below the minimum, back to 1 after standing still, no
  hunting) and the tone-mapping curves (monotonic, known values).
* `test_gl.py` (marked `gl`, under `xvfb-run` when there is no display): all nine scenes and
  seven option combinations (every projection and effect) compile and draw; a probe shader
  writes the GPU's estimate and colour into a float framebuffer, which must match the
  Python evaluator; the GPU's tone mapping against the NumPy curves for each mode; the compositor,
  the scaled render target and the text panel on a real context; `--render`; and the demo driven by
  scripted key presses (screenshot, playback without a recording, recording and playback, scene
  switching, tone mapping, help and statistics).

## Files

| Path | Contents |
| --- | --- |
| `ray_marcher_demo.py` | the interactive demo |
| `pyspace/folds.py`, `shapes.py`, `orbits.py`, `scene.py`, `values.py` | scene description and the NumPy evaluator |
| `pyspace/fold.py`, `geo.py`, `coloring.py`, `object.py`, `util.py` | the same classes under the module names `fold`, `geo`, ... |
| `pyspace/compiler.py`, `glsl.py`, `options.py`, `camera.py` | GLSL generation and the render settings (`Camera`) |
| `pyspace/shaders/` | `raymarch.frag` (the marcher), `shapes.glsl`, `fullscreen.vert`, `overlay.vert`, `overlay.frag` |
| `pyspace/renderer.py`, `shader.py` | OpenGL program, drawing, reading pixels; the `Shader` wrapper |
| `pyspace/overlay.py`, `adaptive.py` | text panels, the scaled render target, the resolution controller |
| `tools/bench_frame.py` | frame-time benchmark |
| `pyspace/flight.py` | camera poses, flying, quaternions, recordings |
| `pyspace/examples.py` | the nine example scenes |
| `tests/` | the tests above and their helper scripts |
