# Flower Pollination Algorithm

A seedable NumPy implementation of Xin-She Yang's **Flower Pollination Algorithm** (FPA, 2012) for
minimising a function of continuous variables inside a box, with a few standard test functions.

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

$$L = \frac{u}{|v|^{1/\lambda}}, \quad u \sim N(0, \sigma_u^2),\ v \sim N(0, 1), \quad
\sigma_u = \left[\frac{\Gamma(1+\lambda)\,\sin(\pi\lambda/2)}
{\Gamma\!\left(\frac{1+\lambda}{2}\right)\lambda\,2^{(\lambda-1)/2}}\right]^{1/\lambda}$$

The steps are positive and negative with equal probability, are mostly small, and have a power-law
tail `P(|L| > s) ~ s^(-lambda)`, so a few flowers make long jumps. For `lambda = 1.5`,
`sigma_u = 0.6966`.

Implementation notes: one `numpy.random.Generator` (from `seed`) drives every draw; the candidates of
a generation are built together with NumPy from the previous generation's population (Yang's code
updates flowers one at a time); `NaN` objective values count as `+inf`. Each generation costs `n`
evaluations.

## Install and run

Python 3.12 or 3.13:

```sh
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt                    # numpy, plus pytest for the tests
.venv/bin/python MH_flower_pollination_algorithm.py --seed 1  # demo
.venv/bin/python -m pytest                                   # tests, about 3 s
```

The demo minimises the six-hump camel back, Rosenbrock (2-D and 5-D), 10-D sphere and 2-D Rastrigin
functions and prints each result next to the known minimum. Options: `--seed`, `--flowers`,
`--iterations` (default 1000) and `--verbose`.

## Usage

```python
from MH_flower_pollination_algorithm import flower_pollination_algorithm
from benchmarks import six_hump_camel

best_solution = flower_pollination_algorithm(
    flowers=50,
    iterations=100,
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

| Parameter | Meaning | Default |
| --- | --- | --- |
| `target_function` | `f(x) -> float` for a 1-D NumPy array `x`; minimised (required) | |
| `flowers` | population size, at least 2 | 25 |
| `min_values`, `max_values` | lower and upper bound of every variable; their length sets the dimension | `(-5, -5)`, `(5, 5)` |
| `iterations` | number of generations | 500 |
| `p` | switch probability: chance of global (Levy) pollination | 0.8 |
| `gamma` | scale factor of the global step | 0.1 |
| `lamb` | Levy index `lambda`, in `(0, 2]` | 1.5 |
| `seed` | `int`, `numpy.random.Generator` or `None` | `None` |
| `verbose` | print the best value after every generation | `False` |

All parameters except `target_function` are keyword-only. `benchmarks.py` provides `sphere`,
`rastrigin`, `rosenbrock` (any dimension `D >= 2`) and `six_hump_camel`.

## Measured results

25 flowers, `p = 0.8`, `gamma = 0.1`, `lambda = 1.5`; median (worst) best value over seeds 0-4:

| Function | D | generations | result |
| --- | --- | --- | --- |
| six-hump camel back on [-3,3]x[-2,2] | 2 | 100 | within 5e-5 of the optimum -1.0316285 for every seed |
| sphere | 2 | 200 | 3.9e-11 (5.8e-11) |
| sphere | 10 | 200 | 7.9e-3 (1.7e-2) |
| sphere | 10 | 500 | 5.8e-8 (1.2e-7) |
| Rastrigin | 2 | 200 | 2.9e-3 (5.0e-2) |
| Rastrigin | 10 | 1000 | 17.1 (20.3) |
| Rosenbrock | 5 | 2000 | 9.7e-19 (1.4e-13) |

Like most population methods, FPA does not reliably find the global minimum of 10-D Rastrigin. The
tests in `tests/test_fpa.py` check these results, the Levy steps (sign balance and a tail index near
`lambda`), the Rosenbrock helper in several dimensions, the box constraint, reproducibility and that
importing the module runs nothing.

## References

- X.-S. Yang, "Flower pollination algorithm for global optimization", in *Unconventional Computation
  and Natural Computation* (UCNC 2012), LNCS 7445, Springer, 2012, pp. 240-249.
  doi:10.1007/978-3-642-32894-7_27
- X.-S. Yang, M. Karamanoglu, X. He, "Flower pollination algorithm: a novel approach for
  multiobjective optimization", *Engineering Optimization* 46(9), 2014, pp. 1222-1237.
  doi:10.1080/0305215X.2013.832237
- R. N. Mantegna, "Fast, accurate algorithm for numerical simulation of Levy stable stochastic
  processes", *Physical Review E* 49(5), 1994, pp. 4677-4683. doi:10.1103/PhysRevE.49.4677

Related reading: Prof. Valdecy Pereira maintains a licensed collection of metaheuristics, including
FPA, in [pyMetaheuristic](https://github.com/Valdecy/pyMetaheuristic) (multi-objective methods are in
[pyMultiobjective](https://github.com/Valdecy/pyMultiobjective)). It is a good next step if you need
many algorithms behind one interface.

## History

Earlier versions of this folder held code adapted from
[Valdecy/Metaheuristic-Flower_Pollination_Algorithm](https://github.com/Valdecy/Metaheuristic-Flower_Pollination_Algorithm)
by Prof. Valdecy Pereira, which has no licence. This implementation was written from scratch (see
[issue #32](https://github.com/ibra-kdbra/Math-Problems/issues/32)) and is released under the
repository's MIT licence.
