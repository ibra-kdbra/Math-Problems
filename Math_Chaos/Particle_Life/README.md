# Particle Life

Ten thousand coloured particles on a torus. Every colour (type) pulls on or pushes away every other
colour with its own strength, and the rules need not be mutual: red may chase green while green flees
from red. From one small matrix of numbers come cells with membranes, chains, swarms, and "creatures"
that travel and spin. The program is a Java desktop application: the physics runs on several threads,
OpenGL draws the particles, and a Dear ImGui panel changes every parameter while the simulation runs.

![Particle Life with its control panel](images/screenshot.png)

## The model

### World

The particles live in the unit square $[0, 1)^2$. With **wrapping** on (the default) the square is a
torus: a particle leaving one edge comes back at the opposite edge, and distances are measured along
the shortest way, which may cross an edge. On a circle of circumference $L$ the shortest signed
displacement from $a$ to $b$ is

$$\delta(a, b) = (b - a) - L\,\operatorname{rint}\!\left(\frac{b - a}{L}\right) \in [-L/2, L/2],$$

and the distance of two particles is $d_{ij} = \sqrt{\delta(x_i, x_j)^2 + \delta(y_i, y_j)^2}$.
With wrapping off the square is a closed box: particles bounce off the walls (the position is mirrored
back inside and the velocity component reversed) and nothing interacts across an edge.

### Interaction matrix

With $n$ types the rules are an $n \times n$ matrix $M$. The entry $M_{ab}$, usually in $[-1, 1]$, is
how strongly a particle of type $a$ is attracted to (positive) or repelled by (negative) a particle of
type $b$. The matrix is in general not symmetric.

### Force law

Only pairs closer than the interaction radius $r_{\max}$ interact. For such a pair let
$r = d_{ij} / r_{\max} \in [0, 1)$ and let $\beta \in (0, 1)$ be the repulsion radius (0.3 by default).
The dimensionless force of $j$ on $i$, along the unit vector $\hat{\mathbf u}_{ij}$ from $i$ towards $j$, is

$$
F(r, a) = \begin{cases}
\dfrac{r}{\beta} - 1 & 0 \le r < \beta \quad \text{(core: repulsion whatever } a \text{ is)} \\[2mm]
a \left(1 - \dfrac{|2r - 1 - \beta|}{1 - \beta}\right) & \beta \le r < 1 \\[2mm]
0 & r \ge 1
\end{cases}
\qquad a = M_{t_i t_j}.
$$

The core is $-1$ at contact and $0$ at $\beta$; it keeps particles from collapsing onto each other and
gives clusters their size. Outside the core the matrix entry takes over through a tent that is zero at
$\beta$, reaches $a$ at $r = (1 + \beta)/2$ and returns to zero at $r = 1$, so the force is continuous
everywhere. Two more laws can be chosen:

* **smooth**: the tent is replaced by the half sine wave $a \sin\big(\pi (r - \beta) / (1 - \beta)\big)$,
  same zeros and peak, but smooth at the peak.
* **swirl**: only the core acts along $\hat{\mathbf u}_{ij}$; the tent acts at a right angle to it,
  along $\hat{\mathbf u}_{ij}$ turned by $+90°$. A positive entry makes a particle circle its neighbour
  (counter-clockwise on screen), so clusters rotate and orbit each other.

### Motion

The acceleration of particle $i$ is

$$\mathbf a_i = k\, r_{\max} \sum_{j \ne i,\ d_{ij} < r_{\max}} F\!\left(\frac{d_{ij}}{r_{\max}}, M_{t_i t_j}\right) \hat{\mathbf u}_{ij}$$

with the force scale $k$ (in $1/\text{s}^2$; the factor $r_{\max}$ makes the motion look the same at any
interaction radius). One time step $\Delta t$ updates all particles with the semi-implicit Euler method
and exponential friction:

$$\mathbf v_i \leftarrow 2^{-\Delta t / t_{1/2}}\, \mathbf v_i + \mathbf a_i\, \Delta t, \qquad \mathbf x_i \leftarrow \mathbf x_i + \mathbf v_i\, \Delta t .$$

