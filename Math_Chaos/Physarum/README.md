# Physarum Transport Networks

![Three species of agents weaving their trails](images/header.jpg)

*`go run ./cmd/physarum -preset weave -seed 3`, scaled down.*

An agent-based model of the slime mould *Physarum polycephalum*: millions of simple agents
follow, reinforce and abandon chemical trails, and branching transport networks emerge without
any agent knowing about them. This Go implementation lets several species share the world, each
attracted to its own trail and attracted to or repelled by the others, which produces interleaved
networks, labyrinths, rings and swirls.

* `cmd/physarum` renders models to PNG images (headless; no cgo needed).
* `cmd/viewer` shows a model live in an OpenGL window, with a help overlay, preset switching,
  palettes, tone curves, glow and a mouse brush that draws and erases trail.
* `sim` is the simulation package used by both: thirteen presets, nine named palettes, five tone
  curves, a glow filter and the multi-core step.

## The model

The world is a $W \times H$ grid with wrap-around edges (a torus). Every species $s$ has its own
**trail map** $T_s$, and every agent has a position $\mathbf p$, a unit heading vector $\mathbf d$
and a species. Species $s$ has a sensor angle $\alpha$, a sensor distance $\delta$, a turn angle
$\theta$, a step length $v$ and a decay factor $\lambda \in (0, 1)$. One time step is:

1. **Sense.** Species $i$ does not read its own trail alone but a weighted sum of all of them,
   $$S_i = \sum_j A_{ij}\, \frac{T_j}{m_j}, \qquad m_j = \frac{\lambda_j\, n_j}{(1 - \lambda_j)\, W H},$$
   where $A$ is the **attraction table** ($A_{ii} = 1$; $A_{ij} < 0$ repels species $i$ from the
   trail of species $j$) and $m_j$ is the mean of $T_j$ in the steady state reached by $n_j$ agents
   (derived below), so that the weights do not depend on agent numbers or decay rates. An agent
   samples $S_i$ at three points: $F$ at $\mathbf p + \delta\mathbf d$ and $L$, $R$ at
   $\mathbf p + \delta R(\pm\alpha)\mathbf d$, with $R(\phi)$ the rotation by $\phi$.
2. **Steer.** If $F > L$ and $F > R$ it keeps its heading; if $F < L$ and $F < R$ it turns by
   $\pm\theta$ at random; otherwise it turns by $\theta$ towards the larger of $L$ and $R$ (and
   keeps its heading if they are equal).
3. **Move.** $\mathbf p \leftarrow \mathbf p + v\,\mathbf d$, modulo $W$ and $H$.
4. **Deposit.** Each agent adds 1 to its species' trail at the cell containing $\mathbf p$.
5. **Diffuse and decay.** $T_s \leftarrow \lambda_s\, B^k(T_s)$, where $B$ is a separable box
   filter of radius $r$ with wrap-around (each cell becomes the mean of a $(2r+1)^2$ square) and
   $k$ the number of passes.

The box filter preserves the total of a map, so the total trail $\Sigma$ of a species with $n$
agents obeys $\Sigma' = \lambda(\Sigma + n)$ and tends to $\lambda n / (1 - \lambda)$, which gives
$m_j$ above. The feedback loop is the whole mechanism: agents turn towards trail, so trail
attracts more agents, which deposit more trail, while decay erases paths that are no longer
used. Self-attraction concentrates agents into strands; mutual repulsion makes the strands of
different species avoid each other.

The model follows Jeff Jones, *Characteristics of pattern formation and evolution in
approximations of Physarum transport networks*, Artificial Life 16(2), 2010; the multi-species
coupling through a normalised attraction table is this program's own.

### Random models

Without `-preset` or `-config`, a model has 2 to 5 species. For a 1024-cell grid each species
draws, uniformly: sensor angle 10° to 80°, turn angle 10° to 80°, sensor distance 4 to 32 cells,
step 0.5 to 2.5 cells and decay 0.80 to 0.97; distances and steps are scaled with the grid size.
The attraction table has 1 on the diagonal and entries uniform in $[-1, 0.25]$ elsewhere, so
most pairs of species repel each other and a few attract weakly. With `-table gaussian` the
table is drawn from normal distributions instead: $\mathcal N(1, 0.25^2)$ on the diagonal and
$\mathcal N(-1, 0.25^2)$ elsewhere, so every species follows its own trail with a slightly
different weight and avoids the others with about the same strength. Agents are shared evenly
between species and start at uniformly random positions and headings.

