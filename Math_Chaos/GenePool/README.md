# GenePool

An artificial-life simulation in the browser. A pool of swimming creatures lives on food bits that grow in
the water. Each creature's body (a tree of jointed rods), its rhythmic stroke, its colours, its diet and its taste
in mates are written in a genome of 92 bytes. Creatures swim by pushing against the water, bump into each other
and into the walls, eat what their mouth reaches, court the mates they find attractive and pass on a crossover of their
parents' genes with a few mutations. Nothing tells them how to swim: bodies and strokes that get somewhere leave more
offspring, so natural selection (food) and sexual selection (being chosen) breed better swimmers over time.

Plain HTML, CSS and JavaScript; no libraries, no build step.

![A pool of creatures with the controls](screenshot.png)

## Quick start

Serve the `GenePool/` folder and open <http://localhost:8000/>:

```bash
python3 -m http.server -d GenePool 8000
```

or open `GenePool/index.html` directly (it also works from `file://`). A pool starts at once. Click a creature to
see its genes, press `?` for the keyboard and mouse help, and open the **Info** tab for 29 short pages that explain the
program, the genome and the physics.

Address parameters:

| Parameter | Meaning |
| --- | --- |
| `?seed=TEXT` | seed of the random numbers; the same seed, preset, ecosystem settings and interventions repeat the same run step for step (the camera, speed and frame rate do not matter; another JavaScript engine may round `Math.sin` differently and drift apart) |
| `&preset=NAME` | starting pool: `random` (default), `neighbourhoods` (also `neighborhoods`), `froggies`, `speciation`, `race` (also `food race`), `bigbang` (also `big bang`), `barrier` (also `genetic barrier`), `diets` (also `two menus`), `empty`; case, spaces and hyphens do not matter |
| `&paused=1` | start paused |

Without a seed the page picks one and shows it in the Pool panel; *New pool* writes the seed and preset into
the address so that a reload repeats the run.

## Controls

Keyboard (press `?` in the page for this list):

| Key | Action |
| --- | --- |
| space | pause / resume |
| `.` | one step while paused |
| `[` `]` | slower / faster (0.25 to 16 steps per frame); the **Fastest** button runs as many steps as fit in 12 ms per frame |
| `R` | rendering on / off (off spends all the time on the simulation) |
| arrow keys, `+` `-`, `F` | pan, zoom, show the whole pool |
| `1` to `5` | mouse tool: select, creature, food, wall, erase |
| `M` `K` `C` | mutate, kill, clone the selected creature |
| `Esc` | deselect (and close the help) |
| `?` or `H` | help |

Mouse and touch: drag the water to pan, wheel (or pinch) to zoom about the pointer, click to select a creature,
double-click to add a random creature. The tool buttons at the bottom of the picture change what a click or drag does:
**Select**, **Creature** (add a random creature), **Food** (scatter food), **Wall** (drag to draw a wall, `Shift` snaps to
15 degrees) and **Erase** (remove a wall). The middle button, or two fingers, pans with any tool. Everything can be
reached with the keyboard, the tabs follow the arrow keys, inputs have labels, focus is visible and the layout works
at phone width without horizontal scrolling.

Panels (tabs on the right; below the picture on a phone):

- **Pool**: preset, seed, *New pool*, *Save pool* (downloads the whole state as JSON) and *Load pool*. **View**: camera
  mode, mouth and genital markers, the selected creature's goal line (green: food, pink: mate), collision flashes and
  trails (selected creature, all creatures, off). **Family tree** of the selected creature: ancestors above, descendants below,
  living creatures ringed and clickable.
- **Swimbot**: the selected creature enlarged, its family, age, energy, body, stroke, speed, diet, preference, goal and
  genome; *Mutate* (10 % of its genes), *Randomize*, *Clone*, *Kill*, *Save genome*; *Add random*, *Load genome*, and
  the eight named swimbots. **Genes**: a table of all 92 genes with sliders, decoded values and help text, grouped by
  segment block (changes act on the living creature at once), and a field to paste a genome as 184 hexadecimal digits.
- **Tweak**: 22 ecosystem settings in six groups (food, life and birth, senses and mating, cost of living, water,
  collisions); changes apply at once and carry over to the next *New pool*; *Defaults*.