All accelerations are computed from the old positions before any particle moves. The **friction
half-life** $t_{1/2}$ is the time in which a free particle loses half of its speed. Under a constant
acceleration $a$ the speed approaches $a\,\Delta t / (1 - 2^{-\Delta t/t_{1/2}}) \approx a\, t_{1/2} / \ln 2$:
a short half-life gives calm, nearly static structures, a long one lively and chaotic motion.

### Why asymmetry makes things move

If $M$ is symmetric, the force of $j$ on $i$ is exactly opposite to the force of $i$ on $j$ (Newton's third
law), so $\sum_i \mathbf a_i = 0$ and the total momentum only decays: $\mathbf P \leftarrow 2^{-\Delta t / t_{1/2}}\,\mathbf P$.
Such systems settle into still patterns. With an asymmetric matrix the pair forces no longer cancel.
For $M = \begin{pmatrix} 0 & 1 \\ -1 & 0 \end{pmatrix}$ a particle of type 0 is pulled towards a particle of
type 1 while that one is pushed away, so both accelerate in the same direction and the pair runs off
together. Larger groups of types combine such chases into membranes, rotating cells and travelling
creatures. The tests check both facts.

### Neighbour search

Checking all $N(N-1)$ pairs would cost 100 million distance computations per step for 10,000 particles.
Instead, each step sorts the particles into a $G \times G$ grid with $G = \lfloor 1 / r_{\max} \rfloor$
(capped at 512), so every cell is at least $r_{\max}$ wide and every interacting pair lies in the same
cell or in two neighbouring cells of the $3 \times 3$ block around a cell (taken cyclically on the torus;
on grids smaller than $3 \times 3$ each cell is scanned once). The sort is a stable counting sort that
also copies positions and types into cell order, so a scan over a cell reads memory contiguously. The
forces are then summed in parallel, one particle per loop index, each in a fixed order, so a run is
exactly reproducible from its seed whatever the number of threads.

### Drawing

Each particle is an instanced quad whose fragment shader draws an antialiased disc (or a glow, a ring,
or a disc that turns white with speed). When the world wraps, every periodic copy of the square that
overlaps the window is drawn too, so structures crossing an edge look continuous. The particles are
drawn into an off-screen half-float image; with **trails** on that image is not cleared but faded
towards the background, $I \leftarrow p\, I + (1 - p)\, B$ with the persistence $p$, so older frames
die out exponentially. Type $i$ of $n$ gets the palette colour at $t = (i + \tfrac12)/n$.

## Build and run

Requirements: a JDK from 17 to 24 (tested with 21) and a graphics driver with OpenGL 3.3. The Gradle
wrapper downloads Gradle 8.14.3 and the libraries from Maven Central: LWJGL 3.4.1 (GLFW, OpenGL),
imgui-java 1.92.7.1 (Dear ImGui) and, for the tests, JUnit 5.14.5. The distribution contains the native
libraries of the platform that built it; Dear ImGui's native library exists for Linux and Windows on x64
and for macOS on Intel and Apple silicon.

```sh
./gradlew run                                   # build and start
./gradlew run --args="--preset chains --seed 1" # with options
./gradlew test                                  # unit tests
./gradlew build installDist                     # compile, test, build the distribution
build/install/Particle_Life/bin/Particle_Life   # start the installed program (Particle_Life.bat on Windows)
```

`./gradlew build` also writes `build/distributions/Particle_Life-2.0.0.zip` and `.tar` with the same
start scripts; the shaders and palettes are packaged in the application jar, so the program runs from any
directory. On macOS the start scripts add `-XstartOnFirstThread`, which GLFW needs there.

A headless smoke run (used by CI; needs `xvfb`) starts the program on a virtual display; exit status
124, "still running when the timeout expired", counts as success:

```sh
timeout 20 xvfb-run -a build/install/Particle_Life/bin/Particle_Life; test $? -eq 124
```

### Command line

