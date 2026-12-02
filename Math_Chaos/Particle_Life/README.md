# Particle Life

Ten thousand coloured particles on a torus. Every colour (type) pulls on or pushes away every other
colour with its own strength, and the rules need not be mutual: red may chase green while green flees
from red. From one small matrix of numbers come cells with membranes, chains, swarms, and "creatures"
that travel and spin. The program is a Java desktop application: the physics runs on several threads,
OpenGL draws the particles (discs, glows, comets, trails, bloom), and a Dear ImGui panel changes every
parameter while the simulation runs.

![Particle Life with its control panel](images/screenshot.png)

![Seven packaged scenes after twelve simulated seconds](images/gallery.jpg)

## Quick start

```sh
cd Math_Chaos/Particle_Life
./gradlew run                                   # build and start (random matrix, 10,000 particles)
./gradlew run --args="--scene hunters"          # start from a packaged scene
./gradlew run --args="--help"                   # every command-line option
```

Needs a JDK from 17 to 24 and a graphics driver with OpenGL 3.3. Then:

1. Click a cell of the **Rules** matrix (left +0.2, right -0.2, middle 0) and watch the colours react.
2. Press `m` for a new random matrix, `r` for the next matrix preset, `x` for the next arrangement,
   `s` for the next particle style, `l` for the next palette.
3. Drag with the left button to push particles around; press `2` to spawn and `3` to erase; press `4`
   and click a particle to inspect it.
4. `F1` shows every key, `a` switches between the basic and the advanced panel, and every control has a
   tooltip.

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

### Force laws

Only pairs closer than the interaction radius $r_{\max}$ interact. For such a pair let
$r = d_{ij} / r_{\max} \in [0, 1)$ and let $\beta \in (0, 1)$ be the repulsion radius (0.3 by default).
A force law gives the dimensionless force of $j$ on $i$ as a **radial** part along the unit vector
$\hat{\mathbf u}_{ij}$ from $i$ towards $j$ (positive pulls) and a **tangential** part along
$\hat{\mathbf u}_{ij}$ turned by $+90°$. The default law, **classic**, has no tangential part:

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
everywhere. Write $\text{core}(r) = r/\beta - 1$ for $r < \beta$ and $\text{tent}(r) = 1 - |2r - 1 - \beta|/(1 - \beta)$
for $\beta \le r < 1$ (both zero elsewhere). The eight laws (`--law`, key `v`) are:

| Law | Radial force | Tangential force |
| --- | --- | --- |
| `classic` | $\text{core}(r) + a\,\text{tent}(r)$ | 0 |
| `smooth` | $\text{core}(r) + a \sin\big(\pi (r - \beta)/(1 - \beta)\big)$ for $r \ge \beta$ | 0 |
| `swirl` | $\text{core}(r)$ | $a\,\text{tent}(r)$ |
| `inverse` | $\big(\text{core}(r) + a\,\text{tent}(r)\big) / \max(r, r_0)$ | 0 |
| `inverse-square` | $\big(\text{core}(r) + a\,\text{tent}(r)\big) / \max(r, r_0)^2$ | 0 |
| `rotator` | $\text{core}(r)$ | $a\,(1 - r)$ |
| `rotator-attract` | $(1 - r)\cos(\pi a) + 2\,\text{core}(r)$ | $(1 - r)\sin(\pi a)$ |
| `planets` | $g / \max(r, r_0)^2$, whatever $a$ is | 0 |

with $r_0 = 0.02$ (keeps the inverse laws finite at contact) and $g = 0.01$. In words:

* **smooth**: the tent is replaced by the half sine wave, same zeros and peak, smooth at the peak.
* **swirl**: only the core acts along $\hat{\mathbf u}_{ij}$; a positive entry makes a particle circle its
  neighbour counter-clockwise on screen, so clusters rotate and orbit each other.
* **inverse**, **inverse-square**: the classic force divided by $r$ or $r^2$: longer reach and much
  stronger close up.