- **Graph**: eight charts (creatures and food, mean speed, energy, generation, segments, age, genetic diversity, creatures
  by mate preference) with a read-out under the pointer and a *Download CSV* button; births, deaths, refused courtships,
  collisions and the deepest generation.
- **Info**: 29 pages on the program, the genome, development, strokes, swimming, drag, collisions, energy, diets,
  senses, mating, preferences, reproduction, selection, presets, named swimbots, camera, tools, editor, family
  trees, tweaking, statistics, files and scripting.

Camera modes: free, the busiest group (autotracking), the selected creature, a pair courting each other (mutual love), the most
prolific parent, the most efficient creature (energy gained per energy spent), the oldest virgin, the glutton (most food
eaten), the fastest swimmer and the oldest. The followed creature is selected.

## Presets

| Preset | Start |
| --- | --- |
| Random | 200 random creatures all over the pool; food grows everywhere |
| Neighbourhoods | six families, each 26 mutated copies of one random founder, in six places around the pool |
| Froggies | 150 variants of a hand-made frog: a head, a trunk and a mirrored pair of two-part kicking legs |
| Speciation | two founder populations that prefer look-alikes, on two food patches (left and right thirds) with no food between |
| Food race | 200 random creatures on the left quarter, among food spread once over the whole pool; new food grows mostly (90 %) on the right half and only slowly on the left quarter |
| Big bang | 200 random creatures packed in a disc in the middle (they push each other apart) |
| Genetic barrier | a wall splits the pool; 80 random creatures on each side; nothing (creatures, sight, genes) crosses it |
| Two menus | two food kinds, one in each half of the pool, and 100 creatures with each of the two extreme diets |
| Empty | food only; add creatures with the tools, *Add random*, *Load genome* or a named swimbot |

Named swimbots (Swimbot tab), each a hand-built genome that swims head first: **Darwin** (a frog), **Wallace** (an eel),
**Mendel** (a butterfly swimmer with two flapping fins), **Turing** (a striped snake), **Margulis** (a flagellate with two beating
tails), **Wilson** (an insect with three pairs of paddling legs), **Dawkins** (a tadpole) and **Dennett** (a jelly with a quick closing stroke).

Founders start with random ages (up to 30 % of the life span) so that they do not all die at once. The harsh
presets (food race, big bang) can die out; try another seed.

## The model

### Genome and development

A genome is 92 genes, each a byte $g \in \{0,\dots,255\}$; a gene maps linearly to a range,
$\mathrm{lerp}(a, b, g) = a + (b-a)\,g/255$. Twelve global genes are followed by ten blocks of eight genes,
one per segment:

| Global gene | Meaning |
| --- | --- |
| segments | number of segment blocks used, 2 to 10 |
| period | stroke period $T \in [16, 80]$ steps, $\omega = 2\pi/T$ |
| skew | waveform skew $a \in [-0.8, 0.8]$ |
| hue A, hue B, lightness, thickness | colours and the width factor |
| preference, choosiness, preferred hue | mate choice (below) |
| steer gain | homing gain $k_s \in [-2, 2]$ |
| libido | energy fraction $\in [0.3, 0.9]$ of "full" above which the creature looks for mates |

| Segment gene | Meaning |
| --- | --- |
| attach | below 128: continue the chain from the previous segment; otherwise branch from the root, the head or the end of an earlier segment. In block 0 (the head, which has no joint) this gene is the **diet** $d = g/255$ |
| length, width | $L \in [6, 28]$, width $\in [2, 7]$ times the thickness factor |
| rest, amplitude, phase | $\theta_0 \in [-\tfrac34\pi, \tfrac34\pi]$, $A \in [0, 1.1]$ rad, $\varphi \in [0, 2\pi)$ |
| turn | how much the joint bends when turning, $\tau \in [-0.6, 0.6]$ rad |
| flags | bit 0: which of the two hues; values from 192 up: add a mirror twin |

Segment 0 runs from the root to the head, where the mouth is, and fixes the body frame. Every other segment
hangs from a node; its joint angle, measured from the direction of the segment it hangs from (for segments
on the root: from straight behind the head), is

