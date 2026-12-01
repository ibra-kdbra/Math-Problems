# Flower Pollination Algorithm

A seedable NumPy implementation of the **Flower Pollination Algorithm** (FPA, Yang 2012) for
minimising a function of continuous variables inside a box. It has an object API, a plain function
with a positional signature, vectorised objectives, eight test functions, convergence plots, a GIF of
the flowers moving over the landscape and a command line.

![Convergence and search map on the 2-D Rastrigin function](./images/rastrigin.png)

## The algorithm

FPA keeps a population of `n` flowers (candidate solutions `x_i`) and the best flower found so far,
`g*`. It idealises four rules of pollination:

1. biotic cross-pollination is *global*: pollinators fly far, with step lengths that follow a Levy
   distribution;
2. abiotic self-pollination is *local*;
3. *flower constancy*: the chance of reproduction is proportional to how similar two flowers are;
4. a switch probability `p` decides between global and local pollination.

In every generation each flower proposes one candidate:

- **global pollination** (with probability `p`):

  $$x_i' = x_i + \gamma\, L(\lambda) \odot (g^* - x_i)$$

- **local pollination** (otherwise), with two different random flowers `j != k`:

  $$x_i' = x_i + \varepsilon\,(x_j - x_k), \qquad \varepsilon \sim U(0, 1)$$

The candidate is clipped to the box and replaces `x_i` if it is not worse; `g*` is updated.

`L(lambda)` is a vector of independent, symmetric Levy-stable steps with index `lambda`, drawn with
Mantegna's algorithm:

$$L = \frac{u}{|v|^{1/\lambda}}, \quad u \sim N(0, \sigma_u^2),\ v \sim N(0, 1)$$

$$\sigma_u = \left[\frac{\Gamma(1+\lambda)\,\sin(\pi\lambda/2)}
{\Gamma\!\left(\frac{1+\lambda}{2}\right)\lambda\,2^{(\lambda-1)/2}}\right]^{1/\lambda}$$

The steps are positive and negative with equal probability, are mostly small, and have a power-law
tail `P(|L| > s) ~ s^(-lambda)`, so a few flowers make long jumps. For `lambda = 1.5`,
`sigma_u = 0.6966`.

Implementation notes: one `numpy.random.Generator` (from `seed`) drives every draw; the candidates of
a generation are built together with NumPy from the previous generation's population; `NaN` objective
values count as `+inf`. Each generation costs `n` evaluations. Bounds, population size, dimension and
iteration count are validated and capped, so a mistyped value cannot exhaust memory.

## Install and run

Python 3.12 or 3.13:

```sh
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt     # numpy, matplotlib (plots), pytest (tests)
.venv/bin/python MH_flower_pollination_algorithm.py            # all test functions
.venv/bin/python MH_flower_pollination_algorithm.py -f rastrigin --plot out/rastrigin.png
.venv/bin/python MH_flower_pollination_algorithm.py -f himmelblau --animate out/himmelblau.gif
.venv/bin/python MH_flower_pollination_algorithm.py -f sphere -d 10 --runs 20
.venv/bin/python -m pytest                    # 46 tests, about 15 s
```

Command-line options (`--help` lists them):

| Option | Meaning | Default |
| --- | --- | --- |
| `-f`, `--function NAME` | test function (`--list` shows them); without it all are run | all |
| `-d`, `--dim D` | number of variables | the function's usual dimension |
| `-n`, `--flowers N` | population size | 25 |
| `-i`, `--iterations N` (`--generations`) | generations | 1000 |
| `-p`, `--switch-probability P` | probability of global pollination | 0.8 |
| `--gamma G` | global step scale | 0.1 |
| `--lamb L` | Levy index in `(0, 2]` | 1.5 |
| `--seed N` | random seed | 1 |
| `--runs N` | independent runs (seeds `N`, `N+1`, ...), printed as min / median / max | 1 |
| `--plot PATH` | convergence curve (and, for `D = 2`, the search map) as png, svg or pdf | |
| `--animate PATH` | GIF of the flowers over the 2-D landscape (needs `-d 2`) | |
| `--verbose` | print the best value each generation | |

Exit status 0 on success, 2 for invalid arguments. Files are written only where `--plot` and
`--animate` say, and missing parent folders are created.