* **rotator**: a sideways force $a(1 - r)$ on top of the core.
* **rotator-attract**: the neighbour pulls with strength $1 - r$ in the direction turned by $180° \cdot a$:
  $a = 0$ attracts, $a = 1/2$ pushes sideways, $a = \pm 1$ repels; the doubled core keeps particles apart.
* **planets**: inverse-square gravity between all particles that ignores the matrix (use a long friction
  half-life, about 1 s, and a large force scale).

### Motion

The acceleration of particle $i$ is

$$\mathbf a_i = k\, r_{\max} \sum_{j \ne i,\ d_{ij} < r_{\max}} \Big( F_\text{rad}\!\left(\tfrac{d_{ij}}{r_{\max}}, M_{t_i t_j}\right) \hat{\mathbf u}_{ij}
 + F_\text{tan}\!\left(\tfrac{d_{ij}}{r_{\max}}, M_{t_i t_j}\right) \hat{\mathbf u}_{ij}^{\perp} \Big)$$

with the force scale $k$ (in $1/\text{s}^2$; the factor $r_{\max}$ makes the motion look the same at any
interaction radius). One time step $\Delta t$ updates all particles with the semi-implicit Euler method
and exponential friction:

$$\mathbf v_i \leftarrow 2^{-\Delta t / t_{1/2}}\, \mathbf v_i + \mathbf a_i\, \Delta t, \qquad \mathbf x_i \leftarrow \mathbf x_i + \mathbf v_i\, \Delta t .$$

All accelerations are computed from the old positions before any particle moves. The **friction
half-life** $t_{1/2}$ is the time in which a free particle loses half of its speed. Under a constant
acceleration $a$ the speed approaches $a\,\Delta t / (1 - 2^{-\Delta t/t_{1/2}}) \approx a\, t_{1/2} / \ln 2$:
a short half-life gives calm, nearly static structures, a long one lively and chaotic motion.

The time step is fixed by default (0.01 s), which makes a run reproducible. With **automatic time step**
(`--auto-dt`, key `d`) it follows the real time between two frames divided by the steps per frame,
limited to $[0.001, 0.05]$ s, so the simulation runs at the speed of the clock.

### Why asymmetry makes things move

If $M$ is symmetric, the force of $j$ on $i$ is exactly opposite to the force of $i$ on $j$ (Newton's third
law), so $\sum_i \mathbf a_i = 0$ and the total momentum only decays: $\mathbf P \leftarrow 2^{-\Delta t / t_{1/2}}\,\mathbf P$.
Such systems settle into still patterns. With an asymmetric matrix the pair forces no longer cancel.
For $M = \begin{pmatrix} 0 & 1 \\ -1 & 0 \end{pmatrix}$ a particle of type 0 is pulled towards a particle of
type 1 while that one is pushed away, so both accelerate in the same direction and the pair runs off
together. Larger groups of types combine such chases into membranes, rotating cells and travelling
creatures. The tests check both facts for every law.

### Neighbour search

Checking all $N(N-1)$ pairs would cost 100 million distance computations per step for 10,000 particles.
Instead, each step sorts the particles into a $G \times G$ grid with $G = \lfloor 1 / r_{\max} \rfloor$
(capped at 512), so every cell is at least $r_{\max}$ wide and every interacting pair lies in the same
cell or in two neighbouring cells of the $3 \times 3$ block around a cell (taken cyclically on the torus;
on grids smaller than $3 \times 3$ each cell is scanned once). The sort is a stable counting sort that
also copies positions and types into cell order, and the forces are computed in that order, so a scan
over a cell reads memory contiguously. On a torus with at least three cells per side every neighbour
cell carries the shift (0 or $\pm 1$ world width) that makes its coordinates adjacent, so the inner loop
needs no wrapping tests. The forces are summed in parallel, each particle's sum in a fixed order, so a run
is exactly reproducible from its seed whatever the number of threads.

### Drawing

