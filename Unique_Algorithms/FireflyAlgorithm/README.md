# Firefly Algorithm

A seedable NumPy implementation of the **Firefly Algorithm** (FA, Yang 2008/2009) for minimising a
function of continuous variables inside a box. Objectives can be written as `f(x)`, as `f(X, D)` or
as a vectorised `f(X)` over the whole swarm; the result of `run()` / `doRun()` is the best value,
with the point and the convergence history attached. Convergence plots, a GIF of the swarm and a
command line are included.

![Convergence and search map on the 2-D Rastrigin function](./images/rastrigin.png)

## The algorithm

Each of the `n` fireflies is a point `x_i` in the box `[lb, ub]^D`. Its brightness is its objective
value: lower `f(x)` means brighter. Attractiveness falls off with distance `r_ij = ||x_i - x_j||`:

$$\beta(r) = \beta_0\, e^{-\gamma r^2}$$

In every generation, each firefly `i` moves towards every firefly `j` that is brighter than it
(comparisons use the values from the start of the generation):

$$x_i \leftarrow x_i + \beta_0 e^{-\gamma r_{ij}^2}\,(x_j - x_i) + \alpha_t\,(u - \tfrac12)\odot(ub - lb),
\qquad u \sim U(0,1)^D$$

- the first term pulls `i` towards `j`, strongly when they are close and weakly when far apart
  (`gamma` controls how fast the light is absorbed);
- the second term is a random step, scaled by the width of the box in each coordinate.