```
Usage: Particle_Life [options]

  --particles N      number of particles (default 10000)
  --types K          number of particle types, 1..32 (default 6)
  --preset NAME      matrix preset: random, symmetric, chains, snakes, predator-prey, cells, zero (default random)
  --matrix FILE      read the interaction matrix from a text file (sets the number of types)
  --layout NAME      initial positions: uniform, gaussian, disk, ring, spiral (default uniform)
  --law NAME         force law: classic, smooth, swirl (default classic)
  --dt SECONDS       time step (default 0.01)
  --steps-per-frame N  physics steps per drawn frame, 1..10 (default 1)
  --seed S           random seed, for reproducible runs (default: random)
  --threads T        physics threads (default: number of processors)
  --palette NAME     palette to start with (default: hue wheel)
  --palettes DIR     also load the *.map palette files in DIR
  --size WxH         window size in pixels (default 1280x800)
  --hide-gui         start with the control panel hidden
  --frames N         quit after N frames
  --screenshot FILE  save a PNG of the last frame and quit (after 300 frames unless --frames)
  --benchmark STEPS  run STEPS physics steps without a window, print the timing and quit
  --help             show this text
```

`--benchmark` also prints a fingerprint of the final positions. The same seed gives the same fingerprint
with any `--threads` value, and since the physics uses only correctly rounded arithmetic and `StrictMath`,
also on other machines and JDKs.

### Defaults

| Parameter | Value | Parameter | Value |
| --- | --- | --- | --- |
| particles | 10,000 | interaction radius $r_{\max}$ | 0.03 |
| types | 6 | repulsion radius $\beta$ | 0.3 |
| time step $\Delta t$ | 0.01 s | friction half-life $t_{1/2}$ | 0.04 s |
| steps per frame | 1 | force scale $k$ | 40 |
| force law | classic | wrapping | on |

## Controls

The panel on the left (hide it with `h`) shows the frame rate, the time per physics step and the
simulated time, a Pause and a Step button, and these sections:

* **Particles**: particle count and number of types (applied when the slider is released), the
  position layout (uniform, gaussian, disk, ring, spiral) with **Positions [p]**, the type layout
  (random, balanced, stripes, sectors, rings) with **Types [t]**, and a bar for each type's count.
* **Matrix**: the interaction matrix as coloured cells, green for attraction and red for repulsion; row
  $a$, column $b$ is $M_{ab}$. Left click adds 0.2, right click subtracts 0.2, middle click sets 0 (values
  stay in $[-1, 1]$); hovering shows the value. Below it the preset with **New [m]**, and **Copy** /
  **Paste** of the matrix as text through the clipboard. Changing the number of types keeps the existing
  entries, fills the new ones from the preset and gives every particle a new type from the type layout.
* **Physics**: time step, steps per frame, $r_{\max}$, $\beta$, friction half-life, force scale, force law,
  wrapping, and the number of physics threads.
* **Graphics**: palette, style (disc, glow, ring, speed), particle size, trails and their persistence,
  world border.
* **Mouse**: what left-dragging does (drag particles along, spawn new ones, erase), the cursor radius, and
  the type of spawned particles (random or a chosen type).
* **Keys and mouse**: the table below, and the seed of the run.

Matrix presets: **random** (uniform in $[-1, 1]$), **symmetric** (random, $M_{ab} = M_{ba}$),
**chains** (1 to itself, 0.4 to the two neighbouring types, -0.3 to the rest), **snakes** (1 to itself,
0.25 to the next type), **predator-prey** (type $a$ chases $a+1$ with 0.8, which flees with -0.8; 0.3 to
itself), **cells** (0.6 to 1 to itself, -0.5 to 0.1 to the others), **zero** (only the core acts).
"Next" is taken cyclically.

| Input | Action |
| --- | --- |
| Left drag | Use the mouse tool inside the cursor circle (drag, spawn, erase) |
| Right or middle drag, arrow keys | Move the camera |
| Scroll, `+` / `=`, `-` | Zoom (scrolling keeps the point under the mouse in place) |
| Ctrl + scroll | Particle size |
| Shift + scroll | Cursor radius |
| `z` / `Z` | Reset the view / zoom until the world fills the window |
| Space, `n` | Pause or resume, advance one step |
| `m` | New matrix from the current preset |
| `r` / `R` | Next / previous preset, applied at once |
| `p`, `x` / `X` | Reset positions, next / previous layout |
| `t` | Reassign the types with the type layout |
| `v` / `V` | Next / previous force law |
| `s` / `S`, `l` / `L` | Next / previous style, palette |
| `w`, `c` | Toggle wrapping, trails |
| `1` `2` `3` | Mouse tool: drag, spawn, erase |
| Ctrl+C / Ctrl+V | Copy / paste the matrix (Cmd on macOS) |
| `h`, F11, F12 | Hide the panel, full screen, save a screenshot (`particle-life-<date>-<time>.png`) |

