# Firefly Algorithm

A small, seedable NumPy implementation of Xin-She Yang's **Firefly Algorithm** (FA) for minimising a
function of continuous variables inside a box.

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
  fireflies at once, which reproduces Yang's `for i: for j:` order of moves for each firefly;
- each generation costs `n` objective evaluations and `O(n^2 D)` arithmetic.

## Install and run

Python 3.12 or 3.13:

```sh
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt     # numpy, plus pytest for the tests
.venv/bin/python FireflyAlgorithm.py --seed 1 # demo on four test functions
.venv/bin/python -m pytest                    # tests, about 6 s
```

The demo prints the best point for the README quadratic, the 10-D sphere, 2-D Rastrigin and 2-D
Styblinski-Tang functions next to their known minima. Options: `--seed N`, `--iterations N`,
`--verbose`.

## Usage

```python
from FireflyAlgorithm import FireflyAlgorithm

def f(x):  # x is a 1-D NumPy array of length D
    return x[0]**2 - x[0]*x[1] + x[1]**2 + 2*x[0] + 4*x[1] + 3

# FireflyAlgorithm(D, Lb, Ub, n, alpha, beta0, gamma, theta, iter_max, func)
fa = FireflyAlgorithm(2, -5, 5, 5, 1.0, 1.0, 0.01, 0.97, 1000, f, seed=1)
best_x, best_f, history = fa.run()
print(best_x, best_f)   # about [-2.6667 -3.3333] -6.333333 (exact minimum -19/3 at (-8/3, -10/3))
```

`run()` returns a named tuple `FireflyResult(x, fun, history)`: the best point, its value, and the
best value after the initial population and after each generation (`max_iterations + 1` entries).
After a run, `fa.positions`, `fa.fitness` and `fa.nfev` (number of evaluations) describe the final
swarm. `doRun()` is kept as an alias of `run()` for code written against the earlier README.

All parameters can also be given by keyword:

| Parameter (position) | Meaning | Default |
| --- | --- | --- |
| `dimensions` (1) | number of variables `D` | required |
| `lower_bound`, `upper_bound` (2, 3) | box limits; a scalar or one value per variable | required |
| `population` (4) | number of fireflies `n` | 25 |
| `alpha` (5) | initial random-step size `alpha_0`, as a fraction of the box width | 0.5 |
| `beta0` (6) | attractiveness at distance 0 | 1.0 |
| `gamma` (7) | light absorption; about `1 / L^2` for a box of width `L` | 0.01 |
| `theta` (8) | per-generation decay of `alpha`, in `(0, 1]` | 0.97 |
| `max_iterations` (9) | number of generations | 500 |
| `objective_function` (10) | `f(x) -> float`, minimised | required |
| `seed` (keyword only) | `int`, `numpy.random.Generator` or `None` | `None` |
| `verbose` (keyword only) | print one line per generation | `False` |

Nothing is printed unless `verbose=True`. A `NaN` objective value is treated as `+inf`.

## Measured results

Median (worst) best value over seeds 0-4, `alpha=1, beta0=1, gamma=0.01, theta=0.97`:

| Function | D | n | generations | result |
| --- | --- | --- | --- | --- |
| README quadratic | 2 | 5 | 1000 | -6.333333 at (-2.6667, -3.3333), every seed |
| sphere | 10 | 5 | 1000 | 1.5e-25 (5.5e-25) |
| sphere | 10 | 20 | 200 | 1.9e-4 (2.5e-4) |
| Rastrigin | 2 | 20 | 200 | 2.5e-5 (1.5e-4) |
| Rastrigin | 10 | 20 | 200 | 18.9 (41.8) |
| Styblinski-Tang | 2 | 20 | 200 | -78.33232 (optimum -78.33233) |

Rastrigin in 10 dimensions has about `11^10` local minima; FA with these settings ends in a good local
minimum, not the global one. The tests in `tests/test_firefly.py` check these results, that every
evaluated point lies in the box, that runs are reproducible, and that `theta < 1` is what makes the
sphere converge.

## References

- X.-S. Yang, *Nature-Inspired Metaheuristic Algorithms*, Luniver Press, 2008, chapter 8.
- X.-S. Yang, "Firefly algorithms for multimodal optimization", in *Stochastic Algorithms:
  Foundations and Applications* (SAGA 2009), LNCS 5792, Springer, 2009, pp. 169-178.
  doi:10.1007/978-3-642-04944-6_14
- X.-S. Yang, "Firefly algorithm, stochastic test functions and design optimisation",
  *Int. J. Bio-Inspired Computation* 2(2), 2010, pp. 78-84. doi:10.1504/IJBIC.2010.032124

## History

Earlier versions of this folder held code adapted from
[jasonma1127/FireflyAlgorithm](https://github.com/jasonma1127/FireflyAlgorithm), which has no licence.
This implementation was written from scratch (see
[issue #30](https://github.com/ibra-kdbra/Math-Problems/issues/30)) and is released under the
repository's MIT licence.
