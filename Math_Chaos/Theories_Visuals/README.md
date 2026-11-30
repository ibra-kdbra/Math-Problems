# Chaos Theory Visuals

Matplotlib scripts that plot two classic chaotic systems: the **Lorenz attractor** and the
**logistic map** bifurcation diagram. The parameters live in [parameters.py](./parameters.py).

## The scripts

[3D Lorenz Attractor](./3D_Lorenz_Attractor.py): the Lorenz attractor integrated three ways,
left to right with scipy `odeint` (two trajectories, from (1, 1, 1) and (1, 1, -1)), with
forward Euler (dt = 0.01) and with scipy `solve_ivp` (RK45, coloured along time).

<img width="800" src="assets/3d_lorenz.png" alt="Lorenz attractor integrated with odeint, Euler and solve_ivp">

[2D Lorenz Attractor](./2D_Lorenz_Attractor.py): one forward-Euler trajectory (dt = 0.01,
10,000 steps from (0, 1, 1.05)) in 3D and projected on the XY, YZ and XZ planes.

<img width="850" src="assets/2d_lorenz.png" alt="Lorenz attractor and its XY, YZ and XZ projections">

[Logistic Map](./logisticmap.py): the bifurcation diagram for r from 2.4 to 4.0.

<img width="600" src="assets/LogisticMap.png" alt="Bifurcation diagram of the logistic map">

The images in `assets/` are reference renders for this README; the scripts never write there.

## The math

**Lorenz system** (Edward Lorenz, 1963):

```
dx/dt = sigma (y - x)
dy/dt = x (rho - z) - y
dz/dt = x y - beta z
```

With the classic values sigma = 10, rho = 28, beta = 8/3 every trajectory is drawn onto the
butterfly-shaped strange attractor, circling the two unstable equilibria
C+/- = (+/-sqrt(beta (rho - 1)), +/-sqrt(beta (rho - 1)), rho - 1) = (+/-8.485, +/-8.485, 27),
and nearby trajectories separate exponentially (sensitive dependence on initial conditions).
Forward Euler, `y_{k+1} = y_k + dt f(y_k)`, is the simplest integrator and only first-order
accurate, so its trajectory soon departs from the `odeint` and RK45 ones; the attractor's shape
is the same.

**Logistic map**: `x_{n+1} = r x_n (1 - x_n)`, a population model with growth rate r. For
1 < r < 3 the population settles at the fixed point `1 - 1/r`; at r = 3 it splits into a 2-cycle
`(r + 1 +/- sqrt((r + 1)(r - 3))) / (2r)`, then 4, 8, ... (period doubling) at r values whose
spacing shrinks by Feigenbaum's constant 4.669...; beyond r = 3.5699... the map is chaotic, with
windows of periodic behaviour (the period-3 window near r = 3.83). The diagram iterates the map
599 times from one random x0 for every r (in steps of 0.0001) and plots the last 200 iterates.

## Install

```shell
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
```

`requirements.txt` holds numpy, matplotlib, scipy (used by `3D_Lorenz_Attractor.py` and the
tests) and pytest.

## Usage

Edit [parameters.py](./parameters.py) if you want other values. It holds `sigma`, `rho` and
`beta` for the Lorenz scripts and `inv`, `endv` (the start and end of the r range) for the
logistic map. The time span, step size and iteration counts are fixed in the scripts.

Run a script from this folder (or give its path from anywhere):

```shell
.venv/bin/python 3D_Lorenz_Attractor.py
.venv/bin/python 2D_Lorenz_Attractor.py
.venv/bin/python logisticmap.py
```

Each opens the figure in a window. To write a PNG instead:

```shell
.venv/bin/python logisticmap.py --save               # writes output/LogisticMap.png (ignored by git)
.venv/bin/python logisticmap.py --save /tmp/map.png  # any path
```

On a machine without a display, set `MPLBACKEND=Agg` and use `--save`.

## Tests

```shell
.venv/bin/python -m pytest
```

`tests/test_chaos.py` checks the shared code in `chaos.py`: the Lorenz right-hand side vanishes at
the origin and at C+/-, Euler agrees with a tight RK45 solution (relative error below 1e-3 up to
t = 0.5 with dt = 1e-5) and is first-order, the logistic map converges to 0.6 at r = 2.5 and to the
2-cycle {0.5130, 0.7995} at r = 3.2, stays in [0, 1] at r = 4, and the vectorised bifurcation
matches single orbits. It also checks that the scripts import without side effects, show the
figure without `--save`, and that `--save` works from another directory without touching `assets/`.

## References

- [Lorenz system](https://en.wikipedia.org/wiki/Lorenz_system)
- [Logistic map](https://en.wikipedia.org/wiki/Logistic_map)
- [Feigenbaum constants](https://en.wikipedia.org/wiki/Feigenbaum_constants)