Each particle is an instanced quad, aligned with its velocity, whose fragment shader draws an antialiased
capsule: a disc, or a disc with a tail. Everything is measured in framebuffer pixels, so a high-density
display gets crisp edges, and the panel scales with the display. When the world wraps, every periodic
copy of the square that overlaps the window is drawn too, so structures crossing an edge look continuous.
The particles are drawn into an off-screen half-float image; with **trails** on that image is not cleared
but faded towards the background, $I \leftarrow p\, I + (1 - p)\, B$ with the persistence $p$, so older
frames die out exponentially. With **glow** (bloom) the bright parts of the image are extracted,
blurred with a 9-tap Gaussian at half and at quarter resolution, and added back. Type $i$ of $n$ gets the
palette colour at $t = (i + \tfrac12)/n$.

## Build and run

Requirements: a JDK from 17 to 24 (tested with 21) and a graphics driver with OpenGL 3.3. The Gradle
wrapper downloads Gradle 8.14.3 and the libraries from Maven Central: LWJGL 3.4.1 (GLFW, OpenGL),
imgui-java 1.92.7.1 (Dear ImGui) and, for the tests, JUnit 5.14.5.

```sh
./gradlew run                                   # build and start
./gradlew run --args="--preset chains --seed 1" # with options
./gradlew test                                  # unit tests
./gradlew build installDist                     # compile, test, build jars and the distribution
build/install/Particle_Life/bin/Particle_Life   # start the installed program (Particle_Life.bat on Windows)
java -jar build/libs/Particle_Life-all.jar      # one jar with every library of this platform
./gradlew platformZips                          # distributions for Windows, Linux and macOS
```

`./gradlew build` writes `build/libs/Particle_Life-all.jar` (all libraries and the native libraries of the
platform that built it; on macOS start it with `java -XstartOnFirstThread -jar ...`) and
`build/distributions/Particle_Life-2.1.0.zip` and `.tar` with start scripts. The shaders, palettes and
scenes are packaged in the jars, so the program runs from any directory.

### Windows, Linux and macOS distributions

`./gradlew platformZips` (or `windowsZip`, `linuxZip`, `macosZip`) builds a zip for each platform on any
machine: `Particle_Life/lib` holds the application jar, the libraries and the native libraries of the
target, `Particle_Life/bin` the launchers (`packaging/<platform>`):

| Platform | Launchers |
| --- | --- |
| Windows (x64) | `Particle_Life-window.bat` (double-click, no console window) and `Particle_Life.bat` (keeps a console for messages and `--help`) |
| Linux (x64) | `Particle_Life` |
| macOS (Intel and Apple silicon) | `Particle_Life` (starts Java with `-XstartOnFirstThread`) |

The launchers use the Java runtime in `jre/` next to `bin/` if there is one, else `JAVA_HOME`, else `java`
from the `PATH`. `./gradlew windowsZip -PjreDir=/path/to/windows-jre` copies that runtime into the zip, which
then runs without a Java installation.

### Headless smoke run

A smoke run (used by CI; needs `xvfb` and `libgl1-mesa-dri`) starts the program on a virtual display;
exit status 124, "still running when the timeout expired", counts as success:

```sh
timeout 20 xvfb-run -a build/install/Particle_Life/bin/Particle_Life; test $? -eq 124
timeout 60 xvfb-run -a build/install/Particle_Life/bin/Particle_Life --scene snakes --hide-gui --screenshot snakes.png
```

## Command line

