# Lenia

Lenia is a cellular automaton in which states, space and time are continuous, or nearly so. Each
cell holds a real number between 0 and 1, every cell looks at a smooth ring-shaped neighbourhood
many cells wide, and the world changes by small increments. Under the right rules the field
organises itself into "creatures": compact patterns that keep their shape and mass while they
glide, circle, rotate or pulse.

![The browser app following a snail, with the catalogue](screenshots/web.png)

![Four creatures from the catalogue: a glider, an orbiter, a rotator and an oscillator](screenshots/creatures.gif)

This directory holds one model in three forms that compute the same numbers:

| Part | What it is |
| --- | --- |
| [`web/`](web/) | an interactive page: a catalogue of 63 creatures in six families, parameter controls, four kernel and three growth shapes, a beta cube for the ring heights, drawing tools, zoom and pan, 19 live statistics with plots, 3D surfaces and trajectories, PNG / GIF / WebM / CSV / pattern export, shareable links. Plain JavaScript with no libraries; it works offline from `file://`. |
| [`python/`](python/) | the `lenia` package (NumPy and matplotlib): model, measurements, 3D figures, catalogue, creature search, a command line, two notebooks ([`tour.ipynb`](python/tour.ipynb), [`analysis.ipynb`](python/analysis.ipynb)) and the tests. |
| [`octave/`](octave/) | functions for GNU Octave 7+ or MATLAB: `lenia_run` (a run with the statistics table), `lenia_gui` (an interactive window), `lenia_stats`, `lenia_kind`, and helpers. |
| [`creatures.json`](creatures.json) | the catalogue, found with this program's own search (and the classic Game of Life patterns) and shared by all three. |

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
| life | not a ring: the $3 \times 3$ Moore neighbourhood, weight 1 for the eight neighbours and $1/2$ for the cell itself, divided by $8.5$ |

**Growth.** $G$ maps the potential to a rate in $[-1, 1]$: $+1$ when $U$ is close to the preferred
density $\mu$, $-1$ when it is far from it, with $\sigma$ setting the width of the band:

| Growth map | $G(u)$ |
| --- | --- |
| polynomial | $2\max\big(0,\ 1 - (u-\mu)^2/9\sigma^2\big)^4 - 1$ (exactly $-1$ beyond $3\sigma$) |
| gaussian | $2\exp\big(-(u-\mu)^2/2\sigma^2\big) - 1$ |
| rectangle | $+1$ if $\lvert u-\mu \rvert \le \sigma$, else $-1$ |

**Update.** The step is an explicit Euler step of $\partial A/\partial t = G(K * A)$ with time step
$\Delta t$ ($T = 1/\Delta t$ steps per unit of time), followed by clipping. $R$ is the spatial resolution and
$1/\Delta t$ the temporal one: a creature scaled up by an integer factor $k$ (each cell becomes a $k \times k$
block) behaves almost the same under $kR$, and smaller $\Delta t$ approaches continuous time.

**Game of Life.** Conway's rule is a Lenia rule. With the Moore kernel, a cell with $n$ live neighbours has
potential $u = (n + A/2)/8.5$. The rectangle growth map with $\mu = 3/8.5$, $\sigma = 0.75/8.5$ is $+1$
exactly for $n + A/2 \in [2.25, 3.75]$: $n = 3$ for a dead cell and $n = 2, 3$ for a live one. With $\Delta t = 1$
the clipped update is one generation. The tests check it against the usual neighbour-counting code.

**Convolution by FFT.** On a torus the convolution is circular, so by the convolution theorem
$K * A = \mathcal{F}^{-1}\big(\mathcal{F}K \cdot \mathcal{F}A\big)$. The kernel is laid out with its centre
on cell $(0, 0)$; since $K(d) = K(-d)$ its transform is real and is computed once per rule. A step
then costs one forward and one inverse transform, $O(HW \log HW)$ instead of $O(HWR^2)$ for the
direct sum. The browser version has its own radix-2 FFT (so its world sides are powers of two). The input is
real, so its transform is Hermitian and only half of the columns are kept; two real rows share one complex
transform; the first two butterfly passes are fused; the data is transposed between the row and column
passes so every transform reads contiguous memory.