### Rendering

Each species gets a colour. By default the palette is random (hues spread around the colour
wheel, bright on a dark background or, one time in five, dark on a light background); a preset
brings its own, and `-palette` / the key `C` choose one of nine named palettes: `aurora`,
`black-gold`, `cool`, `ember`, `mono`, `neon`, `ocean`, `paper` and `sunset`. A named palette is a
background and a ramp of anchor colours; species $s$ of $k$ takes the colour at position
$s/(k-1)$ along the ramp, so neighbouring species get neighbouring colours.

A cell's colour is
$\text{background} + \sum_s f(t_s)\,(\text{colour}_s - \text{background})$,
where $t_s$ is the species' trail rescaled to $[0, 1]$ (by default between the 0.5th and 99.5th
percentiles of its map, called auto-level; otherwise between 0 and four times its steady-state
mean) and $f$ is the **tone curve**:

| Tone | $f(t)$ | Effect |
|---|---|---|
| `gamma` (default) | $t^{0.7}$ | lifts dim trails |
| `linear` | $t$ | faithful densities |
| `soft` | $3t^2 - 2t^3$ | deeper blacks, gentle highlights |
| `log` | $\ln(1 + 8t)/\ln 9$ | shows even the faintest trails |
| `filmic` | identity per species, then $\dfrac{x(2.51x + 0.03)}{x(2.43x + 0.59) + 0.14}$ on each colour channel of the sum $x$ | overlapping species roll off to white instead of clipping |

An optional **glow** adds $g \cdot \operatorname{blur}(\text{image})$ to the picture (a box
filter run twice, radius $\max(2, \text{side}/64)$ pixels, saturating at white), a soft halo
around the brightest strands: `-glow 1`, or the key `G` in the viewer.

### Implementation notes

* Headings are stored as unit vectors, and the rotations by $\pm\alpha$ and $\pm\theta$ are
  precomputed $2 \times 2$ matrices per species, so a step needs no trigonometric functions. One
  Newton step, $\mathbf d \leftarrow \mathbf d\,(3 - |\mathbf d|^2)/2$, keeps $|\mathbf d| = 1$
  against rounding.
* Agents are updated in parallel in fixed chunks of 16 384, each with its own random number
  generator; agents of one species are contiguous, so deposits run one goroutine per species
  without locks. A run is therefore a function of its configuration and seed only, whatever the
  number of CPU cores.
* The maps are processed in parallel bands of 16 rows. The vertical box filter keeps a running
  sum per column and walks down the rows of its band, so memory is always read row by row; the
  band height is fixed, so results do not depend on the number of goroutines either.

## Requirements

* Go 1.22 or newer.
* For the viewer (and for `go build ./...`, `go vet ./...` and `go test ./...`, which compile it):
  cgo with a C compiler and the OpenGL and X11 headers. On Debian or Ubuntu:

      sudo apt-get install gcc libgl1-mesa-dev xorg-dev

  The `sim` package and `cmd/physarum` need neither (`go test ./sim ./cmd/physarum`).

