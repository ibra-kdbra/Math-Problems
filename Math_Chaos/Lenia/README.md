# Lenia

Lenia is a cellular automaton in which states, space and time are continuous, or nearly so. Each
cell holds a real number between 0 and 1, every cell looks at a smooth ring-shaped neighbourhood
many cells wide, and the world changes by small increments. Under the right rules the field
organises itself into "creatures": compact patterns that keep their shape and mass while they
glide, rotate or pulse.

![The browser app following a comet](screenshots/web.png)

![Four creatures from the catalogue: a glider, an orbiter, a rotator and an oscillator](screenshots/creatures.gif)

This directory holds one model in three forms that compute the same numbers:

| Part | What it is |
| --- | --- |
| [`web/`](web/) | an interactive page: parameter controls, three kernel and three growth shapes, the creature catalogue, play/pause/step, drawing, statistics with live plots, PNG, GIF and pattern export. Plain JavaScript with no libraries; it works offline from `file://`. |
| [`python/`](python/) | the `lenia` package (NumPy): model, measurements, catalogue, creature search, a command line, a notebook ([`tour.ipynb`](python/tour.ipynb)) and the tests. |
| [`octave/`](octave/) | [`lenia_run.m`](octave/lenia_run.m), a short script for GNU Octave 7+ (or MATLAB) that runs a creature from the catalogue. |
| [`creatures.json`](creatures.json) | the catalogue of creatures, found with this program's own search and shared by all three. |

## The model

The world is an $H \times W$ grid $A$ of values in $[0, 1]$ that wraps round at its edges (a torus).
One time step is

$$U = K * A, \qquad A \leftarrow \operatorname{clip}\big(A + \Delta t\, G(U),\ 0,\ 1\big).$$

**Kernel.** $K$ is a ring of radius $R$ cells. With $r = |d|/R$ the distance of an offset $d$ in units
of $R$, the interval $[0, 1)$ is cut into $B$ equal rings with heights $\beta_1, \dots, \beta_B$
("peaks"), and ring $i$ holds a copy of a *core* function $c$:

$$K_s(r) = \beta_{i}\, c(Br - (i - 1)) \quad \text{for } \tfrac{i-1}{B} \le r < \tfrac{i}{B}, \qquad K_s(r) = 0 \text{ for } r \ge 1,$$

$$K(d) = \frac{K_s(|d|/R)}{\sum_{d'} K_s(|d'|/R)}.$$

Normalising makes the weights sum to 1, so the *potential* $U(x)$ is a weighted average of the
neighbourhood of $x$ and a uniform world has $U = A$. The cores are bumps on $[0, 1]$ that vanish at
both ends and equal 1 at $r = 1/2$:

| Core | $c(r)$ |
| --- | --- |
| polynomial | $(4r(1-r))^4$ |
| exponential | $\exp\big(4 - 1/(r(1-r))\big)$, infinitely smooth |
| rectangle | $1$ for $1/4 \le r \le 3/4$, else $0$ |

**Growth.** $G$ maps the potential to a rate in $[-1, 1]$: $+1$ when $U$ is close to the preferred
density $\mu$, $-1$ when it is far from it, with $\sigma$ setting the width of the band:

| Growth map | $G(u)$ |
| --- | --- |
| polynomial | $2\max\big(0,\ 1 - (u-\mu)^2/9\sigma^2\big)^4 - 1$ (exactly $-1$ beyond $3\sigma$) |
| gaussian | $2\exp\big(-(u-\mu)^2/2\sigma^2\big) - 1$ |
| rectangle | $+1$ if $\lvert u-\mu \rvert \le \sigma$, else $-1$ |

**Update.** The step is an explicit Euler step of $\partial A/\partial t = G(K * A)$ with time step
$\Delta t$, followed by clipping. $R$ is the spatial resolution and $1/\Delta t$ the temporal one:
a creature scaled up by an integer factor $k$ (each cell becomes a $k \times k$ block) behaves almost the same
under $kR$, and smaller $\Delta t$ approaches continuous time.

**Convolution by FFT.** On a torus the convolution is circular, so by the convolution theorem
$K * A = \mathcal{F}^{-1}\big(\mathcal{F}K \cdot \mathcal{F}A\big)$. The kernel is laid out with its centre
on cell $(0, 0)$; since $K(d) = K(-d)$ its transform is real and is computed once per rule. A step
then costs one forward and one inverse transform, $O(HW \log HW)$ instead of $O(HWR^2)$ for the
direct sum. The browser version has its own radix-2 FFT (so its world sides are powers of two): two
real rows share one complex transform, and the data is transposed between the row and column passes
so every transform reads contiguous memory.

