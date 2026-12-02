# Primordial Particle System

A browser (HTML canvas and plain JavaScript) implementation of the Primordial Particle System
(PPS) by ibra-kdbra. Thousands of particles follow one simple motion law, yet cell-like
structures appear that grow, move, divide and die.

![Snapshot of an earlier version](examples.png)

## The model

The PPS was introduced by Thomas Schmickl, Martin Stefanec and Karl Crailsheim at the
University of Graz:

> T. Schmickl, M. Stefanec, K. Crailsheim, "How a life-like system emerges from a simplistic
> particle motion law", *Scientific Reports* 6, 37969 (2016).
> [doi:10.1038/srep37969](https://doi.org/10.1038/srep37969)

Every particle has a position and a heading `phi`. At each time step every particle:

1. counts the other particles within the neighbourhood radius `r`: `L` of them on its left,
   `R` on its right, `N = L + R` in total;
2. turns by

   ```
   delta_phi = alpha + beta * N * sign(R - L)
   ```

   (positive angles turn right, i.e. clockwise on screen);
3. moves forward by the constant step `v` along its **new** heading. The world wraps round at
   the edges (a torus).

| Parameter | Meaning |
| --- | --- |
| alpha | intrinsic turning angle: how much a particle turns on its own each step |
| beta | reactive turning angle: the extra turn per neighbour, towards the side with more neighbours (or away from it when negative) |
| gamma = v / r | step size relative to the neighbourhood radius |
| density | average number of particles inside one neighbourhood disc, which sets `r` from the canvas area and the particle count |

Because only the ratios matter, a combination of alpha, beta and gamma is called a *species*;
its behaviour does not depend on the screen size. The paper's best-known species, alpha = 180°,
beta = 17° (with `r = 5`, `v = 0.67`, so gamma = 0.134), is the "Cell-like behaviour" preset.
`analysis.pdf` is the author's write-up of the parameter space explored here (gamma, density,
the presets). The PDF links to an external copy of "the latest version"; the code in this folder
is the maintained one.

Neighbours are found with a uniform grid whose cells are at least `r` wide, so only the 3 x 3
block of cells around a particle is searched; when the grid has fewer than 3 cells on an axis
each cell is still searched once.

## Run

Both versions are static pages with no build step:

- open `PPSv1.0.html` or `PPSv5.2.html` in a browser, or
- serve the folder and open <http://localhost:8000/PPSv5.2.html>:

  ```bash
  python3 -m http.server 8000
  ```

The pages load the Roboto (and, for v5.2, Material Icons) fonts from Google Fonts; without a
network connection they fall back to the browser's default fonts.

## Versions

| | v1.0 (`PPSv1.0.html` + `PPS.js`) | v5.2 (`PPSv5.2.html` + `PPSv5.js` + `style.css`) |
| --- | --- | --- |
| Layout | full-window canvas, settings panel slides in from the right edge | page with canvas, preset gallery and collapsible settings |
| Species | one | one or more; particle `i` belongs to species `i mod k`, each with its own radius |
| Presets | 18, cycled by clicking the caption or with `D` | 18 with thumbnails (`thumbnails/`), media buttons |
| Extras | keyboard shortcuts, histograms of N, L and R (`A`), arrow display (`P`) | striped start, strobe, tint, colour by species, full screen |

Both versions use the same motion law and neighbour search from `pps-core.js`.

### v1.0 controls

Mouse: click the canvas to pause or play, click the caption (top left) for the next preset,
click the alpha/beta/gamma line (bottom left) for a random species. Move the mouse to the right
edge to open the settings panel (alpha -180..180°, beta -90..90°, gamma 0.001..0.5, number of
particles 100..10,000, density 1..100, particle size, trails, frame rate 5..100 fps, redistribute
at random or in the centre). Clicking the "Species parameters" or "Environmental controls"
heading reloads the page with a share link holding the current settings.

| Key | Action |
| --- | --- |
| Space | pause / play |
| Enter | random species |
| `[` `]` | decrease / increase alpha (0.1° steps) |
| `;` `'` | decrease / increase beta (0.1° steps) |
| `,` `.` | decrease / increase gamma (0.001 steps) |
| `-` `+` | 100 fewer / more particles |
| `/` `*` | decrease / increase density |
| `R` / `C` | redistribute at random / in the centre |
| `D` | next preset |
| `A` | analysis (histograms) on / off |
| `P` | particle style: spots or arrows |
| `0`-`6` | colour scheme |

Any other key shows or hides this list on the page.

### v5.2 controls

Click the canvas to pause or play. The buttons under it restart the simulation (or go to the
previous preset), go to the next preset and toggle full screen. Click a thumbnail to load a
preset. The settings sections hold sliders (with step buttons) for each species (alpha, beta,
gamma in percent of the radius, and the radius when there are several species), the
experimental setup (number of particles 100..10,000, average density 1..100, redistribute
random / centre / striped) and the graphics (particle size, trails, frame rate 5..250 fps,
strobe, tint, colour scheme). "Add species", "Randomize" and "Remove species" edit the species
list; "Save to URL" reloads the page with the settings in the address.

### URL parameters

| Version | Query | Meaning |
| --- | --- | --- |
| both | `?k` | preset number `k` (0 to 17) |
| v1.0 | `?alpha,beta,gamma` | a species (angles in degrees, gamma as a fraction) with the default environment |
| v1.0 | `?alpha,beta,gamma,n,d,s,o,f,dist` | species plus particle count, density, particle size, background opacity (1 = no trails), frame rate and start distribution (0 random, 1 centre) |
| v5.2 | `?alpha,beta,gamma,radius,...,number,density,distribution,size,trails,framerate,strobe,tint,colours` | one group of 4 values per species (gamma in percent), then the setup and graphics settings |

An unknown preset or a malformed query loads the first preset.

## Files

- `pps-core.js`: the motion law (`turnAndMove`), the grid neighbour count (`countNeighbours`),
  `scope` (wrap round) and the v1.0 query parser, free of DOM code.
- `PPS.js`, `PPSv5.js`: the two user interfaces and render loops.
- `thumbnails/`: preset images for v5.2.
- `analysis.pdf`, `examples.png`: the author's analysis and a snapshot of an earlier version.

## Tests and lint

```bash
node --test          # unit tests for pps-core.js, plus a headless browser test of both pages
npx eslint .         # uses eslint.config.cjs (no-undef, no-unused-vars)
```

The unit tests compare the grid neighbour count with a brute-force count (including grids with
1 x 1 and 2 x 1 cells and two species), check the left/right convention, the turn-then-move
order and the URL parser. The browser test (`test/browser.test.js`) needs the `playwright`
package and its Chromium (`npm i -g playwright && npx playwright install chromium`) and is
skipped without it; it loads both pages, compares their neighbour counts with brute force,
checks that both versions move a lone particle identically, and that the v1.0 share links and
invalid URLs work.
