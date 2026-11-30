# Chaos Dotter

A browser demo of the **chaos game**. A point repeatedly jumps a chosen percentage of the way
towards a randomly chosen vertex of a regular polygon. Plotting every point reveals a fractal:
the Sierpinski triangle for a triangle at 50 %, pentagonal and hexagonal snowflakes for other
polygons.

![Chaos game: n = 3 at 50 %, n = 5 at 61.8 %, n = 6 at 66.7 %](screenshot.png)

*Left to right: 3 vertices at 50 %, 5 vertices at 61.8 %, 6 vertices at 66.7 % (60,000 points each).*

## The math

Take the vertices `v_0, ..., v_(n-1)` of a regular n-gon and a jump ratio `r` with `0 < r < 1`.
Start from a random point `p` inside the polygon and repeat forever:

1. pick a vertex `v` uniformly at random;
2. move to `p' = p + r (v - p)`, that is `r` of the way from `p` to `v`;
3. plot `p'`.

Each move is one of `n` contractions by the factor `1 - r` towards a vertex, so the points
converge onto the attractor of that iterated function system: the set made of `n` copies of
itself, each scaled by `1 - r`. For small `r` the copies overlap and the polygon fills in; for
large `r` they separate into dust. The most striking pictures appear at the "kissing" ratio,
where neighbouring copies just touch:

```
r(n) = 1 - 1 / (2 (1 + sum_{k=1}^{floor(n/4)} cos(2 pi k / n)))
```

which gives 50 % for n = 3 and n = 4, 61.8 % (the inverse golden ratio) for n = 5 and 66.7 % for
n = 6. The page shows this value as a tip for the current vertex count.

## Run

The page has no external dependencies: it is `index.html` plus `chaos.js`, and works offline.

- Open `index.html` in a browser, or
- serve the folder and open <http://localhost:8000/>:

  ```bash
  python3 -m http.server 8000
  ```

## Controls

| Control | Meaning | Valid values |
| --- | --- | --- |
| Number of polygon vertices | `n`, the number of corners | whole number from 3 to 50 |
| Percentage of the distance to travel | the jump ratio `r`, **in percent** (enter `61.8`, not `0.618`) | strictly between 0 and 100 |
| Amaze me! | clears the canvas and restarts with the new values | |

An invalid vertex count is rejected with a message and the drawing keeps running. An invalid
percentage is reset to 61.8 % (with a message) and the drawing restarts. The page opens with
3 vertices at 50 %. It plots about 300 points per second (5 per animation frame); the red vertex
is the one chosen for the latest jump.

## Things to try

| Vertices | Percentage | Result |
| --- | --- | --- |
| 3 | 50 | Sierpinski triangle |
| 4 | 50 | the square fills in uniformly (the copies tile it exactly) |
| 4 | 66.7 | a Cantor-dust square of 4 separated copies |
| 5 | 61.8 | pentaflake-like set of five touching pentagons |
| 6 | 66.7 | hexagonal snowflake with a Koch-curve-like outline |
| 8 | 70.7 | octagonal snowflake at the kissing ratio |
| 3 | 30 | the copies overlap and the triangle fills in |

## Code layout

- `chaos.js`: the maths, free of DOM code: `polygonVertices`, `step`, `randomPointInPolygon`,
  `kissingRatio` and `parseInputs`. It is loaded as a classic script (`window.ChaosGame`) so the
  page also works from `file://`, and with `require()` in Node.
- `index.html`: canvas, controls and the animation loop. Restarting cancels the running
  `requestAnimationFrame` loop first, so exactly one loop runs at a time.

## Tests

```bash
node --test
```

runs the unit tests in `test/chaos.test.js` (vertices, step, input parsing, kissing ratio) and, when
the `playwright` package and its Chromium are installed (`npm i -g playwright && npx playwright
install chromium`), the headless browser test in `test/browser.test.js` (no external requests,
one animation loop after repeated restarts, input validation, the 61.8 % fallback). Without
Playwright the browser test is reported as skipped.

## Credits

Part of the Math-Problems repository by ibra-kdbra. MIT licence (see the repository `LICENSE`).