**Measurements.** Mass $m = \sum A$. The centre of mass on a torus is a circular mean: row $y$ becomes
the angle $\theta_y = 2\pi y / H$, and the centre row is $\frac{H}{2\pi}\arg \sum_y \big(\sum_x A_{yx}\big)e^{i\theta_y}$
(columns likewise). From it follow the speed and heading of a creature, and the radius of gyration
$\sqrt{\sum A\,|x - c|^2 / m}$ with distances measured the short way round.

## Creatures

[`creatures.json`](creatures.json) has the format `lenia-creatures/1`:

```json
{
  "format": "lenia-creatures/1",
  "creatures": [
    {"id": "comet", "name": "Comet", "kind": "glider",
     "rule": {"radius": 13, "peaks": [1.0], "mu": 0.16, "sigma": 0.016, "dt": 0.1,
              "kernel": "polynomial", "growth": "polynomial"},
     "rows": 19, "cols": 22, "cells": "<base64>", "speed": 6.0251, "notes": "...",
     "discovered": {"seed": 6, "size": 96, "soup_radius": 19.5, "density": 0.35, "steps": 1500,
                    "piece": 0, "settled": 2000}}
  ]
}
```

`cells` holds the pattern row by row as bytes (value = byte / 255), base64 encoded. `speed` is in cells
per unit of time. `discovered` records the search run that produced the creature: the rule plus the
world size, soup radius, soup density, number of steps, seed and which of the surviving patterns it was;
`settled` is the number of steps the pattern then ran alone before it was stored.

Every creature was found by `python -m lenia discover`: under a fixed rule it fills a disc with
random values ("soup"), runs it for 1500 steps, splits what is left into connected patterns, crops
each one around its centre of mass, quantises it to bytes and runs it alone in a fresh world for 2000
steps. A pattern is kept when, over the last 400 of those steps, its mass varies by less than 15 %,
it stays in one piece and its radius of gyration stays below $1.6R$. Its kind is decided from nine
snapshots 50 steps apart:

* *glider*: the centre of mass travels faster than $0.01R$ per unit time and its net displacement is
  more than half the distance travelled;
* *orbiter*: it travels as fast but circles round a point;
* *rotator*: it stays in place and turns steadily. The orientation comes from the angular moment
  $Z_m = \sum A\, r\, e^{im\theta} / \sum A$ about the centre of mass, whose argument advances by $m\alpha$
  when the pattern turns by $\alpha$; the strongest of $m = 2, \dots, 6$ is followed;
* *stationary*: it keeps its shape: the power spectrum $|\mathcal{F}A|^2$, which ignores position,
  changes by less than 1.5 % between snapshots;
* *oscillator*: anything else that stays in place and keeps changing shape.

The catalogue entries were picked from three searches over about 150 rules (single rings with $\mu$
from 0.12 to 0.21; two and three rings with $R$ = 13 and 18; all kernel cores and growth maps).
Gliders appear in narrow bands, for example $\mu \approx 0.12$ to $0.17$ with $\sigma \approx 0.012$ to
$0.018$ for a single polynomial ring; slightly wider bands give orbiters and still rings, wider ones
patterns that grow and split until they fill the world.

![The catalogue after 200 steps](screenshots/catalogue.png)

All have $\Delta t = 0.1$; speeds are in cells per unit time.