$$
\theta_i(t) = s_i\left(\theta_{0,i} + A_i\, w(\omega t + \varphi_i)\right) + \tau_i\, u,
\qquad w(\psi) = \sin(\psi + a\sin\psi),
$$

where $u \in [-1, 1]$ is the creature's turning command and $s_i = \pm 1$. For $|a| < 1$ the map
$\psi \mapsto \psi + a\sin\psi$ is monotonic, so $w$ is a smooth stroke whose rise and fall take different
times (for $a > 0$ a quick stroke and a slower recovery). A segment with the mirror flag gets a twin on the
mirror-image node with $s = -1$, so bodies can be bilaterally symmetric. With twins a body has at most 16
segments. A segment of length $L$ and width $W$ is a rod of mass $m = LW$ and moment of inertia
$J = mL^2/12$ about its middle.

### Swimming

The shape of a body is prescribed by its joint angles; the water decides where it goes. In the body frame,
centred on the centre of mass, the rod middles are at $\mathbf r_i(t)$ (with $\sum m_i \mathbf r_i = 0$) and
the rods at angles $\beta_i(t)$. The state is the centre of mass $\mathbf X$, the body angle $\phi$, the
linear momentum $\mathbf P$ and the angular momentum $S$ about the centre of mass. Because the muscles
exert no net force or torque, the body moves with

$$
\mathbf V = \frac{\mathbf P}{M}, \qquad
\Omega = \frac{S - S_\text{shape}}{I}, \qquad
S_\text{shape} = \sum_i m_i\, \mathbf r_i \times \dot{\mathbf r}_i + J_i \dot\beta_i, \qquad
I = \sum_i m_i |\mathbf r_i|^2 + J_i ,
$$

so that $\sum m_i \mathbf v_i = \mathbf P$ and the total angular momentum is $S$. Out of water a creature
cannot move its centre of mass at all, however it wriggles, though it can turn, like a falling cat.

The water acts on each rod with resistive-force (slender-body) drag: with unit tangent $\mathbf t$ and normal
$\mathbf n$, a rod moving with velocity $\mathbf v$ and spinning at $\dot\alpha$ feels

$$
\mathbf F = -L\left(k_t (\mathbf v\cdot\mathbf t)\,\mathbf t + k_n (\mathbf v\cdot\mathbf n)\,\mathbf n\right),
\qquad T = -\frac{k_n \dot\alpha L^3}{12},
$$

the force density $-(k_t v_t \mathbf t + k_n v_n \mathbf n)$ integrated along the rod, with $k_n = 0.25$
and $k_t = 0.025$: sideways motion meets ten times the resistance of lengthwise motion, which is what lets
an undulating or kicking body push itself along. The power taken by the water,

$$
D = -\sum_i \left(\mathbf F_i\cdot\mathbf v_i + T_i\dot\alpha_i\right)
  = \sum_i L_i\left(k_t v_{t,i}^2 + k_n v_{n,i}^2\right) + \frac{k_n L_i^3 \dot\alpha_i^2}{12} \;\ge\; 0,
$$

is never negative. Each step ($\Delta t = 1$) evaluates the shape at $t$ and $t + \Delta t$, takes the shape
velocities as finite differences, adds the total force and the torque about the centre of mass to
$\mathbf P$ and $S$ (semi-implicit Euler) and then moves $\mathbf X$ and $\phi$. A drag law that is linear in
the velocity sits between the viscous and the inertial regime here because the rods keep their mass: a body
coasts for some tens of steps after a stroke. A time-reversible back-and-forth (a single flapping hinge)
gets almost nowhere; travelling waves and strokes with a phase lag between joints do.

### Collisions

The pool is a 1600 x 1600 square. Bodies are solid: every rod is a **capsule**, its segment thickened by half its
width, and two capsules touch when the distance between their segments is smaller than the sum of their radii; the
same holds between a rod and the edge of the pool or a wall (radius 3). The whole body takes part, limbs included.

*Broad phase.* A uniform grid of 128-unit cells takes the bounding box of every body. Two bodies whose boxes overlap
are examined once, in the cell that holds the lower-left corner of the overlap, so there are no duplicate pairs and
no per-pair bookkeeping; the cost grows with the number of bodies and touching boxes, not with the square of the
number of bodies. The order of the pairs follows the order of the creatures, so a run is the same every time.
*Narrow phase.* Rods of the two bodies are compared by their boxes and then by the closest points of the two
segments; the three deepest contacts of a pair are kept. A limb can sweep several units in a step, more than a wall is
thick, so a rod end that crossed a wall since the last step is a contact too.

