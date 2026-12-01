# Physarum Transport Networks

![Three species of agents weaving their trails](images/header.jpg)

*`go run ./cmd/physarum -preset weave -seed 3`, scaled down.*

An agent-based model of the slime mould *Physarum polycephalum*: millions of simple agents
follow, reinforce and abandon chemical trails, and branching transport networks emerge without
any agent knowing about them. This Go implementation lets several species share the world, each
attracted to its own trail and attracted to or repelled by the others, which produces interleaved
networks, labyrinths, rings and swirls.

* `cmd/physarum` renders models to PNG images (headless; no cgo needed).
* `cmd/viewer` shows a model live in an OpenGL window.
* `sim` is the simulation package used by both.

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
most pairs of species repel each other and a few attract weakly. Agents are shared evenly
between species and start at uniformly random positions and headings.

### Rendering

Each species gets a colour from a random palette (hues spread around the colour wheel, bright
on a dark background or, one time in five, dark on a light background). A cell's colour is
$\text{background} + \sum_s w_s(\text{colour}_s - \text{background})$ with
$w_s = t_s^{0.7}$, where $t_s$ is the species' trail rescaled to $[0, 1]$: by default between the
0.5th and 99.5th percentiles of its map (auto-level), otherwise between 0 and four times its
steady-state mean.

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
    go run ./cmd/physarum -preset weave -seed 3        # a preset
    go run ./cmd/physarum -count 0                     # random models one after another until Ctrl-C
    go run ./cmd/physarum -config physarum-3.json      # render a saved configuration again

Each image `physarum-SEED.png` (`physarum-PRESET-SEED.png` for a preset) is written together with
`physarum-SEED.json`, the complete configuration, which `-config` reads back to reproduce the
image exactly. The configuration is also printed when a model starts. A default image takes about
30 seconds on four cores. The output directory is checked for write access before the simulation
starts; any error is printed and the program exits with status 1.

| Flag | Default | Meaning |
|---|---|---|
| `-width`, `-height` | 1024 | grid and image size in cells |
| `-agents` | 4194304 | number of agents |
| `-iters` | 400 | simulation steps per image |
| `-species` | 0 | number of random species, 1 to 8 (0: random 2 to 5) |
| `-preset NAME` | | a named preset (below) instead of random species |
| `-config FILE` | | render a JSON configuration; `-width`, `-height`, `-agents` and `-seed` override it when given |
| `-seed` | clock | random seed; image $n$ of a run uses seed $+\,n$ |
| `-count` | 1 | number of images (0: until interrupted) |
| `-out` | `.` | output directory |
| `-frames N` | 0 | also save every $N$-th step as `...-frameNNNNN.png` (for animations) |
| `-autolevel` | true | per-species percentile levels (false: fixed levels) |
| `-q` | false | print only the names of the written images |

## Interactive viewer

    go run ./cmd/viewer                       # random species
    go run ./cmd/viewer -preset whirlpools    # a preset
    go run ./cmd/viewer -h                    # flags, presets and keys

The viewer opens a 512x512 window on a 512x512 grid with 1 048 576 agents and draws every step.
It prints each model's configuration in the terminal.

| Flag | Default | Meaning |
|---|---|---|
| `-size` | 512 | grid size (the window starts at this size and can be resized) |
| `-agents` | 1048576 | number of agents |
| `-preset NAME` | | a named preset instead of random species |
| `-species` | 0 | number of random species (0: random 2 to 5) |
| `-seed` | clock | seed of the first model |
| `-steps` | 1 | simulation steps per frame |
| `-frames` | 0 | quit after this many frames (0: run until the window is closed) |

| Key | Action |
|---|---|
| Space | new model: new random species (or the same preset with a new seed) and a new palette |
| R | restart the current model from new random positions |
| P | new random palette |
| O | shuffle the palette colours between the species |
| A | auto-level on/off (percentile levels or fixed levels) |
| S | save the current frame as `viewer-SEED-NNN.png` |
| Esc, Q | quit (closing the window also quits) |

## Presets

Distances are given for a 1024-cell grid and scaled to the actual grid.

| Name | Species | Description |
|---|---|---|
| `network` | 1 | a fine polygonal transport network (sensor 22.5°, turn 45°, distance 18, decay 0.5) |
| `veins` | 1 | long, narrow sensors: large smooth cells |
| `maze` | 1 | wide sensors and gentle turns: a labyrinth |
| `spots` | 1 | very wide sensors and sharp turns: the network breaks into dots |
| `whirlpools` | 2 | two species that repel each other: concentric rings and swirls |
| `weave` | 3 | three species in a cycle, each repelled by the next and drawn to the previous one |
| `tangle` | 4 | four mutually repelling species with short sensors |
| `bloom` | 2 | a disc of two species, one chasing the other, opening outwards |

![The eight presets after 400 steps on a 512x512 grid](images/gallery.jpg)

*From left to right and top to bottom: network, veins, maze, spots, whirlpools, weave, tangle,
bloom (512x512 grid, 1 048 576 agents, 400 steps, seeds 1 to 8).*

## Tests

    go vet ./... && go test -race ./...    # everything (needs the cgo prerequisites above)
    go test ./sim ./cmd/physarum           # without cgo

The tests check the steering rule case by case (and that the random turn takes both directions),
wrap-around at the torus edges including the float32 rounding corner case, the box filters
against a naive implementation (also split into bands), conservation of the trail total
($\Sigma' = \lambda(\Sigma + n)$ every step), that agents stay on the torus with unit headings,
straight-line motion when turning is impossible, that self-attraction concentrates the trail far
more than self-repulsion, identical results for 1 and 7 worker goroutines, the start layouts,
configuration validation and the ranges of random models, that every preset runs, the JSON
round trip, rendering, auto-levels and palettes; and for the commands: flag parsing, the write
check, PNG and JSON output, byte-identical re-rendering from a saved JSON file, `-count` and
`-frames`, and error reporting.
