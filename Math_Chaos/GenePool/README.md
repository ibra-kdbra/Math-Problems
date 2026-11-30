# GenePool Swimbots

> **Origin and licence.** This folder holds Jeffrey Ventrella's web version of GenePool, copied from the
> [mbrotz/GenePool](https://github.com/mbrotz/GenePool) repository at commit `f879a07`. It is licensed
> under the MIT licence with the Commons Clause ([LICENSE.md](LICENSE.md)): you may use, modify and share it,
> but not sell it. This condition overrides the repository's root MIT licence for this folder; see
> [THIRD_PARTY.md](../../THIRD_PARTY.md).

Copyright (c) 2022 by Jeffrey Ventrella · [swimbots.com](https://swimbots.com) · [ventrella.com](https://ventrella.com)

![A pool of swimbots](screenshot.png)

## What it is

In the author's words (from the in-app info page):

> Witness the effects of Darwinian evolution as hundreds of simulated organisms compete for mates and
> food. Explore this virtual aquarium of proto-swimming robots ('swimbots'), and see how mate preference
> can affect the course of evolution.
>
> Watch the emergence of a dominant race of swimmers in about 30 minutes. Keep it running for longer and
> swimming skills will improve, where swimming 'skill' is determined entirely by natural selection. Every
> time you start a new pool, the outcome will be different.

Learn more: the paper [GenePool.pdf](https://www.ventrella.com/Alife/GenePool.pdf), a
[video](https://vimeo.com/562230608), and
[an introduction to evolutionary algorithms that uses GenePool](https://www.r-bloggers.com/2021/08/intro-to-evolutionary-algorithms-with-r-for-beginners-from-scratch-part-1/).

## The model in brief

- **Genotype**: each swimbot carries 256 genes, each a byte (0-255); 112 of them are used, the rest are
  junk DNA (`simulation/Genotype.js`).
- **Embryology**: the genes are decoded into a body of jointed, coloured parts and into the timing and
  amplitude of their rhythmic motion (`simulation/Embryology.js`). Swimming emerges from how these
  motions push against the water; nothing tells a swimbot how to swim.
- **Brain and behaviour**: a swimbot that is hungry steers towards food it can digest, otherwise towards a
  mate it finds attractive. Mate preference is itself genetic: swimbots prefer partners by colour, length,
  hyperactivity or other traits (`simulation/Brain.js`, `simulation/Swimbot.js`).
- **Energy**: swimming costs energy, eating food bits restores it, and a swimbot dies when it runs out of
  energy or gets too old.
- **Reproduction**: when two swimbots mate, the child's genes are copied from the parents with crossover
  (runs of genes from one parent, then the other) and occasional mutation (`Genotype.setAsOffspring`).
  The child gets part of the parents' energy.

Natural selection (finding food) and sexual selection (being chosen) together make the population better
swimmers over time.

## Run

It is a static web page with no dependencies and no build step:

- open `GenePool/index.html` in a browser (it works from `file://`), or
- serve the folder and open <http://localhost:8000/>:

  ```bash
  python3 -m http.server -d GenePool 8000
  ```

A pool starts at once. Add `?seed=TEXT` to the address (for example `index.html?seed=42`) to seed the
random numbers: the same seed reproduces the same run (the camera, which follows the wall clock, aside).

## Controls

**View** (top right panel):

| Control | Action |
| --- | --- |
| arrow buttons or arrow keys | pan the camera |
| `+` / `-` buttons or keys | zoom in / out |
| whole pool | show the whole pool |
| autotracking | follow the busiest group automatically |
| selected, mutual love, most prolific, most efficient, oldest virgin, glutton | follow the selected swimbot, a mating pair, or the swimbot that best fits the label |
| mouth/genital | show where each swimbot's mouth and genital are |
| rendering OFF, fastest, freeze | stop drawing, run as fast as possible, pause the simulation |

Click a swimbot in the pool to select it. The frame rate (updates per second) is shown in the top right
corner of the pool.

**Tabs**:

| Tab | What it holds |
| --- | --- |
| pool | start a new pool from a preset: random, neighborhoods, froggies, Speciation, food race, big bang, genetic barrier, empty; the family tree |
| swimbot | create a random swimbot or a preset one (Darwin, Wallace, Mendel, Turing, Margulis, Wilson, Dawkins, Dennett); mutate, randomize, clone or kill the selected swimbot; show and save its genes |
| tweak | change the ecosystem parameters (food, energy, life span and more); reset to defaults |
| graph | population of swimbots and food bits over time |
| info | 28 pages of explanation by the author |

Saving and loading pools is not available in this version (the app says so in the pool tab).

## Code layout

- `GenePool/index.html`, `GenePool/css/`, `GenePool/images/` (the navigation buttons): the page.
- `GenePool/simulation/`: the simulation in plain JavaScript, independent of the browser; `GenePool.js`
  holds the main loop and `gpRandom()`, through which all randomness goes.
- `GenePool/renderCanvas/`: the 2D canvas renderer.
- `GenePool/js/`: the user interface, the graph, the info pages and the (unfinished) save/load code.
- `research-notes.txt`: notes from a user's long runs of the Speciation preset (speciation needs a
  gene-flow barrier; ideas for making food types demand different bodies).

The author on the architecture: "When I ported GenePool to the web, I made a point to separate the
browser-specific aspects from the core functionality. The simulation code is pure bare-bones Javascript
[...] A basic API to the simulation allows developers to construct educational scenarios, game levels,
and much more."

## Tests

```bash
node --test
```

runs, from this directory:

- `test/simulation.test.js`: loads `GenePool/simulation/*.js` into a Node `vm` context and checks
  `Vector2D.normalize`, that `setToRandomLocationInDisk` is uniform in the disk, that every child gene
  in `Genotype.setAsOffspring` comes from a parent before mutation, that mutation keeps genes in 0-255,
  and that seeding `gpRandom` reproduces numbers and genotypes;
- `test/browser.test.js`: opens the page in headless Chromium, runs it for 10 s, checks there are no page
  errors and that the frame rate is real, clicks every button, and checks that `?seed=42` reproduces a
  300-step run. It needs the `playwright` package and its Chromium
  (`npm i -g playwright && npx playwright install chromium`) and is skipped without them.

## Changes in this copy

Compared with upstream commit `f879a07`: this README; a seedable `gpRandom()` (`?seed=`); the frame-rate
overlay computes updates per second (it always showed 0); the unused 3D renderer (`render3d/`: compiled
WebAssembly without its source, and jQuery 3.4.1) and unreferenced images (including the author's donation
QR codes) were removed; tests were added.

-Jeffrey Ventrella (original text and code) · <jeffrey@ventrella.com> · ventrella.com