*Response.* A body whose shape is prescribed answers an impulse $\mathbf J$ at a point $\mathbf r$ from its centre of
mass only through its two momenta,

$$
\mathbf P \mathrel{+}= \mathbf J, \qquad S \mathrel{+}= \mathbf r \times \mathbf J,
$$

so along the contact normal $\mathbf n$ its effective inverse mass is $1/M + (\mathbf r \times \mathbf n)^2/I$. The contact
velocity is that of the body as one rigid piece, $\mathbf P/M + (S/I)\,\hat z \times \mathbf r$; the sweep of a limb, which
the muscles drive at several units per step, and the recoil of the body frame against it are not counted as an
approach speed. The solver applies sequential impulses with accumulated, clamped sums: an approach speed $v_n<0$ is turned
into $-e\,v_n$ (restitution $e = 0.4$, none below a small threshold), and the tangential slip is removed up to $\mu$ times the normal impulse
($\mu = 0.15$). The impulses on the two bodies are equal and opposite, so their total momentum and angular momentum are
conserved exactly (the tests check this to $10^{-9}$), and the mechanical energy that a collision takes out is
booked: for an impulse $j$ with relative speed $v_-$ before and $v_+$ after it is $-j\,(v_- + v_+)/2$, which is never
negative for $e \le 1$. Overlap (strokes, newborns, creatures dropped on each other) is removed by moving the bodies
apart, a third of the depth per step and at most 1.5 units, which leaves momentum untouched. Collisions can be switched off in the Tweak
tab; then only the centre of mass meets the walls (an elastic bounce).

### Behaviour

Every eight steps a creature decides what it wants:

1. a **mate**, when it is ready: mature (1000 steps), rested (1000 steps after mating) and with energy above
   both its libido threshold and half the birth energy plus 10. It picks, among ready creatures within sight
   (320 units) that it rates at least as high as its choosiness, the one with the best
   $\text{rating}/(1 + d/100)$; if that one is free and likes it too, it swims back;
2. otherwise **food**, the nearest bit within sight that it can digest, unless it is full (150);
3. otherwise it wanders.

Steering combines **run and tumble** with genetic homing. The creature keeps its turning bias $b$ while its
averaged velocity (an exponential average over about 150 steps) points towards its goal; when it does not,
it draws a new bias $b \sim U(-1, 1)$ with probability 0.05 per decision. This finds targets whatever the body
plan, even for creatures that swim tail first. On top, the steering gene adds $k_s$ times the angle between
the head direction and the goal: $u^\ast = \mathrm{clamp}(b + k_s\,\Delta, -1, 1)$, and the command follows
$u \leftarrow u + 0.08\,(u^\ast - u)$ each step.

Food is eaten when it is within 16 units of the mouth (the head node), which favours creatures that swim head
first. Mating happens when the courting creature touches its mate (the gap between their bodies is at most 12 units)
and the mate, also ready, rates it at least as high as its own choosiness; otherwise the suitor is refused and leaves
that mate alone for 600 steps. The child is born at the suitor's genital, the root of its body (the pink marker).

### Mate preference

The preference gene selects one of seven tastes; a rating lies in $[0, 1]$:

| Preference | Rating of a candidate |
| --- | --- |
| anyone | 1 |
| colour | $1 - \Delta h/180$, where $\Delta h$ is the circular distance (degrees) between the candidate's head hue and the preferred hue |
| long / short | total segment length $/200$, or one minus that (clamped) |
| lively | mean joint amplitude $\times\ \omega$, divided by 0.08 (clamped) |
| alike | $1 - d(g, g')/0.4$ (clamped), with the genome distance $d(g, g') = \frac{1}{255 \cdot 92}\sum_k \lvert g_k - g'_k\rvert$ (unrelated genomes are about 1/3 apart) |
| fast | averaged speed $/0.3$ (clamped) |

Choosiness lies in $[0, 0.7]$.

### Reproduction