The brightest firefly has nobody to follow, so it only takes the random step. It keeps that step only
if it improves its value, so the best point of the swarm is never lost (all other moves are accepted
unconditionally, as in Yang's algorithm). After all moves, positions are clipped to the box and
evaluated once.

The randomisation strength decays every generation,

$$\alpha_t = \alpha_0\,\theta^{t}, \qquad 0 < \theta \le 1,$$

so the swarm explores early and refines late. With `theta = 1` the random step never shrinks and the
swarm cannot settle (10-D sphere: median best value about 26 instead of 2e-4 after 200 generations).

Implementation notes:

- one `numpy.random.Generator` (from `seed`) drives every random draw, so equal seeds give identical
  runs;
- the inner work is vectorised: the loop runs over the attracting firefly `j` and moves all dimmer
  fireflies at once, which reproduces Yang's `for i: for j:` order of moves for each firefly. With the
  swarm sorted from dimmest to brightest, the fireflies dimmer than `j` form a prefix, so each pull
  works on a contiguous slice, and the random steps of a whole generation come from one generator call;
- each generation costs `n` objective evaluations and `O(n^2 D)` arithmetic;
- inputs are validated (finite bounds, sizes capped at 100,000 fireflies, 100,000 variables and
  10^8 generations), so a mistyped value cannot exhaust memory.

## Install and run

Python 3.12 or 3.13:

```sh
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt     # numpy, matplotlib (plots), pytest (tests)
.venv/bin/python FireflyAlgorithm.py --seed 1                  # all test functions
.venv/bin/python FireflyAlgorithm.py -f rastrigin --plot out/rastrigin.png
.venv/bin/python FireflyAlgorithm.py -f himmelblau --animate out/himmelblau.gif
.venv/bin/python FireflyAlgorithm.py -f sphere -d 10 -n 40 --runs 20
.venv/bin/python -m pytest                    # 50 tests, about 15 s
```

Command-line options (`--help` lists them):

| Option | Meaning | Default |
| --- | --- | --- |
| `-f`, `--function NAME` | test function (`--list` shows them); without it all are run | all |
| `-d`, `--dim D` | number of variables | the function's usual dimension |
| `-n`, `--population N` | number of fireflies | 25 |
| `-i`, `--iterations N` | generations | 500 |
| `--alpha A` | initial random-step size, fraction of the box width | 0.5 |
| `--beta0 B` | attractiveness at distance 0 | 1.0 |
| `--gamma G` | light absorption | `1 / (box width)^2` |
| `--theta T` | per-generation decay of `alpha`, in `(0, 1]` | 0.97 |
| `--seed N` | random seed | 1 |
| `--runs N` | independent runs (seeds `N`, `N+1`, ...), printed as min / median / max | 1 |
| `--plot PATH` | convergence curve (and, for `D = 2`, the search map) as png, svg or pdf | |
| `--animate PATH` | GIF of the fireflies over the 2-D landscape (needs `-d 2`) | |
| `--verbose` | print one line per generation | |

Exit status 0 on success, 2 for invalid arguments. Files are written only where `--plot` and
`--animate` say, and missing parent folders are created.

![The fireflies searching Himmelblau's function](./images/himmelblau.gif)

## Usage

```python
import numpy as np
from FireflyAlgorithm import FireflyAlgorithm

def test(X, D):                       # f(X, D): the dimension is passed as second argument
    x1, x2 = X[0], X[1]
    return x1**2 - x1*x2 + x2**2 + 2*x1 + 4*x2 + 3

# FireflyAlgorithm(D, Lb, Ub, n, alpha, beta0, gamma, theta, iter_max, func)
FA = FireflyAlgorithm(2, -5, 5, 5, 1.0, 1.0, 0.01, 0.97, 1000, test, seed=1)
ans = FA.doRun()
print("Minimal", ans)                 # Minimal -6.333333...  (exact minimum -19/3 at (-8/3, -10/3))
best_x, best_f, history = ans         # the point, its value and the best value per generation
```

The objective may be

- `f(x)`: `x` is a 1-D NumPy array of length `D`, returns a number;
- `f(X, D)`: written with two required parameters, it is called with the position and the dimension
  (detected from the signature; `pass_dimension=True/False` overrides the detection);
- with `vectorized=True`, `f(X)` receives the whole swarm, shape `(n, D)`, and returns `n` values.
  For a NumPy expression this is one call per generation instead of one per firefly.

`run()` (also named `doRun()`) returns a `FireflyResult`. It *is* a `float` equal to the best value, so
printing, comparing and arithmetic work on it, and it unpacks and indexes like the tuple
`(x, fun, history)`. Attributes: `x` (best point), `fun`, `history` (best value after the initial
swarm and after each generation, `max_iterations + 1` entries), `mean_history` (mean value of the
swarm), `nfev` (evaluations) and `snapshots` (positions, filled by `run(snapshot_every=k)` for
animations). After a run `fa.positions` and `fa.fitness` describe the final swarm.

Every parameter can be given positionally in the order below or by keyword, under either name:

| Parameter (position, alias) | Meaning | Default |
| --- | --- | --- |
| `dimensions` (1, `D`) | number of variables; may be omitted when a bound is a sequence | |
| `lower_bound`, `upper_bound` (2, 3; `Lb`, `Ub`) | box limits; a scalar or one value per variable | required |
| `population` (4, `n`) | number of fireflies | 25 |
| `alpha` (5) | initial random-step size `alpha_0`, as a fraction of the box width | 0.5 |
| `beta0` (6) | attractiveness at distance 0 | 1.0 |
| `gamma` (7) | light absorption; about `1 / L^2` for a box of width `L` | 0.01 |
| `theta` (8) | per-generation decay of `alpha`, in `(0, 1]` | 0.97 |
| `max_iterations` (9, `iter_max`) | number of generations | 500 |
| `objective_function` (10, `func`) | the objective, minimised | required |
| `seed` (keyword only) | `int`, `numpy.random.Generator` or `None` | `None` |
| `vectorized` (keyword only) | the objective takes the whole swarm | `False` |
| `pass_dimension` (keyword only) | call `f(x, D)`; `None` decides from the signature | `None` |
| `verbose` (keyword only) | print one line per generation | `False` |

Giving a parameter under both names with different values is an error. Nothing is printed unless
`verbose=True`. A `NaN` objective value is treated as `+inf`.

`benchmarks.py` provides `sphere`, `quadratic` (the example above), `rastrigin`, `rosenbrock`,
`six_hump_camel`, `ackley`, `griewank`, `styblinski_tang` and `himmelblau`; each accepts one point or
a batch `(n, D)`. `FUNCTIONS` holds their usual boxes and known minima. `test`, `RastriginFunc` and
`StyblinskiTangFunc` are the `f(X, D)` forms of the quadratic, Rastrigin and Styblinski-Tang functions.

## Measured results

Median (worst) distance of the best value to the known minimum over seeds 0-4,
`alpha=1, beta0=1, gamma=0.01, theta=0.97`:

| Function | D | n | generations | result |
| --- | --- | --- | --- | --- |
| quadratic | 2 | 5 | 1000 | below 1e-14, every seed (minimum -6.333333 at (-2.6667, -3.3333)) |
| sphere | 10 | 5 | 1000 | 2.7e-25 (5.5e-25) |
| sphere | 10 | 20 | 200 | 1.9e-4 (2.5e-4) |
| Rastrigin | 2 | 20 | 200 | 2.5e-5 (1.5e-4) |
| Rastrigin | 10 | 20 | 200 | 19 (42) |
| Styblinski-Tang | 2 | 20 | 200 | 9.2e-6 (2.3e-5) |

Rastrigin in 10 dimensions has about `11^10` local minima; FA with these settings ends in a good local
minimum, not the global one.

Speed (CPU seconds, best of 9, 2-D to 30-D Rastrigin, shared machine): a generation is vectorised over
the swarm instead of looping over pairs of fireflies in Python.

| Case | before | sliced move | sliced move and vectorised objective |
| --- | --- | --- | --- |
| n = 25, D = 10, 500 generations | 0.33 s | 0.28 s | 0.20 s |
| n = 100, D = 10, 200 generations | 0.61 s | 0.46 s | 0.35 s |
| n = 50, D = 30, 300 generations | 0.46 s | 0.38 s | 0.29 s |

The cost is dominated by the sequential pull of each firefly towards every brighter one (`n` NumPy
steps per generation), which cannot be turned into a single array operation without changing the
algorithm.

## Code layout

| File | Contents |
| --- | --- |
| `FireflyAlgorithm.py` | `FireflyAlgorithm`, `FireflyResult`, command line |
| `benchmarks.py` | test functions and the `FUNCTIONS` registry |
| `ff_plots.py` | convergence plot, 2-D search map, GIF (matplotlib, imported only when plotting) |
| `tests/` | pytest suite (50 tests) |

Static checks: `ruff check .` (rules in `ruff.toml`) and `mypy` (strict, `mypy.ini`) both pass.

## References

- X.-S. Yang, *Nature-Inspired Metaheuristic Algorithms*, Luniver Press, 2008, chapter 8.
- X.-S. Yang, "Firefly algorithms for multimodal optimization", in *Stochastic Algorithms:
  Foundations and Applications* (SAGA 2009), LNCS 5792, Springer, 2009, pp. 169-178.
  doi:10.1007/978-3-642-04944-6_14
- X.-S. Yang, "Firefly algorithm, stochastic test functions and design optimisation",
  *Int. J. Bio-Inspired Computation* 2(2), 2010, pp. 78-84. doi:10.1504/IJBIC.2010.032124