Letter shortcuts follow the keyboard layout (they use the typed character); they are ignored while a
text field of the panel has the focus.

## File formats

**Matrix text** (clipboard and `--matrix`): one row per line, entries separated by spaces, for example

```
1.000000 0.250000 0.000000
0.000000 1.000000 0.250000
0.250000 0.000000 1.000000
```

Copy writes six decimals. Reading is forgiving: commas, semicolons and brackets also separate entries, and
any word that is not a decimal number is skipped, so `[[1, 0.25], [0, 1]]` works too. The number count
must be a perfect square $n^2$ with $n \le 32$; anything else is rejected rather than guessed.

**Palettes** (`src/main/resources/palettes/*.map`, listed in `index.txt`, and `--palettes DIR`): one colour
per line, either `R G B` with integers 0 to 255 (anything after the third number is ignored) or
`#rrggbb`; other lines are skipped. The colours are spread evenly over $[0, 1]$ and interpolated linearly.
Built in: hue wheel, neon, ember, lagoon, candy, meadow.

**Shaders** (`src/main/resources/shaders`): `particle.vert` / `particle.frag` draw the particles,
`screen.vert` / `screen.frag` fade and present the trail image (GLSL 3.30 core).

## Tests

`./gradlew test` runs 93 JUnit 5 tests:

* `TorusTest`: wrapping into $[0, L)$ including the rounding pitfall at $-\varepsilon$, shortest
  displacements, and the torus distance as a metric bounded by half the diagonal.
* `ForceLawTest`: core values ($-1$ at contact, 0 at $\beta$), the tent and sine peaks, zero beyond
  $r_{\max}$, continuity of every law, the swirl direction.
* `CellGridTest`: the grid finds exactly the pairs a brute-force search finds (each once), for grids from
  1 x 1 to 33 x 33, with and without wrapping, with points on cell borders and walls; stable cell order.
* `SimulationTest`: grid sums equal brute-force sums for every law; the same seed gives bit-identical
  runs with 1, 3 and 4 threads; one step from rest matches the formula; friction halves the speed after
  one half-life; with a symmetric matrix the forces sum to zero and the momentum decays exactly by the
  friction factor; a chasing pair runs off; the core separates overlapping particles; an attracting pair
  settles at the core radius; wrapping, walls, forces across the edge; changing counts; spawn, erase, drag.
* `RulePresetTest`, `RuleTextTest`: preset patterns and ranges, the matrix text format (round trips,
  separators, rejected input).
* `PalettesTest`, `AssetsTest`, `CameraTest`, `OptionsTest`, `SessionTest`: palette parsing and
  sampling, packaged shaders and palettes, view transforms, the command line, clipboard copy and paste.

## Source

* `src/main/java/particlelife/sim`: the physics, without any graphics: `Simulation` (state and time
  step), `ForceLaw`, `CellGrid`, `Torus`, `RuleMatrix`, `RuleText`, `RulePreset`, `Layout`, `TypeLayout`,
  `PhysicsParams`, `WorkerPool`.
* `src/main/java/particlelife/gfx`: OpenGL drawing (`ParticleRenderer`, `TrailBuffer`, `ShaderProgram`,
  `Screenshot`), the view (`Camera`), palettes (`ColourRamp`, `Palettes`) and packaged files (`Assets`).
* `src/main/java/particlelife/gui`: the Dear ImGui panel (`ControlPanel`) and the mouse tools.
* `src/main/java/particlelife`: `Launcher` (entry point), `Options`, `Session` (settings and actions),
  `App` (window, frame loop, input).

## Licence

MIT, like the rest of this repository.