| Creature | Kind | $R$ | Peaks | $\mu$ | $\sigma$ | Kernel, growth | Speed | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Comet (`comet`) | glider | 13 | 1 | 0.16 | 0.016 | polynomial, polynomial | 6.03 | A bright core with a thin arc trailing behind it, under a single polynomial ring. |
| Spark (`spark`) | glider | 13 | 1 | 0.12 | 0.012 | polynomial, polynomial | 6.59 | A smaller, faster cousin of the comet under a lower growth centre. |
| Tandem (`tandem`) | glider | 13 | 1 | 0.12 | 0.012 | polynomial, polynomial | 6.45 | Two sparks locked in a diagonal pair that travel as one. |
| Sail (`sail`) | glider | 13 | 1 | 0.15 | 0.016 | exponential, gaussian | 6.14 | A single-ring glider under the smooth exponential kernel and gaussian growth. |
| Catamaran (`catamaran`) | glider | 13 | 1 | 0.15 | 0.016 | exponential, gaussian | 6.20 | Two sails side by side, moving sideways to their axis. |
| Snail (`snail`) | orbiter | 13 | 1 | 0.15 | 0.02 | polynomial, polynomial | 1.41 along its path | Travels round and round a small circle, turning as it goes; a wider growth band than the comet. |
| Dart (`dart`) | glider | 13 | 1 | 0.15 | 0.02 | polynomial, rectangle | 8.78 | The fastest creature here, under the all-or-nothing rectangle growth map. |
| Hook (`hook`) | orbiter | 13 | 1 | 0.25 | 0.045 | polynomial, rectangle | 1.10 along its path | A curled crescent that circles under the all-or-nothing rectangle growth map. |
| Lantern (`lantern`) | glider | 13 | 1 | 0.15 | 0.015 | rectangle, polynomial | 6.08 | A glider under the sharp-edged rectangle kernel; its core is split by a dark bar. |
| Seed (`seed`) | glider | 13 | 1, 0.75, 0.5 | 0.26 | 0.035 | polynomial, polynomial | 0.59 | A dense creature under a three-ring kernel that drifts slowly in a straight line. |
| Target (`target`) | glider | 18 | 1, 0.5 | 0.28 | 0.042 | polynomial, polynomial | 0.61 | Concentric rings that drift slowly under a two-ring kernel of radius 18. |
| Halo (`halo`) | stationary | 13 | 1 | 0.15 | 0.02 | polynomial, polynomial | – | A thin, still ring under the same rule as the snail. |
| Cog (`cog`) | stationary | 18 | 0.5, 1 | 0.24 | 0.042 | polynomial, polynomial | – | A still, toothed wheel; the inner ring of its kernel is half as strong as the outer. |
| Trefoil (`trefoil`) | rotator | 18 | 1, 0.5 | 0.28 | 0.03 | polynomial, polynomial | – | A disc pierced by three holes that turns steadily. |
| Carousel (`carousel`) | rotator | 18 | 1, 0.5 | 0.32 | 0.042 | polynomial, polynomial | – | Another three-holed disc, turning the other way under a higher growth centre than the trefoil. |
| Star (`star`) | oscillator | 13 | 0.5, 1, 0.5 | 0.2 | 0.025 | polynomial, polynomial | – | A spiky disc whose points come and go; three-ring kernel with a strong middle ring. |
| Flicker (`flicker`) | oscillator | 13 | 1 | 0.16 | 0.021 | polynomial, polynomial | – | A single ring that pulses gently in place. |

## Browser app

Open [`web/index.html`](web/index.html) in a browser (it works from `file://`), or serve it:

```bash
python3 -m http.server -d web 8000      # then open http://localhost:8000/
```