```
Particle Life 2.1.0: particles of several types attract or repel each other.

Usage: Particle_Life [options]

World
  --particles N        number of particles, 0..500000 (default 10000)
  --types K            number of particle types, 1..32 (default 6)
  --preset NAME        matrix preset: random, symmetric, chains, chains-2, chains-3, snakes, predator-prey, cells, zero (default random)
  --matrix FILE        read the interaction matrix from a text file (sets the number of types)
  --layout NAME        initial positions: uniform, centered, gaussian, disk, ring, rainbow-ring, colour-battle, colour-wheel, line, spiral, rainbow-spiral (default uniform)
  --type-layout NAME   initial types: random, balanced, stripes, sectors, rings, randomize-10, rotate, flip, more-of-first (default random)
  --scene NAME|FILE    start from a packaged scene or a scene file (see --list)
  --seed S             random seed, for reproducible runs (default: random)

Physics
  --law NAME           force law: classic, smooth, swirl, inverse, inverse-square, rotator, rotator-attract, planets (default classic)
  --rmax R             interaction radius in world units, 0.001..0.5 (default 0.03)
  --beta B             repulsion radius as a fraction of rmax, 0.01..0.99 (default 0.3)
  --half-life T        friction half-life in seconds, 0.001..10 (default 0.04)
  --force-scale K      force scale, 0..1000 (default 40)
  --dt SECONDS         time step (default 0.01)
  --auto-dt            time step follows the frame time (the simulation runs at clock speed)
  --steps-per-frame N  physics steps per drawn frame, 1..10 (default 1)
  --no-wrap            closed box with walls instead of a torus
  --threads T          physics threads (default: number of processors)

Look
  --style NAME         particle style: disc, glow, ring, speed, speed-fade, white, flat, comet (default disc)
  --palette NAME       palette to start with (default: hue wheel; see --list)
  --palettes DIR       also load the *.map palette files in DIR
  --particle-size R    particle radius in world units, 0.0001..0.05 (default 0.0025)
  --trails             leave fading trails
  --trail-persistence P  fraction of the trail image kept per frame, 0..0.995 (default 0.9)
  --bloom              soft glow around bright areas
  --size WxH           window size in pixels (default 1280x800)
  --ui-scale F         scale of the control panel, 0.5..4 (default: from the display)
  --fullscreen         start in full screen
  --no-vsync           do not wait for the display refresh
  --hide-gui           start with the control panel hidden
  --advanced           start with the advanced panel

Output
  --frames N           quit after N frames
  --screenshot FILE    save a PNG of the last frame and quit (after 300 frames unless --frames)
  --record DIR         save every frame as a PNG (frame-000001.png, ...) into DIR
  --benchmark STEPS    run STEPS physics steps without a window, print the timing and quit
  --warmup N           with --benchmark: N untimed steps first (default 0)

Information
  --list               list the presets, layouts, laws, styles, palettes and scenes
  --version            print the version
  --help               show this text

Examples
  Particle_Life --preset chains --seed 1
  Particle_Life --scene cells --bloom
  Particle_Life --particles 20000 --types 8 --law swirl --style comet --trails
  Particle_Life --scene orbits --screenshot orbits.png --size 1600x1000
  Particle_Life --benchmark 500 --warmup 50 --seed 7 --threads 4
```

Names are matched by their letters and digits, ignoring case, spaces and dashes: `--law "rotator attr"`,
`--layout "color wheel"` and `--preset "Fully Random"` work. Options of the form `--name=value` are
accepted too. A value outside its range, an unknown name (the message lists the valid ones) or an
unreadable file stops the program with exit status 2 and a message. Values given on the command line
replace those of a `--scene`.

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
simulated time, Pause, Step and Help buttons, and these sections. The **basic** panel shows what most
runs need; the **advanced** panel (key `a`, or `--advanced`) adds the settings marked below.

* **Particles**: particle count and number of types (applied when the slider is released), the position
  layout with **Positions [p]**, a bar for each type's count; advanced: the type layout with **Types [t]**.
* **Rules**: the interaction matrix as coloured cells, green for attraction and red for repulsion; row
  $a$, column $b$ is $M_{ab}$. Left click adds 0.2, right click subtracts 0.2, middle click sets 0 (values
  stay in $[-1, 1]$); hovering shows the value. Below it the preset with **New [m]**, and **Copy** /
  **Paste** of the matrix as text through the clipboard. Changing the number of types keeps the existing
  entries, fills the new ones from the preset and gives every particle a new type.
* **Physics**: $r_{\max}$, friction half-life, force scale, wrapping, force law; advanced: $\beta$,
  automatic time step or fixed $\Delta t$, steps per frame, number of physics threads.
* **Appearance**: palette, style, particle size, trails and their persistence, glow and its strength,
  world border; advanced: periodic copies, particle opacity.
* **Mouse**: what left-dragging does (drag, spawn, erase, inspect), the cursor radius, the type of spawned
  particles; advanced: the cursor shape (circle, square, infinity = everything).
* **Scenes**: a packaged scene with **Load**, **Save scene** (to `particle-life-<date>-<time>.scene`);
  advanced: load a scene file by path.