The child's genome is a crossover of the parents' genomes: it starts reading from a random parent and
switches to the other with probability 1/12 before each gene, so it inherits runs of about 12 genes from each.
Then each gene mutates with the mutation rate (default 2 %): half the time a step of 1 to 16 up or down
(clamped to 0..255), half the time a fresh random byte. Each parent gives half of the birth energy (60); the
child is one generation deeper than the deeper parent. Births stop while the pool holds
the most creatures allowed (400).

### Energy and food

Each step a creature pays $c_b M/1000 + c_s D$ (basal cost $c_b = 0.01$ for its mass $M$, swimming cost
$c_s = 0.0002$ per unit of work done against the water); food bits hold 40. A creature dies when its energy
reaches zero or at the age of 24000 steps. Energy is booked, never created or lost unaccounted:

$$
\sum_\text{creatures} E + \sum_\text{food} E + \text{metabolised} + \text{lost at death} + \text{wasted}
= \text{injected} + \text{grown},
$$

where "injected" is the energy of creatures put into the pool by a preset or the user, "grown" that of all
food and "wasted" the part of a meal that the eater cannot digest (the tests check the balance to $10^{-9}$). Food grows at the food rate inside the preset's food regions;
each region holds at most its share (by weight) of the most food allowed.

With **food kinds** $K > 1$ (Tweak tab; the preset *Two menus*) each bit has a kind $k \in \{0,\dots,K-1\}$ at
position $k/(K-1)$, and a creature of diet $d$ digests it with efficiency $\max\bigl(0,\ 1 - (K-1)\,\lvert d - k/(K-1)\rvert\bigr)$.
Creatures ignore food they digest worse than 20 %; a region of the preset can fix the kind of its food.

## Files

**Pool** (`genepool-<preset>-<seed>-step<N>.json`): `{"format": "genepool-pool", "version": 2, ...}` with
the seed, the random generator's state, the time, all parameters, walls, food regions, the energy ledger,
counters, the statistics history, the food (`[id, x, y, energy, region, kind]`), every creature (genome as 184
hexadecimal digits, energy, family, goals, and its body: position, angle, momentum, angular momentum, clock
and turning command) and the family records of the living and their ancestors. Loading a pool restores the run exactly: it continues as if
it had never stopped. Version 1 files load too.

**Genome** (`genepool-creature-<id>.json`): `{"format": "genepool-genome", "version": 1, "genes": "<hex>",
"generation": n}`. *Load genome* adds such a creature in the middle of the view.

**Statistics** (`genepool-<preset>-<seed>-statistics.csv`): one row per sample, with every chart series.

Files are untrusted input. The page refuses files above 32 MB, parses them as JSON only, and `validate.js` checks every
field before anything uses it: format and version, types, finiteness, ranges (energies, momenta, coordinates, parameters
within the slider ranges, pool size 400 to 4000), list lengths (at most 5000 creatures, 50000 food bits, 500 walls),
unique ids, hexadecimal genomes of the right length and a non-zero generator state. The result is a freshly built object with
the known fields only, so unknown keys, including `__proto__`, never reach the simulation. Errors name the field and leave
the running pool untouched. Nothing from a file is evaluated or inserted as HTML.

## Scripting

The page exposes `window.genepool`: `world` (the pool: `creatures`, `food`, `walls`, `params`, `step()`,
`toJSON()`, `energyBalance()`, `lineage`, `collider`, ...), `camera`, `renderer`, `view`, `advance(n)` (run `n` steps now and
redraw), `newPool(preset, seed)` and `select(id)`. The simulation files in `GenePool/js/` (`random`, `genome`, `params`, `body`,
`grid`, `collision`, `validate`, `lineage`, `tracking`, `creature`, `world`, `swimbots`, `scenarios`, `genedoc`, `info`, `chart`,
`familytree`) also load in Node with `require()`:

```js
const { createWorld } = require('./GenePool/js/scenarios.js');
const w = createWorld('froggies', 'my seed');
for (let i = 0; i < 5000; i++) w.step();
console.log(w.creatures.length, w.counts, w.energyBalance().error);
```

## Tests

```bash
node --test
```

runs, from this directory:

- `test/genome.test.js`: random genomes, crossover (every gene from a parent, switch rate), mutation (rate,
  bytes stay bytes, step sizes), the genome metric, hex encoding, development (a valid tree for any genome,
  chains, mirror twins);