![The flowers searching Himmelblau's function](./images/himmelblau.gif)

## Usage

```python
from MH_flower_pollination_algorithm import flower_pollination_algorithm
from benchmarks import six_hump_camel

best_solution = flower_pollination_algorithm(
    flowers=50,
    generations=100,          # `iterations` is the same parameter
    target_function=six_hump_camel,
    min_values=[-3, -2],
    max_values=[3, 2],
    seed=1,
)
print(best_solution)   # [ 0.0914 -0.7148 -1.0316]: x1, x2, f(x1, x2)
# The two minimisers are (0.0898, -0.7126) and (-0.0898, 0.7126), f = -1.0316285.
```

The function returns a NumPy array with the best variables followed by the objective value,
`[x1, ..., xn, f(x1, ..., xn)]`. Importing the module has no side effects and nothing is printed
unless `verbose=True`.

The positional order is `flowers, p, gamma, lamb, min_values, max_values, generations,
target_function`, so `flower_pollination_algorithm(50, 0.8, 0.5, 1.4, -5, 5, 100, f)` works; every
parameter may also be a keyword. The target function may instead be the first argument, followed by
keywords. `min_values` and `max_values` may be scalars (then `dimensions=D`, default 2, gives the
number of variables) or sequences with one entry per variable.

The object API keeps the history and the population snapshots:

```python
from MH_flower_pollination_algorithm import FlowerPollination
from benchmarks import FUNCTIONS

spec = FUNCTIONS["rastrigin"]
lower, upper = spec.bounds(5)
opt = FlowerPollination(spec.batch, min_values=lower, max_values=upper, iterations=400,
                        seed=1, vectorized=True)
result = opt.run(snapshot_every=10)
print(result.fun, result.nfev)             # best value, number of evaluations
result.history, result.mean_history        # best / mean value per generation (length iterations + 1)
```

With `vectorized=True` the objective receives the whole population, shape `(n, D)`, and returns `n`
values; for a NumPy expression this is two to three times faster than calling `f(x)` per flower.

| Parameter | Meaning | Default |
| --- | --- | --- |
| `target_function` | `f(x) -> float` for a 1-D array (or `f(X) -> (n,)` with `vectorized=True`); minimised | required |
| `flowers` | population size, at least 2 | 25 |
| `p` | switch probability: chance of global (Levy) pollination | 0.8 |
| `gamma` | scale factor of the global step | 0.1 |
| `lamb` | Levy index `lambda`, in `(0, 2]` | 1.5 |
| `min_values`, `max_values` | lower and upper bound of every variable | `-5`, `5` |
| `dimensions` | number of variables when both bounds are scalars | 2 |
| `iterations` (`generations`) | number of generations | 500 |
| `seed` | `int`, `numpy.random.Generator` or `None` | `None` |
| `vectorized` | the objective takes a whole population | `False` |
| `verbose` | print the best value after every generation | `False` |

The defaults are collected in `DEFAULTS`. Small populations such as 3 flowers with `gamma = 0.5`,
`lamb = 1.4` and 50 generations are accepted too, but converge slowly: on the 2-D sphere they end at
a median of 9e-3 (worst 0.8) over seeds 0-4, where the defaults reach 4e-11 in 200 generations.

`benchmarks.py` provides `sphere`, `rastrigin`, `rosenbrock` (any dimension `D >= 2`),
`six_hump_camel`, `ackley`, `griewank`, `styblinski_tang` and `himmelblau`. Each accepts one point or
a batch `(n, D)`; `FUNCTIONS` holds the usual boxes and the known minima.

## Measured results

25 flowers, `p = 0.8`, `gamma = 0.1`, `lambda = 1.5`; median (worst) distance of the best value to the
known minimum over seeds 0-4:

| Function | D | generations | result |
| --- | --- | --- | --- |
| six-hump camel back on [-3,3]x[-2,2] | 2 | 100 | 1.1e-5 (4.7e-5) |
| sphere | 2 | 200 | 3.9e-11 (5.8e-11) |
| sphere | 10 | 500 | 5.8e-8 (1.2e-7) |
| Rastrigin | 2 | 200 | 2.9e-3 (5.0e-2) |
| Rastrigin | 10 | 1000 | 17 (20) |
| Rosenbrock | 5 | 2000 | 9.7e-19 (1.4e-13) |
| Ackley | 2 | 300 | 7.6e-6 (3.4e-5) |
| Himmelblau | 2 | 200 | 3.1e-7 (5.5e-7) |
| Styblinski-Tang | 2 | 200 | 2.1e-7 (2.4e-7) |
| Griewank | 2 | 500 | 4.7e-4 (4.8e-3) |

Like most population methods, FPA does not reliably find the global minimum of 10-D Rastrigin.

Speed (50 flowers, 2000 generations = 100,000 evaluations, best of 3, one core): a 10-D sphere takes
0.27 s with a per-point objective and 0.17 s with `vectorized=True`; 30-D Rastrigin 0.85 s and 0.33 s.

## Code layout

| File | Contents |
| --- | --- |
| `MH_flower_pollination_algorithm.py` | `FlowerPollination`, `FPAResult`, `flower_pollination_algorithm`, Levy steps, command line |
| `benchmarks.py` | test functions and the `FUNCTIONS` registry |
| `fpa_plots.py` | convergence plot, 2-D search map, GIF (matplotlib, imported only when plotting) |
| `tests/` | pytest suite (46 tests) |

Static checks: `ruff check .` (rules in `ruff.toml`) and `mypy` (strict, `mypy.ini`) both pass.

## References

- X.-S. Yang, "Flower pollination algorithm for global optimization", in *Unconventional Computation
  and Natural Computation* (UCNC 2012), LNCS 7445, Springer, 2012, pp. 240-249.
  doi:10.1007/978-3-642-32894-7_27
- X.-S. Yang, M. Karamanoglu, X. He, "Flower pollination algorithm: a novel approach for
  multiobjective optimization", *Engineering Optimization* 46(9), 2014, pp. 1222-1237.
  doi:10.1080/0305215X.2013.832237
- R. N. Mantegna, "Fast, accurate algorithm for numerical simulation of Levy stable stochastic
  processes", *Physical Review E* 49(5), 1994, pp. 4677-4683. doi:10.1103/PhysRevE.49.4677