* **View settings** (advanced): camera speed, zoom step, panel opacity, the seed of the run.

**Help** (`F1` or `?`) is an overlay with every key. The **inspect** tool (key `4`) marks the nearest
particle to a click and shows its type, position, velocity, speed and the number of neighbours within
$r_{\max}$ in a small window. The status line at the bottom of the window confirms every action, and shows
`REC n` while frames are being recorded.

| Input | Action |
| --- | --- |
| Left drag | Use the mouse tool inside the cursor shape (drag, spawn, erase) |
| Right or middle drag, `arrows` | Move the camera |
| Scroll, `+`, `-` | Zoom (scrolling keeps the point under the mouse in place) |
| Ctrl + scroll | Particle size |
| Shift + scroll | Cursor size |
| `z` / `Z` | Reset the view / zoom until the world fills the window |
| `space`, `n` | Pause or resume, advance one step |
| `m` | New matrix from the current preset |
| `r` / `R` | Next / previous matrix preset, applied at once |
| `p`, `x` / `X` | Reset positions, next / previous position layout |
| `t`, `y` / `Y` | Reassign the types with the type layout, next / previous type layout |
| `v` / `V` | Next / previous force law |
| `w`, `d` | Toggle wrapping, fixed or automatic time step |
| `s` / `S`, `l` / `L` | Next / previous style, palette |
| `c`, `b` | Toggle trails, glow |
| `1` `2` `3` `4` | Mouse tool: drag, spawn, erase, inspect |
| `g` / `G` | Next / previous cursor shape |
| `a`, `h` | Toggle the advanced panel, hide the panel |
| `F1`, `?` | Help overlay |
| `ctrl+c` / `ctrl+v` | Copy / paste the matrix (Cmd on macOS) |
| `ctrl+s` | Save the scene to `particle-life-<date>-<time>.scene` |
| `F10` | Start / stop recording PNG frames into `particle-life-rec-<date>-<time>/` |
| `F11`, `F12` | Full screen, save a screenshot (`particle-life-<date>-<time>.png`) |
| `esc` | Close the help, deselect the inspected particle |

Letter shortcuts follow the keyboard layout (they use the typed character); they are ignored while a
text field of the panel has the focus.

### Presets, layouts, styles

**Matrix presets** (`--preset`, key `r`): **random** (uniform in $[-1, 1]$), **symmetric** (random,
$M_{ab} = M_{ba}$), **chains** (1 to itself, 0.4 to the two neighbouring types, -0.3 to the rest),
**chains-2** (0.8 to itself, +0.6 to the next type, -0.6 to the previous one: directed chains that crawl),
**chains-3** (random chains: self 0.5 to 1, neighbours 0.2 to 0.7 each way, others -0.4 to 0.05),
**snakes** (1 to itself, 0.25 to the next type), **predator-prey** (type $a$ chases $a+1$ with 0.8, which
flees with -0.8; 0.3 to itself), **cells** (0.6 to 1 to itself, -0.5 to 0.1 to the others), **zero** (only
the core acts). "Next" is taken cyclically. `fully random` and `symmetry` are accepted as names too.

**Position layouts** (`--layout`, key `x`): **uniform**, **centered** (a disc of radius 0.15), **gaussian**,
**disk** (radius 0.3), **ring**, **line**, **spiral**, and four that also assign the types:
**rainbow-ring** (type by angle), **colour-wheel** (a disc in pie slices), **colour-battle** (one blob per
type on a circle) and **rainbow-spiral** (type grows along the spiral).

**Type layouts** (`--type-layout`, key `y`): **random**, **balanced** (equal counts), **stripes**
(`slices`), **sectors**, **rings** (`onion`), **randomize-10** (a tenth of the particles get a new type),
**rotate** (every type moves to the next), **flip** (reverses the order), **more-of-first** (biased towards
the first types).

**Styles** (`--style`, key `s`): **disc**, **glow** (additive soft sprite), **ring**, **speed** (fast
particles turn white), **speed-fade** (slow particles dim), **white**, **flat** (hard-edged, no
antialiasing), **comet** (a tail along the velocity).