The viewer uses [go-gl/glfw](https://github.com/go-gl/glfw) and [go-gl/gl](https://github.com/go-gl/gl),
fetched by the Go toolchain at the versions pinned in `go.mod`.

## Headless renderer

Run the commands from this directory.

    go run ./cmd/physarum                              # one random model, 1024x1024, 4 194 304 agents, 400 steps
    go run ./cmd/physarum -preset dunes -seed 3        # a preset (names below)
    go run ./cmd/physarum -count 0                     # random models one after another until Ctrl-C
    go run ./cmd/physarum -preset cool -palette ember -tone filmic -glow 1
    go run ./cmd/physarum -config out1767225600.json   # render a saved configuration again

Each image `out<unix time>.png` is written together with `out<unix time>.json`, the complete
configuration, which `-config` reads back to reproduce the image exactly (images that start in
the same second get `-2`, `-3`, ... after the time instead of overwriting each other).
`-names seed` chooses `physarum-SEED.png` (`physarum-PRESET-SEED.png` for a preset) instead. The
species, the attraction table and the configuration are printed when a model starts. A default
image takes about 30 seconds on four cores. The output directory is checked for write access
before the simulation starts; any error is printed and the program exits with status 1.

| Flag | Default | Meaning |
|---|---|---|
| `-width`, `-height` | 1024 | grid and image size in cells |
| `-agents` | 4194304 | number of agents |
| `-iters` | 400 | simulation steps per image |
| `-species` | 0 | number of random species, 1 to 8 (0: random 2 to 5) |
| `-preset NAME` | | a named preset (below) instead of random species |
| `-table` | `uniform` | attraction table of random models: `uniform` or `gaussian` (see Random models) |
| `-config FILE` | | render a JSON configuration; `-width`, `-height`, `-agents` and `-seed` override it when given |
| `-seed` | clock | random seed; image $n$ of a run uses seed $+\,n$ |
| `-count` | 1 | number of images (0: until interrupted) |
| `-out` | `.` | output directory |
| `-names` | `timestamp` | `timestamp`: `out<unix time>`; `seed`: `physarum[-preset]-<seed>` |
| `-frames N` | 0 | also save every $N$-th step as `...-frameNNNNN.png` (for animations) |
| `-palette` | preset's, else random | `random` or a named palette |
| `-tone` | preset's, else `gamma` | `gamma`, `linear`, `soft`, `log` or `filmic` |
| `-glow` | 0 | glow strength 0 (off) to 4 |
| `-autolevel` | true | per-species percentile levels (false: fixed levels) |
| `-q` | false | print only the names of the written images |

## Interactive viewer

    go run ./cmd/viewer                       # random species
    go run ./cmd/viewer -preset whirlpools    # a preset
    go run ./cmd/viewer -h                    # flags, presets and keys

![The viewer showing the cyclones preset, with the status line and the help overlay](images/viewer.jpg)

The viewer opens a 512x512 window on a 512x512 grid with 1 048 576 agents and draws every step.
It prints each model's configuration in the terminal. Press **H** (or F1, or ?) for the key list
over the picture; a status line (preset, seed, step, frames per second, palette, tone) is shown at
the top and a hint at the bottom for the first few seconds. The picture is drawn on the largest
centred square of the framebuffer, so resized and high-DPI windows keep every pixel.

| Flag | Default | Meaning |
|---|---|---|
| `-size` | 512 | grid size (the window starts at this size and can be resized) |
| `-agents` | 1048576 | number of agents |
| `-preset NAME` | | start with a named preset instead of random species |
| `-species` | 0 | number of random species (0: random 2 to 5) |
| `-table` | `uniform` | attraction table of random models (as for the renderer) |
| `-seed` | clock | seed of the first model |
| `-steps` | 1 | simulation steps per frame |
| `-frames` | 0 | quit after this many frames (0: run until the window is closed) |
| `-palette`, `-tone` | preset's | start palette and tone curve (as for the renderer) |
| `-glow` | false | start with the glow on |
| `-hud` | true | show the status line |

| Key | Action |
|---|---|
| Space | new model: new random species (or the same preset with a new seed) and a new palette |
| R | restart the current model from new random positions |
| N, Right / B, Left | next / previous preset (random species, then the presets in alphabetical order) |
| 0 to 9 | random species / the preset with that number in the list |
| Enter, `.` | pause or resume; `.` advances one step while paused |
| P | new random palette |
| C | next named palette (random, then each named palette) |
| O | shuffle the palette colours between the species |
| T | next tone curve |
| G | glow on/off |
| A | auto-level on/off (percentile levels or fixed levels) |
| I | status line on/off |
| H, F1, ? | help overlay |
| S | save the current frame (without overlays) as `viewer-SEED-NNN.png` |
| Esc, Q | quit (closing the window also quits) |

| Mouse | Action |
|---|---|
| left button | draw trail of the brush species: its agents are drawn to it |
| right button | erase the trail of all species: acts as a repeller |
| wheel | brush size (2 cells to an eighth of the grid); the outline follows the pointer |
| Tab | choose the brush species (the outline has its colour) |

## Presets

Distances are given for a 1024-cell grid and scaled to the actual grid. A preset also names the
palette and tone it looks best in; `-palette` and `-tone` override them.

| Name | Species | Palette | Description |
|---|---|---|---|
| `bloom` | 2 | random | a disc of two species, one chasing the other, opening outwards |
| `cool` | 2 | `cool` | two mildly repelling species with medium sensors (22.5°, 18 cells, turn 45°): fine, curling filaments in cool blues |
| `cyclones` | 3 | `aurora` | three mutually repelling species with long sensors (44 cells) and tiny turns (4°): huge interlocking swirls |
| `dot-grid` | 2 | `neon`, soft | two repelling species with very wide sensors (80°) and sharp turns: a nearly regular lattice of dots in two colours |
| `dunes` | 2 | `sunset`, log | two repelling species with long, narrow sensors (60 cells, 22°) and slow turns (3°): broad streams that flow around each other |
| `maze` | 1 | random | wide sensors and gentle turns: a labyrinth |
| `network` | 1 | random | a fine polygonal transport network (sensor 22.5°, turn 45°, distance 18, decay 0.5) |
| `spots` | 1 | random | very wide sensors and sharp turns: the network breaks into dots |
| `tangle` | 4 | random | four mutually repelling species with short sensors |
| `untitled` | 2 | `black-gold` | a blue species chasing a gold one that flees: smooth gold loops over blue haze |
| `veins` | 1 | random | long, narrow sensors: large smooth cells |
| `weave` | 3 | random | three species in a cycle, each repelled by the next and drawn to the previous one |
| `whirlpools` | 2 | random | two species that repel each other: concentric rings and swirls |

![The thirteen presets with their default palettes](images/gallery.jpg)

*From left to right and top to bottom: bloom, cool, cyclones, dot-grid, dunes, maze, network,
spots, tangle, untitled, veins, weave, whirlpools (320x320 grid, 409 600 agents, 700 steps, seed 3).*

How the parameters shape the pattern: a large sensor angle with a large turn angle breaks
strands into dots (`spots`, `dot-grid`); long sensors with small turns give long, smooth curves
(`veins`, `dunes`, `cyclones`); short sensors with strong turns give fine filaments (`network`,
`cool`); negative off-diagonal attraction makes species avoid each other's strands, so
different species flow side by side instead of merging; an asymmetric table (`untitled`,
`bloom`) lets one species chase another. The dot lattice and the dunes need several hundred
steps to settle, so the 400-step default of the renderer shows them still forming; the viewer
shows the whole development.

## Performance

`go test ./sim -run xxx -bench Step -benchtime 20x` times one step with 1 048 576 agents on a
512x512 grid (the viewer's size). Agents are updated in parallel chunks, the trail maps in row
bands, and a step is a function of the configuration and seed only, whatever the number of
cores. The numbers are CPU milliseconds per step summed over all threads (the machine was shared
with other jobs, so wall-clock times were not comparable; CPU time is steadier), best of two
runs, one core:

| Model | before the optimisation pass | now |
|---|---|---|
| `network` (1 species) | 49 | 43 |
| `weave` (3 species) | 61 | 49 |
| 4 random species | 66 | 48 |

The gain comes from the agent loop (about two thirds of a step): the sensor positions are brought
onto the torus with one conditional shift instead of an integer conversion and a loop, the three
samples index the slice directly, the random turn is only drawn when needed, and the horizontal
box filter no longer divides per cell. A sensor reads the exact floor of its coordinate, so a
sample never lands in the neighbouring cell through float32 rounding.

## Tests

    go vet ./... && go test -race ./...    # everything (needs the cgo prerequisites above)
    go test ./sim ./cmd/physarum           # without cgo

The tests check the steering rule case by case (and that the random turn takes both directions),
that the optimised agent loop gives exactly the same result as a plain reference implementation
built on the steering rule (non-square grid, sensors crossing every edge, tied readings),
wrap-around at the torus edges including the float32 rounding corner case, the box filters
against a naive implementation (also split into bands), conservation of the trail total
($\Sigma' = \lambda(\Sigma + n)$ every step), that agents stay on the torus with unit headings,
straight-line motion when turning is impossible, that self-attraction concentrates the trail far
more than self-repulsion, identical results for 1 and 7 worker goroutines, the start layouts,
configuration validation and the ranges of random models, that every preset runs and that the
five preset names `cool`, `cyclones`, `dot-grid`, `dunes` and `untitled` exist with their own
palettes, the JSON round trip, rendering, auto-levels and palettes; the named palettes (every
size from 1 to 8 species, case-insensitive names, error messages), the tone curves (endpoints,
monotonicity, names), the filmic curve, the glow (only brightens, no tint on white, no-ops), the
brush (`Paint` and `Erase`: falloff, wrap-around, invalid arguments); for the viewer: the preset
cycle and digit selection, the help text against the bitmap font (every character has a glyph),
text drawing and clipping, the mapping of the pointer to grid cells in a letterboxed window, the
status line and flag parsing; and for the renderer: flag parsing, the write check, PNG and JSON
output, the `out<unix time>` names (unique within a second) and the seed names, byte-identical
re-rendering from a saved JSON file, `-count` and `-frames`, the style flags and error reporting.