- `test/physics.test.js`: the waveform, rod lengths and the centre of mass, momentum conservation without
  water (centre of mass fixed, uniform motion, angular momentum to $O(\Delta t^2)$), the single-rod drag law,
  non-negative dissipation and decaying glides, rotation and mirror symmetry, a frog that swims head first,
  a symmetric body that swims straight, and an undulating chain that reverses with its wave;
- `test/collision.test.js`: closest points of segments, the broad phase against brute force, exact conservation of
  linear and angular momentum, the energy books (loss never negative, equal to the kinetic energy that disappears),
  restitution, glancing blows, the pool edge and drawn walls, no rod through a wall, whole bodies inside the pool,
  determinism, separation of overlapping newborns;
- `test/world.test.js`: the energy ledger, children's genes and energy, the conditions for mating, the
  population cap, food growth and region shares, walls as a barrier to gene flow, mate ratings, every preset;
- `test/features.test.js`: the named swimbots (each swims head first) and the genome builder, preset names and aliases,
  parameter ranges, diets and food kinds, user edits, birth at the genital, lineage and family-tree layout, tracking
  modes, validation of pool and genome files (damaged and hostile input), version 1 files, statistics and CSV, the gene
  table and the information pages;
- `test/determinism.test.js`: the seeded generator (repeatability, uniformity, saved state), identical runs
  from the same seed, and save/load continuing a run exactly;
- `test/browser.test.js`: headless Chromium runs 400 steps of the page without errors and checks that the
  creatures are drawn, that the page runs on its own, that `?seed=` repeats a run, that every button, tab, preset, chart and
  camera mode works, that pools and genomes survive *Save* and *Load* while damaged and hostile files are refused,
  the gene editor, named swimbots, mouse tools, keys, tabs and help dialog, all information pages, and the 375 px layout
  (no horizontal overflow, canvas at device pixel density). It needs the `playwright` package and its Chromium
  (`npm i -g playwright && npx playwright install chromium`) and is skipped without them.

## Performance

`ms per step` with about 360 creatures (the `random` preset with 110 more creatures added, mean of 1500 steps after warm-up,
CPU time of one Node.js process):

| | ms per step |
| --- | --- |
| collisions off (the rest of the step) | 1.2 |
| collisions of whole bodies on (about 570 candidate pairs and 36 touching pairs per step) | 1.5 |

Collision handling costs about 0.3 ms per step for 360 creatures (the neighbour search uses a grid, so it grows with the number of touching pairs, not with the square of the population). The page draws with the screen's pixel density
and reduces detail when creatures are tiny on the screen; with *Render off* the simulation runs at about 650 steps per second
at this population.

## Code layout

- `GenePool/index.html`, `GenePool/css/style.css`: the page.
- `GenePool/js/random.js`: seedable generator (xoshiro128\*\*, seeded through FNV-1a and splitmix32).
- `GenePool/js/genome.js`: gene layout, random genomes, crossover, mutation, distance, development.
- `GenePool/js/params.js`: default parameters, the ranges the Tweak panel and file validation share.
- `GenePool/js/body.js`: body shapes and the swimming physics.
- `GenePool/js/grid.js`, `GenePool/js/collision.js`: neighbour grid; broad phase, narrow phase and impulse solver.
- `GenePool/js/creature.js`: one creature and its mate ratings.
- `GenePool/js/world.js`: the pool: food, behaviour, mating, energy ledger, statistics, saving and loading.
- `GenePool/js/validate.js`: validation of pool and genome files.
- `GenePool/js/lineage.js`, `GenePool/js/tracking.js`: family records; which creature the camera follows.
- `GenePool/js/swimbots.js`, `GenePool/js/scenarios.js`: the genome builder and the named swimbots; the presets.
- `GenePool/js/genedoc.js`, `GenePool/js/info.js`: gene names and decoded values; the information pages.
- `GenePool/js/render.js`, `GenePool/js/chart.js`, `GenePool/js/familytree.js`: drawing.
- `GenePool/js/files.js`, `GenePool/js/inspector.js`, `GenePool/js/app.js`: file actions, the Swimbot panel and gene editor, the page logic.