**Windowed steps.** A creature is small compared with the world. Cells more than $R$ away from every
non-zero cell have potential 0, hence growth $G(0)$, and when $G(0) \le 0$ they stay 0. So only a window
around the pattern needs the transform: the shortest arc of rows and of columns that holds all non-zero cells
(the pattern may straddle the edge), plus a margin $R$ on each side, rounded up to a fast FFT length. A circular
convolution in a window of at least $\text{span} + 2R$ cells equals the linear one, so the result equals the
full step up to rounding (tests: $10^{-12}$). A world that is full, or a rule with $G(0) > 0$, uses the full
transform. Both the browser model and the NumPy package do this by default.

## Measurements

The page, the package and the Octave script report the same 19 statistics, computed on the torus: the
centre of mass is a circular mean (row $y$ becomes the angle $\theta_y = 2\pi y/H$, and the centre row is
$\frac{H}{2\pi}\arg \sum_y \big(\sum_x A_{yx}\big)e^{i\theta_y}$, columns likewise) and distances are
measured the short way round.

| Statistic | Unit | Definition |
| --- | --- | --- |
| step (`step`) | – | number of steps taken |
| time (`time`) | – | steps times dt |
| mass (`mass`) | – | sum of A |
| mass change rate (`growth`) | 1/time | change of mass per unit time since the previous sample |
| peak value (`peak`) | – | largest cell value |
| area (`area`) | cells | number of cells with A > 0.1 |
| mass density (`density`) | – | mass divided by area |
| growth area (`growth_area`) | cells | number of cells whose growth G(U) is positive (last step) |
| growth density (`growth_density`) | – | mean positive growth G(U) over the growth area (last step) |
| centre row (`row`) | cells | centre of mass, circular mean over rows |
| centre column (`col`) | cells | centre of mass, circular mean over columns |
| speed (`speed`) | cells/time | distance moved by the centre of mass per unit time |
| heading (`heading`) | deg | direction of motion, 0 towards +column, 90 towards -row |
| turning rate (`angular_speed`) | deg/time | change of heading per unit time |
| rotation rate (`rotation`) | deg/time | turning of the strongest 2..6-fold part of the shape per unit time |
| radius of gyration (`gyration`) | cells | root-mean-square distance of the mass from its centre |
| mass asymmetry (`asymmetry`) | – | (mass left of the heading axis - mass right of it) / mass |
| skewness (`skewness`) | – | third standardised moment of the mass along the heading |
| kurtosis (`kurtosis`) | – | fourth moment of the distance from the centre divided by gyration^4 |

Rates (mass change, speed, heading, turning, rotation) are measured between two consecutive samples. The
rotation rate follows the angular moment $Z_m = \sum A\, r\, e^{im\theta} / \sum A$ about the centre of mass,
whose argument advances by $m\alpha$ when the pattern turns by $\alpha$; the order $m \in \{2, \dots, 6\}$ with the
largest $|Z_m|$ at the previous sample is followed. The browser page also *estimates the kind* of the
running pattern from the recorded statistics (glider, orbiter, rotator, oscillator, stationary).

## Creatures

[`creatures.json`](creatures.json) has the format `lenia-creatures/1`:

```json
{
  "format": "lenia-creatures/1",
  "creatures": [
    {"id": "comet", "name": "Comet", "kind": "glider", "family": "Plain",
     "rule": {"radius": 13, "peaks": [1.0], "mu": 0.16, "sigma": 0.016, "dt": 0.1,
              "kernel": "polynomial", "growth": "polynomial"},
     "rows": 19, "cols": 22, "cells": "<base64>", "speed": 6.0251, "notes": "...",
     "discovered": {"seed": 6, "size": 96, "soup_radius": 19.5, "density": 0.35, "steps": 1500,
                    "piece": 0, "settled": 2000}}
  ]
}
```

