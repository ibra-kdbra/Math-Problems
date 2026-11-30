# Multi-Objective Cooperative Bat Searching

A NumPy implementation of a **multi-objective bat algorithm** with an external Pareto archive, a
cooperative (ring-topology) term and an optional evolutionary step, inspired by Yang's bat algorithm
and by Zhang and Hui's *many-objective cooperative bat searching algorithm* (MOCBA, 2019). It
approximates the Pareto front of problems with two or three objectives; see
[What is and is not from the paper](#what-is-and-is-not-from-the-paper) before using it for more.

## The algorithm

All objectives are minimised. Point `a` **dominates** `b` when `a` is no worse in every objective and
strictly better in at least one; the **Pareto front** is the set of objective vectors that nothing
dominates.

Each bat `i` has a position `x_i`, velocity `v_i`, loudness `A_i` (starts at `A0`) and pulse rate
`r_i` (starts at 0). The swarm keeps an **archive** of mutually non-dominated solutions of bounded
size. In iteration `t = 1, 2, ...`:

1. **Leader.** Each bat picks a leader `x*_i` from the archive by a binary tournament on crowding
   distance, so leaders come from sparsely covered parts of the front.
2. **Frequency and velocity** (echolocation), with `b, b' ~ U(0, 1)`:

   $$f_i = f_{\min} + (f_{\max} - f_{\min})\,b$$
   $$v_i \leftarrow w\,v_i + f_i\,(x^*_i - x_i) + c\,b'\Big(\tfrac{x_{i-1} + x_{i+1}}{2} - x_i\Big),
   \qquad y_i = x_i + v_i$$

   The last term is the cooperative part: bats sit on a ring and are pulled towards the mean of their
   two neighbours (a consensus step over a communication topology).
3. **Local random walk.** With probability `1 - r_i` the candidate is instead a step around the
   leader whose size follows the swarm's mean loudness:

   $$y_i = x^*_i + \varepsilon\,\bar A\,s\,(ub - lb), \qquad \varepsilon \sim U(-1, 1)^D$$

4. **Acceptance.** Candidates are clipped to the box and evaluated. Bat `i` moves to `y_i` if
   `rand < A_i` and its old position does not dominate `y_i`. On acceptance

   $$A_i \leftarrow \alpha A_i, \qquad r_i = r_0\,(1 - e^{-\gamma t}),$$

   so loudness falls geometrically and the pulse rate rises towards `r0` (fewer random walks).
5. **Archive update.** Every candidate is offered to the archive: dominated points and exact
   duplicates are dropped, and if more than `archive_size` remain, the point with the smallest
   crowding distance is removed repeatedly (distances recomputed after each removal). The extreme
   points of each objective have infinite crowding distance and are always kept.
6. **Evolutionary step** (`offspring > 0`). Parents are drawn from the archive by crowding-distance
   tournaments (every member can be drawn), recombined with simulated binary crossover and perturbed
   with polynomial mutation; the children are evaluated and offered to the archive.

The **crowding distance** of a point is the sum over objectives of the normalised gap between its two
neighbours along that objective, `(f_k[next] - f_k[prev]) / (max f_k - min f_k)`; an objective with
no spread contributes 0, so it is always finite or `+inf` and never negative.

**SBX** creates `c1,2 = ((1 ± beta) p1 + (1 ∓ beta) p2) / 2` with spread factor
`beta = (2u)^(1/(eta_c+1))` for `u <= 1/2` and `(2(1-u))^(-1/(eta_c+1))` otherwise, so
`c1 + c2 = p1 + p2`. **Polynomial mutation** adds `delta (ub - lb)` with
`delta = (2u)^(1/(eta_m+1)) - 1` or `1 - (2(1-u))^(1/(eta_m+1))`, to each gene with probability `1/D`.

Two deliberate changes from Yang's single-objective update: Yang writes the velocity term as
`(x_i - x*) f_i` with no inertia, which pushes bats *away* from the best point (the distance grows
geometrically); this code uses the attracting sign and an inertia `w < 1`.

Quality is measured against a sampled true front `P*`:

$$\mathrm{GD} = \frac{1}{|A|}\sum_{a \in A} \min_{p \in P^*} \lVert a - p\rVert,\qquad
\mathrm{IGD} = \frac{1}{|P^*|}\sum_{p \in P^*} \min_{a \in A} \lVert a - p\rVert$$

GD measures convergence; IGD also penalises gaps in the coverage of the front.

## Install, run, test

Python 3.12 or 3.13:

```sh
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt   # numpy; matplotlib (only for --plot); pytest
.venv/bin/python demo.py --problem zdt1 --seed 1
.venv/bin/python demo.py --problem dtlz2 --objectives 3 --plot /tmp/dtlz2.png
.venv/bin/python -m pytest                  # 37 tests, about 10 s
```

`demo.py` prints the IGD every 50 iterations and a summary (evaluations, archive size and whether it
is mutually non-dominated, GD, IGD, loudness and pulse-rate trend, run time). With `--plot PATH` it
writes one PNG to `PATH`: the final archive against the true front, and IGD per iteration. Nothing
else is written. Options: `--problem {sch,zdt1,zdt2,dtlz2}`, `--n-var` (ZDT, default 30),
`--objectives` (DTLZ2, default 3), `--bats`, `--archive`, `--offspring`, `--iterations`, `--seed`,
`--report-every`.

Example output (`--problem zdt1 --seed 1`, about 1.2 s):

```
problem      ZDT1 (30 variables, 2 objectives)
evaluations  20050
archive      100 points, mutually non-dominated: True
GD           0.00557
IGD          0.00750
```

## Usage

```python
import numpy as np
from mobat import MultiObjectiveBatSearch

def objectives(X):              # X has shape (n, 2); return shape (n, 2)
    x, y = X[:, 0], X[:, 1]
    return np.column_stack([x**2 + y**2, (x - 2)**2 + (y - 1)**2])

opt = MultiObjectiveBatSearch(objectives, lower=[-5, -5], upper=[5, 5], seed=1)
result = opt.run(iterations=100)
print(result.x.shape, result.f.shape)   # (100, 2) (100, 2): Pareto set and front approximations
```

Pass `vectorized=False` if the objective takes one point (a 1-D array) and returns its objective
values. `run(iterations, callback=None)` returns a `BatSearchResult` with the archive (`x`, `f`),
`n_evaluations`, and per-iteration `mean_loudness`, `mean_pulse_rate` and `archive_size`;
`callback(t, optimiser)` is called after every iteration. `problems.py` provides `schaffer()`,
`zdt1(n_var)`, `zdt2(n_var)` and `dtlz2(n_obj)`, each with a vectorised `evaluate`, bounds and a
`reference_front(n)` sampler.

| Parameter | Meaning | Default |
| --- | --- | --- |
| `n_bats` | swarm size | 50 |
| `archive_size` | archive capacity | 100 |
| `f_min`, `f_max` | frequency range | 0, 2 |
| `inertia` | velocity inertia `w` | 0.7 |
| `cooperation` | weight `c` of the ring-neighbour pull (0 disables it) | 0.5 |
| `loudness` | initial loudness `A0` | 1.0 |
| `pulse_rate` | limit `r0` of the pulse rate | 0.5 |
| `alpha` | loudness decay, in (0, 1) | 0.9 |
| `gamma` | pulse-rate growth, > 0 | 0.9 |
| `walk_scale` | random-walk size `s`, as a fraction of the box width | 0.1 |
| `offspring` | children of the evolutionary step per iteration (0 disables it) | 50 |
| `eta_c`, `eta_m` | SBX and polynomial-mutation distribution indices | 20, 20 |
| `vectorized` | objective takes a batch `(n, D)` rather than one point | `True` |
| `seed` | `int`, `numpy.random.Generator` or `None`; one generator drives every draw | `None` |

## Measured results

Defaults, 200 iterations (20,050 evaluations), 1000-point reference fronts, seeds 0-9:

| Problem | IGD median | IGD worst | GD worst | time per run |
| --- | --- | --- | --- | --- |
| ZDT1, 30 variables | 0.0071 | 0.0108 | 0.0097 | 0.7 s |
| ZDT2, 30 variables | 0.0056 | 0.0117 | 0.0112 | 0.7 s |
| DTLZ2, 3 objectives | 0.097 | 0.110 | 0.066 | 1.2 s |
| SCH (Schaffer), 100 iterations | 0.0168 | 0.0169 | 0.0018 | 0.6 s |

The tests assert IGD and GD below 0.02 on ZDT1 and ZDT2 (seeds 0-2), IGD below 0.15 on 3-objective
DTLZ2, and that every archive is mutually non-dominated.

Ablations (ZDT1/ZDT2/DTLZ2-3, IGD median over seeds 0-4, 200 iterations):

| Variant | ZDT1 | ZDT2 | DTLZ2-3 |
| --- | --- | --- | --- |
| defaults | 0.0075 | 0.0054 | 0.095 |
| no cooperation term (`cooperation=0`) | 0.0075 | 0.0047 | 0.097 |
| no evolutionary step (`offspring=0`) | 0.025 | 0.61 (archive collapses to one end of the front) | 0.18 |
| no cooperation and no evolutionary step | 0.028 | 0.041 | 0.14 |
| evolutionary step only (2 bats, 98 children) | 0.40 | 0.0072 | 0.087 |

The bat moves drive convergence on ZDT1, the evolutionary step keeps the front spread (ZDT2) and
does most of the work on DTLZ2. The cooperation term matters little once the evolutionary step is on.

## What is and is not from the paper

Zhang and Hui (2019) build on their cooperative bat algorithm (CBA: the bat algorithm plus a
communication topology through which all bats share information) and extend it to many objectives
with a *balanceable fitness estimation* (BFE) method; the paper also draws on particle swarm and
evolutionary-algorithm techniques and is evaluated on the DTLZ and WFG benchmark suites. This folder
was written from the published description of these ideas, not from the paper's code.

Implemented here:

- Yang's bat dynamics: random frequency, velocity towards a leader, local random walk scaled by the
  mean loudness, loudness `A <- alpha A` and pulse rate `r = r0 (1 - exp(-gamma t))` updated on
  acceptance;
- a communication topology (a fixed ring with a consensus pull), in the spirit of CBA; the paper's
  exact topology and coefficients are not reproduced;
- an external non-dominated archive, leaders drawn from it, and an evolutionary step (SBX and
  polynomial mutation) on the archive.

Not implemented:

- the balanceable fitness estimation: archive truncation and leader selection use the NSGA-II
  crowding distance instead. Crowding distance is known to lose selection pressure beyond three
  objectives, and it does here: on 5-objective DTLZ2 the archive does not converge (GD 1.15, IGD 0.65
  with seed 1). Treat this code as a two- and three-objective optimiser;
- the WFG problems and the paper's statistical comparisons.

## References

- X.-S. Yang, "A new metaheuristic bat-inspired algorithm", in *Nature Inspired Cooperative
  Strategies for Optimization* (NICSO 2010), SCI 284, Springer, 2010, pp. 65-74. arXiv:1004.4170
- X.-S. Yang, "Bat algorithm for multi-objective optimisation", *Int. J. Bio-Inspired Computation*
  3(5), 2011, pp. 267-274. arXiv:1203.6571
- H. Zhang, Q. Hui, "Many objective cooperative bat searching algorithm", *Applied Soft Computing*
  77, 2019, pp. 412-437. doi:10.1016/j.asoc.2019.01.033
- K. Deb, A. Pratap, S. Agarwal, T. Meyarivan, "A fast and elitist multiobjective genetic algorithm:
  NSGA-II", *IEEE Trans. Evolutionary Computation* 6(2), 2002, pp. 182-197 (crowding distance).
- K. Deb, R. B. Agrawal, "Simulated binary crossover for continuous search space", *Complex Systems*
  9, 1995, pp. 115-148; K. Deb, M. Goyal, "A combined genetic adaptive search (GeneAS) for
  engineering design", *Computer Science and Informatics* 26(4), 1996, pp. 30-45 (polynomial
  mutation).
- E. Zitzler, K. Deb, L. Thiele, "Comparison of multiobjective evolutionary algorithms: empirical
  results", *Evolutionary Computation* 8(2), 2000, pp. 173-195 (ZDT problems).
- K. Deb, L. Thiele, M. Laumanns, E. Zitzler, "Scalable multi-objective optimization test problems",
  *Proc. CEC 2002*, pp. 825-830 (DTLZ problems).

## History

Earlier versions of this folder held code adapted from
[ashkanmradi/Many-Objective-Cooperative-Bat-Searching-Algorithm](https://github.com/ashkanmradi/Many-Objective-Cooperative-Bat-Searching-Algorithm),
which has no licence. This implementation was written from scratch (see
[issue #31](https://github.com/ibra-kdbra/Math-Problems/issues/31)) and is released under the
repository's MIT licence.
