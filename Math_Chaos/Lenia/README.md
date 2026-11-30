# Lenia

<img src="Screencap/icon.png" width="64" alt="Lenia icon"> <img src="Screencap/icon2.png" width="64" alt="Lenia icon">

Lenia is a 2D [cellular automaton](https://en.wikipedia.org/wiki/Cellular_automaton) with
continuous states, a smooth neighbourhood and small time steps. Its rules produce a huge variety
of "life forms": gliders, rotators, oscillators and creatures that divide.

![Orbium, the classic Lenia glider](Screencap/orbium-ezgif.gif) ![Gyrorbium](Screencap/gyrorbium-ezgif.gif)

This directory holds three versions: **JavaScript** (interactive, in the browser), **Jupyter**
(a short NumPy notebook) and **MATLAB** (interactive, with statistics tools). The upstream
project also has Python (with GPU support) and R versions; they are not included here, see
[Chakazul/Lenia](https://github.com/Chakazul/Lenia).

## The math

The world is a grid of real values `A(x)` in [0, 1] (wrapping round at the edges). Each step:

1. **Potential**: convolve the world with a kernel `K`, `U = K * A`. `K` is a smooth ring (or
   several concentric rings with heights `peaks`) of radius `R` cells, normalised to sum 1, so
   `U(x)` is a weighted average of the neighbourhood. The ring profile ("kernel core") is
   `(4r(1 - r))^4` (quad4) or `exp(4 - 1/(r(1 - r)))` (bump4) for `r` in [0, 1].
2. **Growth**: map the potential through the growth function
   `G(u) = 2 max(0, 1 - (u - mu)^2 / (9 sigma^2))^4 - 1` (quad4; a Gaussian variant exists),
   which is +1 when the neighbourhood is at the right density `mu` and -1 far from it.
3. **Update**: `A <- clip(A + dt * G(K * A), 0, 1)`.

`R` sets the spatial resolution (space approaches a continuum as `R` grows), `dt = 1/T` the time
resolution, and `mu`, `sigma` the "species". For example *Orbium* uses `R = 13`, `mu = 0.15`,
`sigma = 0.014`, `dt = 0.1`. The convolution is computed with FFTs.

Reference: Bert Wang-Chak Chan, *Lenia: Biology of Artificial Life*, Complex Systems 28(3),
2019. [arXiv:1812.05433](https://arxiv.org/abs/1812.05433)

## JavaScript version

The original program: slowest, but with the most features (parameter controls, a catalogue of
creatures, statistics, 3D plots, GIF export).

![JavaScript version](Screencap/JavaScript.png)

Open `JavaScript/Lenia.html` in a browser (it works from `file://`), or serve it:

```bash
python3 -m http.server -d JavaScript 8000   # then open http://localhost:8000/Lenia.html
```

The tabs on the right switch between controls, calculations, statistics, the 3D plot, the beta
cube and an about page with usage notes; each button's tooltip shows its keyboard shortcut. Two features load libraries from
cdn.jsdelivr.net, pinned and checked with Subresource Integrity: the formulas (KaTeX 0.19.1)
and the 3D surface and line plots (Plotly.js 4.3.0, loaded the first time a 3D plot is
requested). Offline, the formulas stay as plain text and the 3D plot panel says that Plotly.js
could not be loaded; everything else works.

![Statistics panel](Screencap/JavaScript2.png)
![3D line plot of statistics](Screencap/JavaScript3.png)
![3D surface plot](Screencap/O2b.png)

## Jupyter version

A non-interactive demonstration in NumPy: plots of the kernel and growth function, then an
animation of Orbium and a widget to pick a creature. The model code is in
[`Jupyter/lenia.py`](Jupyter/lenia.py), which the notebook imports.

![Jupyter version](Screencap/Jupyter2.png)

```bash
python3 -m venv .venv
.venv/bin/pip install -r Jupyter/requirements.txt jupyterlab
.venv/bin/jupyter lab Jupyter/Lenia.ipynb
```

The notebook is stored without outputs. `LENIA_FRAMES` in the environment sets the number of frames
per animation (default 100); the tests use 10.

## MATLAB version

Fast, with tools for statistical analysis. It needs MATLAB (R2016b or later, for local functions
in scripts). In MATLAB:

```matlab
cd Matlab
Lenia
```

![MATLAB version](Screencap/Matlab.png)

## Tests

```bash
python3 -m venv .venv
.venv/bin/pip install -r Jupyter/requirements.txt
.venv/bin/python -m pytest Jupyter        # model tests + headless notebook run (LENIA_FRAMES=10)
node --test 'JavaScript/test/*.test.js'  # browser smoke test of Lenia.html (needs Playwright)
```

`Jupyter/tests/test_lenia.py` checks the kernel core (1 at r = 1/2, 0 at the ends, both
profiles), the rings of the kernel shell, the growth function (1 at mu, -1 at mu +/- 3 sigma), that
the normalised kernel sums to 1, that updates stay in [0, 1], that Orbium keeps its mass within
10 % over 200 steps while moving, and that the notebook executes without errors in under two
minutes. `JavaScript/test/browser.test.js` loads `Lenia.html` in headless Chromium with the network
blocked and checks that it runs without errors, that clicking the selected statistics panel again is
harmless, and that a 3D plot request without network shows the "could not be loaded" message; it is
skipped when Playwright and its Chromium are not installed.

## Origin and licence

Lenia was created by Bert Wang-Chak Chan. This directory is taken from
[Chakazul/Lenia](https://github.com/Chakazul/Lenia) and is included under the MIT licence in
[`LICENSE.md`](LICENSE.md), which applies to this directory. Only the JavaScript, Jupyter and MATLAB
versions are included here; the Python and R versions live in the upstream repository.
Changes made here: the notebook's model code moved to `Jupyter/lenia.py`, Plotly.js and KaTeX are
loaded from a CDN instead of a bundled copy, and a fix for clicking the selected statistics panel.

The JavaScript version bundles a Mersenne Twister port (`JavaScript/libs/MersenneTwister19937.js`,
BSD-3-Clause, Makoto Matsumoto and Takuji Nishimura) and the jsgif GIF encoder
(`JavaScript/libs/jsgif/`, Kevin Weiner, Thibault Imbert and Kevin Kwok; NeuQuant by Anthony
Dekker), with their notices in the file headers.