`cells` holds the pattern row by row as bytes (value = byte / 255), base64 encoded. `speed` is in cells
per unit of time. `family` (optional) groups creatures by the kind of rule: *Plain* (one polynomial ring),
*Smooth* (exponential core or gaussian growth), *Sharp* (rectangle core or growth), *Rings* (several rings,
$R = 13$), *Wide* (several rings, $R = 18$) and *Life* (Conway's rule). `discovered` records the search run
that produced the creature: the world size, soup radius, soup density, number of steps, seed and which of the
surviving patterns it was; `settled` is the number of steps the pattern then ran alone before it was stored.

Files from outside are checked strictly before use, in the page and in Python alike: the id is 1 to 48 characters
of `a-z0-9_-`, names are bounded text, patterns are at most 512 x 512 cells, `cells` must be valid base64 of exactly
rows x cols bytes, the radius is at most 128, at most 8 rings with heights in $[0, 1]$, kernel and growth names must be
known, files are at most 16 MB with at most 2000 creatures, and ids must be unique. Unknown fields are dropped.

Every Lenia creature was found by `python -m lenia discover`: under a fixed rule it fills a disc with
random values ("soup"), runs it for 1500 steps, splits what is left into connected patterns, crops
each one around its centre of mass, quantises it to bytes and runs it alone in a fresh world for 2000
steps. A pattern is kept when, over the last 400 of those steps, its mass varies by less than 15 %,
it stays in one piece and its radius of gyration stays below $1.6R$. Its kind is decided from nine
snapshots 50 steps apart:

* *glider*: the centre of mass travels faster than $0.01R$ per unit time and its net displacement is
  more than half the distance travelled;
* *orbiter*: it travels as fast but circles round a point;
* *rotator*: it stays in place and turns steadily (the strongest of the angular moments $m = 2, \dots, 6$ is followed);
* *stationary*: it keeps its shape: the power spectrum $|\mathcal{F}A|^2$, which ignores position,
  changes by less than 1.5 % between snapshots;
* *oscillator*: anything else that stays in place and keeps changing shape.

The catalogue was assembled from several searches over about 200 rules (single rings with $\mu$ from 0.10 to 0.25,
two and three rings with $R = 13$ and 18, all kernel cores and growth maps, $R = 9$ and 26); entries with the same
rule and nearly the same mass were merged, every pattern was run alone for 2000 steps and stored as it
looks then, and kept only if 1500- and 2000-step runs agree on its kind. The notes of the newer entries are generated from the
measured pattern (size, mass, holes, symmetry). The Life family are the classic patterns of Conway's game
(glider, lightweight spaceship, blinker, toad, beacon, pulsar, pentadecathlon, block, beehive); their kinds
and speeds are measured by the same code with snapshots 7 generations apart (`python -m lenia life`).
Gliders appear in narrow bands, for example $\mu \approx 0.12$ to $0.17$ with $\sigma \approx 0.012$ to $0.019$
for a single polynomial ring; slightly wider bands give orbiters and still rings, wider ones patterns that grow and
split until they fill the world.

![The catalogue after 200 steps](screenshots/catalogue.png)

All Lenia creatures have $\Delta t = 0.1$ (Life: 1); speeds are in cells per unit time (an orbiter's is along its path).

| Creature | Kind | Family | $R$ | Peaks | $\mu$ | $\sigma$ | Kernel, growth | Speed |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Comet (`comet`) | glider | Plain | 13 | 1 | 0.16 | 0.016 | polynomial, polynomial | 6.03 |
| Spark (`spark`) | glider | Plain | 13 | 1 | 0.12 | 0.012 | polynomial, polynomial | 6.59 |
| Tandem (`tandem`) | glider | Plain | 13 | 1 | 0.12 | 0.012 | polynomial, polynomial | 6.45 |
| Sail (`sail`) | glider | Smooth | 13 | 1 | 0.15 | 0.016 | exponential, gaussian | 6.14 |
| Catamaran (`catamaran`) | glider | Smooth | 13 | 1 | 0.15 | 0.016 | exponential, gaussian | 6.20 |
| Snail (`snail`) | orbiter | Plain | 13 | 1 | 0.15 | 0.02 | polynomial, polynomial | 1.41 |
| Dart (`dart`) | glider | Sharp | 13 | 1 | 0.15 | 0.02 | polynomial, rectangle | 8.78 |
| Hook (`hook`) | orbiter | Sharp | 13 | 1 | 0.25 | 0.045 | polynomial, rectangle | 1.10 |
| Lantern (`lantern`) | glider | Sharp | 13 | 1 | 0.15 | 0.015 | rectangle, polynomial | 6.08 |
| Seed (`seed`) | glider | Rings | 13 | 1, 0.75, 0.5 | 0.26 | 0.035 | polynomial, polynomial | 0.59 |
| Target (`target`) | glider | Wide | 18 | 1, 0.5 | 0.28 | 0.042 | polynomial, polynomial | 0.61 |
| Halo (`halo`) | stationary | Plain | 13 | 1 | 0.15 | 0.02 | polynomial, polynomial | – |
| Cog (`cog`) | stationary | Wide | 18 | 0.5, 1 | 0.24 | 0.042 | polynomial, polynomial | – |
| Trefoil (`trefoil`) | rotator | Wide | 18 | 1, 0.5 | 0.28 | 0.03 | polynomial, polynomial | – |
| Carousel (`carousel`) | rotator | Wide | 18 | 1, 0.5 | 0.32 | 0.042 | polynomial, polynomial | – |
| Star (`star`) | oscillator | Rings | 13 | 0.5, 1, 0.5 | 0.2 | 0.025 | polynomial, polynomial | – |
| Flicker (`flicker`) | oscillator | Plain | 13 | 1 | 0.16 | 0.021 | polynomial, polynomial | – |
| Arrow (`arrow`) | glider | Smooth | 13 | 1 | 0.13 | 0.012 | exponential, gaussian | 6.44 |
| Drift (`drift`) | glider | Plain | 13 | 1 | 0.14 | 0.012 | polynomial, polynomial | 5.84 |
| Gust (`gust`) | glider | Smooth | 13 | 1 | 0.12 | 0.014 | exponential, gaussian | 7.05 |
| Kite (`kite`) | glider | Smooth | 13 | 1 | 0.12 | 0.014 | exponential, gaussian | 7.02 |
| Skiff (`skiff`) | glider | Plain | 13 | 1 | 0.14 | 0.016 | polynomial, polynomial | 6.94 |
| Wisp (`wisp`) | glider | Plain | 13 | 1 | 0.15 | 0.017 | polynomial, polynomial | 6.74 |
| Javelin (`javelin`) | glider | Plain | 13 | 1 | 0.15 | 0.017 | polynomial, polynomial | 6.74 |
| Meteor (`meteor`) | glider | Plain | 13 | 1 | 0.16 | 0.016 | polynomial, polynomial | 6.10 |
| Raft (`raft`) | glider | Smooth | 13 | 1 | 0.15 | 0.018 | exponential, gaussian | 6.64 |
| Falcon (`falcon`) | glider | Plain | 13 | 1 | 0.16 | 0.017 | polynomial, polynomial | 6.30 |
| Sprite (`sprite`) | glider | Plain | 13 | 1 | 0.15 | 0.018 | polynomial, polynomial | 6.98 |
| Pennant (`pennant`) | glider | Plain | 13 | 1 | 0.16 | 0.019 | polynomial, polynomial | 6.73 |
| Cutter (`cutter`) | glider | Sharp | 13 | 1 | 0.15 | 0.02 | polynomial, rectangle | 8.78 |
| Courier (`courier`) | glider | Plain | 13 | 1 | 0.16 | 0.019 | polynomial, polynomial | 6.75 |
| Lancer (`lancer`) | glider | Plain | 13 | 1 | 0.17 | 0.018 | polynomial, polynomial | 6.16 |
| Whirl (`whirl`) | orbiter | Plain | 13 | 1 | 0.14 | 0.019 | polynomial, polynomial | 1.54 |
| Loop (`loop`) | orbiter | Plain | 13 | 1 | 0.14 | 0.019 | polynomial, polynomial | 1.59 |
| Eddy (`eddy`) | orbiter | Plain | 13 | 1 | 0.16 | 0.021 | polynomial, polynomial | 1.27 |
| Orbit (`orbit`) | orbiter | Plain | 13 | 1 | 0.15 | 0.02 | polynomial, polynomial | 1.46 |
| Spiral (`spiral`) | orbiter | Plain | 13 | 1 | 0.15 | 0.02 | polynomial, polynomial | 1.42 |
| Curl (`curl`) | orbiter | Plain | 13 | 1 | 0.15 | 0.021 | polynomial, polynomial | 1.49 |
| Roundabout (`roundabout`) | orbiter | Plain | 13 | 1 | 0.15 | 0.021 | polynomial, polynomial | 1.49 |
| Lasso (`lasso`) | orbiter | Plain | 13 | 1 | 0.16 | 0.024 | polynomial, polynomial | 1.40 |
| Crescent (`crescent`) | orbiter | Sharp | 13 | 1 | 0.25 | 0.045 | polynomial, rectangle | 1.10 |
| Pulse (`pulse`) | oscillator | Rings | 13 | 0.5, 1, 0.5 | 0.2 | 0.025 | polynomial, polynomial | – |
| Throb (`throb`) | oscillator | Rings | 13 | 0.5, 1, 0.5 | 0.26 | 0.035 | polynomial, polynomial | – |
| Beacon (`beacon`) | oscillator | Rings | 13 | 0.5, 1, 0.5 | 0.26 | 0.035 | polynomial, polynomial | – |
| Metronome (`metronome`) | oscillator | Wide | 18 | 1, 0.6667, 0.3333 | 0.32 | 0.042 | polynomial, polynomial | – |
| Bellows (`bellows`) | oscillator | Wide | 18 | 0.5, 1 | 0.24 | 0.03 | polynomial, polynomial | – |
| Heartbeat (`heartbeat`) | oscillator | Wide | 18 | 1, 1 | 0.28 | 0.042 | polynomial, polynomial | – |
| Pinwheel (`pinwheel`) | rotator | Wide | 18 | 1, 0.5 | 0.24 | 0.028 | polynomial, polynomial | – |
| Turbine (`turbine`) | rotator | Wide | 18 | 1, 0.5 | 0.28 | 0.03 | polynomial, polynomial | – |
| Gyre (`gyre`) | rotator | Wide | 18 | 1, 0.5 | 0.32 | 0.042 | polynomial, polynomial | – |
| Lens (`lens`) | stationary | Plain | 13 | 1 | 0.12 | 0.012 | polynomial, polynomial | – |
| Coin (`coin`) | stationary | Plain | 13 | 1 | 0.14 | 0.016 | polynomial, polynomial | – |
| Anvil (`anvil`) | stationary | Plain | 13 | 1 | 0.15 | 0.018 | polynomial, polynomial | – |
| Medallion (`medallion`) | stationary | Rings | 13 | 0.5, 1, 0.5 | 0.26 | 0.035 | polynomial, polynomial | – |
| Life glider (`life-glider`) | glider | Life | 1 | 1 | 0.3529 | 0.08824 | Moore, rectangle | 0.35 |
| Lightweight spaceship (`life-lwss`) | glider | Life | 1 | 1 | 0.3529 | 0.08824 | Moore, rectangle | 0.51 |
| Blinker (`life-blinker`) | oscillator | Life | 1 | 1 | 0.3529 | 0.08824 | Moore, rectangle | – |
| Toad (`life-toad`) | oscillator | Life | 1 | 1 | 0.3529 | 0.08824 | Moore, rectangle | – |
| Life beacon (`life-beacon`) | oscillator | Life | 1 | 1 | 0.3529 | 0.08824 | Moore, rectangle | – |
| Pulsar (`life-pulsar`) | oscillator | Life | 1 | 1 | 0.3529 | 0.08824 | Moore, rectangle | – |
| Pentadecathlon (`life-pentadecathlon`) | oscillator | Life | 1 | 1 | 0.3529 | 0.08824 | Moore, rectangle | – |
| Block (`life-block`) | stationary | Life | 1 | 1 | 0.3529 | 0.08824 | Moore, rectangle | – |
| Beehive (`life-beehive`) | stationary | Life | 1 | 1 | 0.3529 | 0.08824 | Moore, rectangle | – |

## Browser app

Open [`web/index.html`](web/index.html) in a browser (it works from `file://`), or serve it:

```bash
python3 -m http.server -d web 8000      # then open http://localhost:8000/
```

The world is on the left, with playback, view, colour and export controls under it; the panel on the right has
seven tabs (arrow keys, Home and End move between them, or press 1 to 7).

| Tab | What it does |
| --- | --- |
| Creature | the catalogue as a gallery of thumbnails (filter by kind, grouped by family) and a menu; scale 1 to 4 (the radius scales with the pattern), rotate, mirror, flip and turn by any angle; the mouse places the creature, paints or erases with a chosen brush |
| Rule | $R$, ring peaks, $\mu$, $\sigma$, $\Delta t$ (with $T = 1/\Delta t$), kernel core (polynomial, exponential, rectangle, life), growth map, world size (64 to 512), a Game of Life preset, the kernel profile and growth map plotted, and the formulas of the rule with its numbers filled in |
| Statistics | all 19 statistics live, the estimated kind of the pattern, three plots of any statistic over time, CSV download |
| 3D | a surface of the cells $A$, the potential $U$, the growth $G(U)$ or the kernel $K$; or the trajectory of any three statistics through space, coloured by time. Drag to turn, wheel or pinch to zoom, arrow keys turn, Home resets, optional slow turning |
| Beta cube | the heights of the first three kernel rings span a cube; every creature is a dot coloured by kind; sliders set the rings, a click on a dot loads that creature |
| Files | export, load, download and open creature files (validated), "my creatures" kept in the browser, the link to this state |
| About | what a step does and the definition of every statistic |

The view shows the cells, the potential, the growth or the kernel in one of nine colour maps (reversible; one is
chosen to be readable with colour blindness). The world wraps, so it is drawn tiled: zoom with the wheel,
pinch or the buttons (smooth easing, about the pointer), pan with the right or middle button, Shift and drag or two
fingers, double click to fit. "Follow" keeps the centre of mass in the middle, "Smooth" interpolates between cells
(off: square cells). The canvas uses the device pixel ratio, so it is sharp on high-density screens.

| Key | Action |
| --- | --- |
| Space | play / pause |
| N or Right arrow | one step |
| R / S / C | put the creature back / random soup (new seed) / clear |
| [ and ] | previous / next creature |
| T / M / Y | rotate a quarter turn / mirror / flip the creature |
| V / K | next view / next colour map |
| F | follow the centre of mass |
| + and - | steps per frame (1 to 32) |
| Z / X / 0 | zoom in / out / show the whole world |
| Shift + arrows | move the pattern one cell (with Alt: ten) |
| P / G / W | PNG snapshot / start or stop a GIF recording / start or stop a WebM recording |
| L | copy a link to this state |
| 1 to 7 | choose a panel |
| ? or H | the help dialog |

Exports: PNG of the view; an animated GIF of the whole world (up to 120 frames, written by the page's own LZW
GIF encoder); a WebM video of the view (the browser's recorder, up to 60 s); the statistics as CSV; the main
pattern as a catalogue entry. Random soups use a seeded xoshiro128\*\* generator, so a seed reproduces its soup.

**Links.** Copy link (or `L`) gives a URL whose fragment holds the creature, the rule if it was edited, the world size,
scale, orientation, view and colours, a soup seed, and, for a pattern that is not in the catalogue, the pattern itself
(up to 3000 characters of base64). Everything read back is validated and invalid fields are dropped with a notice; a
link cannot set anything else. Nothing is sent anywhere, and the page makes no network requests.

**Speed.** The page computes up to 14 ms of steps per frame, so the interface stays responsive in big worlds. In
headless Chromium on a loaded 4-core machine a creature runs at about 800 steps/s in a 256 x 256 world and 330 steps/s in
a 512 x 512 world including drawing and statistics (see *Performance*).

## Python package and command line

```bash
python3 -m venv .venv
.venv/bin/pip install -r python/requirements.txt
cd python
../.venv/bin/python -m lenia list --kind glider                  # the catalogue (also --family)
../.venv/bin/python -m lenia show comet                           # one creature, drawn in text
../.venv/bin/python -m lenia run comet --steps 500 --gif comet.gif
../.venv/bin/python -m lenia run comet --scale 2 --mu 0.145      # a creature under a changed rule
../.venv/bin/python -m lenia run life-glider --size 32 --steps 40 # Game of Life
../.venv/bin/python -m lenia run trefoil --steps 600 --csv stats.csv --stats-png stats.png \
    --trajectory path.png --axes mass,gyration,area --surface potential.png --field potential --overview all.png
../.venv/bin/python -m lenia run -R 13 --mu 0.16 --sigma 0.016 --seed 6 --density 0.35 --size 96 \
    --steps 1500 --png soup.png                                  # the soup the comet came from
../.venv/bin/python -m lenia gallery --png catalogue.png --steps 200
../.venv/bin/python -m lenia discover --mu 0.14 --sigma 0.014 --seeds 32 --density 0.35 --out found.json
../.venv/bin/python -m lenia validate found.json                 # strict check of a catalogue file
../.venv/bin/python -m lenia merge found.json ../creatures.json --out merged.json
../.venv/bin/python -m lenia export-js                           # after editing creatures.json
```

`python -m lenia --help` and `python -m lenia <command> --help` list every option. `run` prints the mass, the
average speed since the previous line and the radius of gyration every `--report` steps (default 50) and records all
statistics every 5 steps; `--png`, `--gif`, `--csv`, `--stats-png`, `--trajectory` (a 3D path of three statistics),
`--surface` (a 3D surface of `cells`, `potential`, `growth` or `kernel`) and `--overview` (everything on one page) save
results (matplotlib, Pillow). Without a creature it starts from a random soup (`--seed`, `--density`) in a disc of
radius $1.5R$. The rule options (`-R/--radius`, `--peaks`, `--mu`, `--sigma`, `--dt`, `--kernel`, `--growth`)
override the creature's rule or define the rule of a soup. Numeric options are range checked and errors are one
clear line (exit status 2).

From Python (with `python/` on the path):

```python
from lenia import Automaton, Tracker, find, plots

creature = find("comet")
world = Automaton(creature.rule, (256, 256))   # sparse=True (default): only a window around the pattern is convolved
world.place(creature.cells)
tracker = Tracker()
for _ in range(60):
    world.step(5)
    tracker.record(world)                     # all 19 statistics, see lenia.analysis.STATISTICS
plots.plot_trajectory(tracker, ("mass", "gyration", "area"))
```

`lenia.plots` has `plot_surface`, `plot_trajectory`, `plot_statistics`, `plot_kernel`, `plot_growth`, `plot_beta_cube` and
`save_overview`. `lenia.life` has the Game of Life patterns and a counting reference implementation.

### Notebooks

```bash
.venv/bin/pip install jupyterlab
.venv/bin/jupyter lab python/tour.ipynb
```

* [`python/tour.ipynb`](python/tour.ipynb): kernels (also as 3D surfaces) and growth maps, a creature, a drop-down
  creature picker (ipywidgets), an animation, statistics, the whole catalogue and a soup experiment.
* [`python/analysis.ipynb`](python/analysis.ipynb): every statistic over time for a glider, a rotator and an oscillator, the
  fields as 3D surfaces, trajectories of statistics, the beta cube, re-measuring the kinds, a scan of $(\mu, \sigma)$,
  Game of Life, and the speed of the windowed step.

Both are stored without outputs; `LENIA_TOUR_FRAMES` sets the length of their runs (defaults 120 and 150).

## Octave and MATLAB

```bash
cd octave
octave-cli --eval "lenia_run('comet', 300, 128);"         # prints a table, then the kind of the pattern
octave --no-gui --eval "lenia_gui('comet')"                # an interactive window (needs a graphics toolkit)
```

Inside Octave or MATLAB, from that directory, `lenia_run('comet', 1000, 128, true)` also animates the world with its mass
curve, and `[world, stats, names] = lenia_run(...)` returns the final grid and a table with the 19 statistics every 5
steps. `lenia_gui` has a creature menu, play / pause / step / reset / soup / clear buttons and sliders for $\mu$,
$\sigma$ and $\Delta t$, with the mass and speed plotted. `lenia_kind(stats, radius, side)` estimates the kind of the pattern.
The catalogue is read from `../creatures.json` (needs `jsondecode` and `matlab.net.base64decode`: Octave 7 or later,
MATLAB R2016b or later). Octave draws text in figures with the FreeFont package (`fonts-freefont-otf` on Debian and Ubuntu).

## Performance

Steps per second of one creature (the comet, $R = 13$) in a world of the given side, measured as CPU time on a 4-core
machine that was also busy with other jobs (so absolute numbers are lower than on an idle machine; before and after
were measured alternately):

| | 128 | 256 | 512 |
| --- | --- | --- | --- |
| browser model, before | 813 | 164 | 35 |
| browser model, faster FFT only (a full world, e.g. a soup) | 1160 | 252 | 57 |
| browser model, windowed (a creature) | 4630 | 3290 | 1390 |
| NumPy, before | – | 419 | 77 |
| NumPy, windowed | – | 2800 | 1560 |

The FFT is about 1.5 times faster (Hermitian half spectrum, fused first passes, contiguous twiddle tables); the windowed
step makes a creature 20 times faster at 256 x 256 and 40 times at 512 x 512 in the browser. WebGL and workers were not
used: a window of the world is a larger win than either, and neither is robust in every headless browser.

## Tests

```bash
.venv/bin/python -m pytest python        # model, windowed step, Life, statistics, plots, catalogue, CLI, notebooks, JS/Octave cross-checks
node --test 'web/test/*.test.js'         # browser modules under Node; the page in headless Chromium
```

* `test_shapes.py`: the cores (1 at $r = 1/2$, 0 at the ends, symmetric, the formulas), the rings of the
  shell, and the growth maps (1 at $\mu$, $-1$ at $\mu \pm 3\sigma$ for the polynomial map).
* `test_model.py`: the kernel sums to 1 and has a real spectrum; the FFT convolution equals the direct
  sum and `scipy.ndimage.convolve(mode="wrap")`; mass, uniform and empty worlds; a step commutes with translations,
  quarter turns and transposition; the windowed step equals the full step, also across the edges; the Life rule equals
  Conway's counting rule for 60 generations and its glider moves a cell every four generations.
* `test_analysis.py`: centre of mass across the edge, radius of gyration of a Gaussian, connected patterns across the
  edge, speed and heading of a shifted pattern, the extended statistics (asymmetry, skewness, kurtosis, rotation of a turning bar).
* `test_catalogue.py`: the file format and its exact round trip, the browser copy is up to date, every Lenia creature
  survives 1500 steps alone with the kind and speed the catalogue states, every Life creature follows Conway's rule,
  the catalogue is varied, a recorded search seed finds the same creature again, and malformed entries and files are
  refused (15 cases).
* `test_plots.py`, `test_cli.py`: every figure and every command, bad options.
* `test_notebook.py`: both notebooks run headless without errors, stored without outputs.
* `test_cross.py`: the browser model (run by Node) and the Octave script give the same numbers as NumPy (to $10^{-9}$),
  and all 19 statistics agree to $10^{-6}$; skipped without `node` or `octave-cli`.
* `web/test/model.test.js`, `web/test/modules.test.js`: the FFT, the convolver and the shapes, rules, Life, the windowed
  step, statistics, patterns, validation of hostile entries and links, colour maps, the 3D projection, the view's zoom,
  the random generator and GIF frames decoded back to the same pixels.
* `web/test/browser.test.js`: the page in headless Chromium with no network: tabs, every creature lives 100 steps, rule
  controls, Life, drawing, zoom and pan, statistics, all 3D plots, the beta cube, file import (hostile files are refused),
  links (also hostile ones), PNG / GIF / WebM downloads, the help dialog, accessible names, HiDPI, 375 px phone width without
  horizontal overflow, and the dark scheme. Skipped when Playwright and its Chromium are not installed.

## Licence

MIT, like the rest of this repository.