Pick a creature, scale it (the page starts at scale 2; the radius scales with the pattern), rotate or mirror it, and click in the world
to place it. The rule panel changes $R$, the ring peaks (a comma-separated list), $\mu$, $\sigma$,
$\Delta t$, the kernel core, the growth map and the world size (64, 128 or 256 cells), and plots the
kernel profile and the growth map. The view shows the cells $A$, the potential $U$, the growth $G(U)$
or the kernel. Statistics: step, time, mass and its rate of change, area of cells above 0.1, centre
of mass, speed and heading, radius of gyration and peak value, with a plot of any of them over time.
Exports: a PNG of the view, an animated GIF (up to 120 frames, written by the page's own GIF encoder),
and the main pattern as a catalogue entry that can be pasted back in.

| Key | Action |
| --- | --- |
| Space | play / pause |
| N or Right arrow | one step |
| R / S / C | put the creature back / random soup (new seed) / clear |
| [ and ] | previous / next creature |
| T / M | rotate a quarter turn / mirror the creature |
| V | next view |
| F | follow the centre of mass |
| + and - | steps per frame |
| P / G | PNG snapshot / start or stop a GIF recording |

The mouse places the creature, paints or erases (choose in the creature panel); a dashed circle shows
the kernel's reach around the pointer. Random soups use a seeded xoshiro128\*\* generator, so a seed
reproduces its soup.

## Python package and command line

```bash
python3 -m venv .venv
.venv/bin/pip install -r python/requirements.txt
cd python
../.venv/bin/python -m lenia list                               # the catalogue
../.venv/bin/python -m lenia run comet --steps 500 --gif comet.gif
../.venv/bin/python -m lenia run comet --scale 2 --mu 0.145      # a creature under a changed rule
../.venv/bin/python -m lenia run -R 13 --mu 0.16 --sigma 0.016 --seed 6 --density 0.35 --size 96 \
    --steps 1500 --png soup.png                                  # the soup the comet came from
../.venv/bin/python -m lenia discover --mu 0.14 --sigma 0.014 --seeds 32 --density 0.35 --out found.json
../.venv/bin/python -m lenia export-js                           # after editing creatures.json
```

`run` prints the mass, the average speed since the previous line and the radius of gyration every
`--report` steps (default 50); `--png` and `--gif` save pictures (matplotlib and Pillow). Without a
creature it starts from a random soup (`--seed`, `--density`) in a disc of radius $1.5R$. The rule options (`-R/--radius`, `--peaks`, `--mu`, `--sigma`, `--dt`,
`--kernel`, `--growth`) override the creature's rule or define the rule of a soup. `discover` prints a
summary of the soups and the creatures it confirmed and can write them as a catalogue file.

From Python (with `python/` on the path):

```python
from lenia import Automaton, Tracker, find

creature = find("comet")
world = Automaton(creature.rule, (128, 128))
world.place(creature.cells)
tracker = Tracker()
for _ in range(20):
    world.step(10)
    print(tracker.record(world))      # mass, centre, speed, heading, radius of gyration
```

[`python/tour.ipynb`](python/tour.ipynb) plots the kernels and growth maps, animates a creature,
plots its statistics and shows the whole catalogue (`pip install jupyterlab`, then
`jupyter lab python/tour.ipynb`). `LENIA_TOUR_FRAMES` sets the length of its animation (default 120).

## Octave and MATLAB

```bash
cd octave
octave-cli --eval "lenia_run('comet', 300, 128);"         # prints mass and centre every 10 steps
```

Inside Octave or MATLAB, from that directory, `lenia_run('comet', 1000, 128, true)` also animates the
world in a figure (Octave draws text in figures with the FreeFont package, `fonts-freefont-otf` on
Debian and Ubuntu).

`[world, stats] = lenia_run(name, steps, side, show)` returns the final grid and a table of step, time,
mass and centre of mass. It reads `../creatures.json` (needs `jsondecode` and
`matlab.net.base64decode`: Octave 7 or later, MATLAB R2016b or later).

## Tests

```bash
.venv/bin/python -m pytest python        # model, catalogue, CLI, notebook, and the JS/Octave cross-checks
node --test 'web/test/*.test.js'         # browser modules under Node; the page in headless Chromium
```

* `test_shapes.py`: the cores (1 at $r = 1/2$, 0 at the ends, symmetric, the formulas), the rings of the
  shell, and the growth maps (1 at $\mu$, $-1$ at $\mu \pm 3\sigma$ for the polynomial map).
* `test_model.py`: the kernel sums to 1 and has a real spectrum; the FFT convolution equals the direct
  sum and `scipy.ndimage.convolve(mode="wrap")`; the potential has the same total mass as the world; a
  uniform world has a uniform potential; an empty world stays empty and a full one decays by $\Delta t$;
  values stay in $[0, 1]$; a step commutes with translations, quarter turns and transposition.
* `test_analysis.py`: centre of mass across the edge, radius of gyration of a Gaussian
  ($\sqrt2\,s$), connected patterns across the edge, speed and heading of a shifted pattern.
* `test_catalogue.py`: the file format and its exact round trip, the browser copy is up to date, every
  creature survives 1500 steps alone with the kind (and, for gliders, the speed) the catalogue states,
  a glider keeps its mass within 10 % and moves in a straight line, and a recorded search seed finds
  the same creature again.
* `test_cli.py`: `list`, `run` with PNG and GIF output and rule options, `discover`, `export-js`.
* `test_notebook.py`: the notebook runs headless without errors.
* `test_cross.py`: the browser model (run by Node) and the Octave script give the same numbers as
  NumPy (to $10^{-9}$); skipped without `node` or `octave-cli`.
* `web/test/model.test.js`: the FFT against the defining sum, convolution against the direct sum,
  shapes, measurements across the edge, pattern encoding, rotation and scaling, the random generator,
  GIF frames decoded back to the same pixels (with a clear code in the stream), and a glider from the
  catalogue.
* `web/test/browser.test.js`: the page in headless Chromium with no network: it runs without errors or
  outside requests, pauses and steps, every creature lives 100 steps, the rule controls rebuild the
  kernel and reject bad input, soups, drawing, rotation, pattern export and import, PNG and GIF
  downloads. Skipped when Playwright and its Chromium are not installed.

## Licence

MIT, like the rest of this repository.