**Palettes** (`--palette`, key `l`): `hue wheel`, `perceptual` (constant OKLCH lightness, all types look
equally bright), `neon`, `ember`, `lagoon`, `candy`, `meadow`, `rainbow-smooth-12`, `rainbow-sunset`,
`yuv-to-rgb-curves-002`, `yuv-to-rgb-curves-003` and `okabe-ito` (the colour-blind-safe set of Okabe and Ito).

**Scenes** (`--scene`): `cells`, `chains`, `snakes`, `hunters`, `beads`, `rings`, `comets`. A scene is a seed
plus a preset and settings, so it gives the same system on every machine.

## File formats

**Matrix text** (clipboard and `--matrix`): one row per line, entries separated by spaces, for example

```
1.000000 0.250000 0.000000
0.000000 1.000000 0.250000
0.250000 0.000000 1.000000
```

Copy writes six decimals. Reading is forgiving: commas, semicolons and brackets also separate entries, and
any word that is not a decimal number is skipped, so `[[1, 0.25], [0, 1]]` works too. The number count
must be a perfect square $n^2$ with $n \le 32$, and every entry must lie in $[-10, 10]$; anything else is
rejected with a reason rather than guessed.

**Palettes** (`src/main/resources/palettes/*.map`, listed in `index.txt`, and `--palettes DIR`): one colour
per line, either `R G B` with integers 0 to 255 (anything after the third number is ignored) or
`#rrggbb`; other lines are skipped. The colours are spread evenly over $[0, 1]$ and interpolated linearly.
A palette lookup ignores case, spaces, dashes and a trailing `.map`.

**Scenes** (`--scene FILE`, `ctrl+s`): `key = value` lines, `#` starts a comment, every key is optional.

```
# a cell-forming run
particles = 8000
types = 6
seed = 3
preset = cells
law = classic
rmax = 0.03
style = disc
matrix = 1 0.2 ; -0.3 1
```

Keys: `particles`, `types`, `seed`, `preset`, `layout`, `type-layout`, `law`, `dt`, `steps-per-frame`,
`rmax`, `beta`, `half-life`, `force-scale`, `wrap`, `palette`, `style`, `particle-size`, `trails`,
`trail-persistence`, `bloom`, `matrix` (rows separated by `;`, full precision). A scene written by the
program contains all of them, so it reproduces the run exactly (the particles are placed again from the
seed). Unknown keys, repeated keys and values out of range are errors that name the line.

**Output**: screenshots are PNG files of the window's framebuffer (`F12`, `--screenshot`); a recording is a
numbered PNG sequence (`F10`, `--record DIR`), which `ffmpeg -framerate 60 -i DIR/frame-%06d.png -pix_fmt yuv420p out.mp4`
turns into a video. Files are written to a temporary name and moved into place, so a crash never leaves a
half-written file.

**Shaders** (`src/main/resources/shaders`): `particle.vert` / `particle.frag` draw the particles,
`screen.vert` / `screen.frag` fade, blur and present the image (GLSL 3.30 core).

## Safety and limits

Everything that comes from outside is validated before it is used: files are read only if they are regular
UTF-8 text without NUL characters and not larger than 1 MiB (palette files 256 KiB, scene files 256 KiB; at
most 256 palette files per directory, 4096 colours per palette), numbers must be finite and inside their
range, names must match a known value, and nothing is evaluated or executed. At most 500,000 particles and
32 types are supported, a recording stops after 100,000 frames. The program writes only the files you ask for
(screenshots, scenes, recordings) into the working directory or the path you give.

## Performance

`--benchmark STEPS --warmup W` times the physics alone. The cost of a step is about the number of
particles times the number of neighbours within $r_{\max}$, so clustered states cost more than the uniform
start. Measured on a 4-core machine that was shared with other jobs (load average 15 to 27, so the wall-clock
times are two to four times slower than on an idle machine; 10,000 particles, 6 types, random matrix,
seed 7, the first 300 steps of a clustering run, best of five, JDK 21):

| | Before | After |
| --- | --- | --- |
| CPU time of one thread, 300 steps | 5.3 s | 4.2 s (-21 %) |
| `--threads 1`, wall time per step | 64 ms | 59 ms |
| `--threads 4`, wall time per step | 49 ms | 23 ms |

The gain comes from walking the particles in cell order (contiguous memory for a particle and its
neighbours), shifted neighbour cells instead of per-pair wrapping tests, accelerations stored in cell
order, and a parallel integration step. A GPU path was not added: the OpenGL 3.3 context has no compute
shaders, and on machines without a GPU (virtual displays use a software rasteriser) it would not be faster.

## Tests

`./gradlew test` runs the JUnit 5 tests (compiled with `-Xlint:all -Werror`):

* `TorusTest`: wrapping into $[0, L)$ including the rounding pitfall at $-\varepsilon$, shortest
  displacements, and the torus distance as a metric bounded by half the diagonal.
* `ForceLawTest`: core values ($-1$ at contact, 0 at $\beta$), the tent and sine peaks, zero beyond
  $r_{\max}$, continuity, the swirl direction, the inverse laws as the classic force over $r$ and $r^2$,
  the rotator and rotator-attract components, planets as inverse-square gravity, the alternative names.
* `CellGridTest`: the grid finds exactly the pairs a brute-force search finds (each once), for grids from
  1 x 1 to 33 x 33, with and without wrapping; the neighbour-cell shifts equal minimum-image differences.
* `SimulationTest`, `LawDynamicsTest`: grid sums equal brute-force sums for every law; the same seed gives
  bit-identical runs with 1, 3 and 4 threads, with a pinned fingerprint that is the same on JDK 17 and 21;
  one step from rest matches the formula; friction halves the speed after one half-life; zero total force
  and exactly decaying momentum with a symmetric matrix for every law; chasing pairs, spinning pairs,
  gravity; wrapping, walls, forces across the edge; changing counts; spawn, erase, drag.
* `CursorToolsTest`: circle, square and infinity shapes for drag, spawn and erase, across the world edge;
  nearest particle and neighbour count for the inspector.
* `LayoutTest`, `TypeLayoutTest`, `RulePresetTest`, `NamesTest`: every layout inside the world and
  reproducible, the layouts that set types, the type layouts, the matrix presets, name matching with the
  alternative spellings.
* `RuleTextTest`, `SceneTest`, `SafeFilesTest`, `PalettesTest`: the matrix text and scene formats
  (round trips, bounds, errors with line numbers), bounded and strict file reading, atomic writing,
  palettes (OKLCH values, lightness, size limits, broken files).
* `OptionsTest`, `SessionTest`, `LauncherTest`, `ShortcutsTest`, `AssetsTest`, `CameraTest`,
  `ScreenshotTest`: every command-line option and error, the automatic time step, scenes saved and loaded,
  clipboard, packaged files, the keys documented in this file.

## Source

* `src/main/java/particlelife/sim`: the physics, without any graphics: `Simulation` (state and time
  step), `ForceLaw`, `CellGrid`, `Torus`, `RuleMatrix`, `RuleText`, `RulePreset`, `Layout`, `TypeLayout`,
  `CursorShape`, `PhysicsParams`, `WorkerPool`, `Named` / `Names` (name lookup).
* `src/main/java/particlelife/gfx`: OpenGL drawing (`ParticleRenderer`, `TrailBuffer`, `ShaderProgram`,
  `Screenshot`, `Recorder`), the view (`Camera`), palettes (`ColourRamp`, `Palettes`), `RenderSettings`
  and packaged files (`Assets`).
* `src/main/java/particlelife/io`: bounded, atomic file access (`SafeFiles`) and scene files (`Scene`,
  `BuiltinScenes`).
* `src/main/java/particlelife/gui`: the Dear ImGui windows (`ControlPanel`, `Shortcuts`) and the mouse tools.
* `src/main/java/particlelife`: `Launcher` (entry point), `Options`, `Session` (settings and actions),
  `App` (window, frame loop, input).
* `packaging/`: start scripts of the platform distributions; `src/main/resources`: shaders, palettes, scenes.

## Licence

MIT, like the rest of this repository.
