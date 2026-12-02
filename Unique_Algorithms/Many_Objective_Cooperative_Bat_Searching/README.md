# Many-Objective Cooperative Bat Searching

A NumPy implementation of a **many-objective bat algorithm**: several cooperating swarms of bats share
an archive of non-dominated solutions, and a *balanceable fitness estimation* (BFE) decides which
archive members are kept and which ones the bats follow. It approximates the Pareto front of problems
with two, three and many (5, 8, ...) objectives. The package contains the ZDT, DTLZ and WFG1-9
benchmark problems, the GD, IGD and hypervolume metrics, best/average-fitness plots, and a script that
compares variants over many seeds with the Wilcoxon rank-sum test.

![Final archive of 5-objective DTLZ2 (parallel coordinates) and IGD per iteration](./images/DTLZ2-5_front.png)

## The algorithm

All objectives are minimised. Point `a` **dominates** `b` when `a` is no worse in every objective and
strictly better in at least one; the **Pareto front** is the set of objective vectors that nothing
dominates. With more than three objectives almost every point of a population is non-dominated, so
dominance alone has no selection pressure and a secondary criterion must provide it.

### Bats

Each bat `i` has a position `x_i`, velocity `v_i`, loudness `A_i` (starts at `A0`) and pulse rate `r_i`
(starts at 0). In iteration `t = 1, 2, ...`, with `b, b' ~ U(0, 1)` and a leader `x*_i` taken from the
archive:

$$f_i = f_{\min} + (f_{\max} - f_{\min})\,b$$

$$v_i \leftarrow w\,v_i + f_i\,(x^*_i - x_i) + c\,b'\Big(\tfrac{x_{i-1} + x_{i+1}}{2} - x_i\Big),
\qquad y_i = x_i + v_i$$

The last term is the cooperation inside a swarm: the bats of a swarm sit on a ring and are pulled
towards the mean of their two neighbours. With probability `1 - r_i` the candidate is instead a local
random walk around the leader whose size follows the swarm's mean loudness:

$$y_i = x^*_i + \varepsilon\,\bar A\,s\,(ub - lb), \qquad \varepsilon \sim U(-1, 1)^D$$

Candidates are clipped to the box and evaluated. Bat `i` moves to `y_i` if `rand < A_i` and its old
position does not dominate `y_i`; on acceptance

$$A_i \leftarrow \alpha A_i, \qquad r_i = r_0\,(1 - e^{-\gamma t}),$$

so loudness falls geometrically and the pulse rate rises towards `r0` (fewer random walks). Yang's
original velocity term `(x_i - x*) f_i` has no inertia and pushes bats *away* from the leader; this code
uses the attracting sign and an inertia `w < 1`.

### Swarms and cooperation

The `n_bats` bats are divided into `n_swarms` swarms (default 4). The cooperation has three parts:

1. **One archive.** Every candidate of every swarm is offered to the same archive.
2. **Regions.** Swarm `s` has a weight direction `w_s` in the positive orthant of the objective space
   (farthest-point sampling over a simplex lattice, starting from the diagonal). Archive members are
   assigned to the swarm whose direction is closest in angle to their normalised objective vector, and
   a swarm picks its leaders (binary tournament on the archive scores) among the members of its own
   region, so the swarms explore different parts of the front at the same time. A swarm whose region is
   empty follows the whole archive.
3. **Migration.** Every `migration_interval` iterations (default 10) the best bat of each swarm
   (smallest sum of normalised objectives) overwrites the worst bat of the next swarm on a ring.

With `n_swarms = 1` a single ring of bats follows the whole archive.

### Balanceable fitness estimation (BFE)

The objective vectors of the archive (plus the new candidates) are normalised with their ideal point
`z*` and nadir point `z^nad`: $g_k = (f_k - z^*_k)/(z^{nad}_k - z^*_k)$. Every solution `i` gets

- a **convergence** value `c_i`, the sum (or the Euclidean norm, `--convergence norm`) of its normalised
  objectives, rescaled to `[0, 1]`; small is good;
- a **diversity** value `a_i`, the smallest *angle* between `g(i)` and `g(j)` over the other solutions,
  divided by the largest such angle in the set; large is good. An angle measures how differently two
  solutions trade the objectives off and does not depend on their distance from the ideal point;

and the estimated fitness (smaller is better) is

$$F_i = (1 - \beta)\,c_i + \beta\,(1 - a_i), \qquad \beta \in [0, 1].$$

The balance `beta` weights diversity against convergence; it moves linearly from `0.02` to `0.2` over the
run (convergence first, spread later; `--balance`). One more ingredient makes the estimate usable at
small `beta`: the convergence of a solution is measured **relative to its niche**, `c_i` minus the best
`c` among the solutions within `niche` (default 4) median nearest-neighbour angles. Without that, the sum
of objectives favours the middle of the front and a small `beta` collapses the archive onto it; with it,
only a solution that a neighbour in a similar direction beats is penalised (`--niche 0` switches this
off). The estimate is used twice:

- **archive truncation**: when more than `archive_size` non-dominated points remain, the point with the
  worst `F` is removed, one at a time, and the diversity values are updated after every removal (the
  point with the best value of each objective is never removed, so the extent of the front is kept);
- **leader selection** and the parents of the evolutionary step: binary tournaments on `-F`.

For up to three objectives the NSGA-II crowding distance is used (`selection=auto`; `--selection bfe`
forces BFE, `--selection crowding` forces crowding):

$$d_i = \sum_k \frac{f_k^{\text{next}} - f_k^{\text{prev}}}{\max f_k - \min f_k},$$

the sum over objectives of the normalised gap between the two neighbours along that objective; the
extreme points have infinite distance.

### Evolutionary step and metrics

Each iteration `offspring` children are created from archive members chosen by tournament: simulated
binary crossover `c1,2 = ((1 ± beta) p1 + (1 ∓ beta) p2) / 2` with spread factor
`beta = (2u)^(1/(eta_c+1))` for `u <= 1/2` and `(2(1-u))^(-1/(eta_c+1))` otherwise, then polynomial
mutation `x + delta (ub - lb)` with `delta = (2u)^(1/(eta_m+1)) - 1` or `1 - (2(1-u))^(1/(eta_m+1))`,
applied to each gene with probability `1/D`. The children join the archive.

Quality is measured against a sample `P*` of the true front:

$$\mathrm{GD} = \frac{1}{|A|}\sum_{a \in A} \min_{p \in P^*} \lVert a - p\rVert,\qquad
\mathrm{IGD} = \frac{1}{|P^*|}\sum_{p \in P^*} \min_{a \in A} \lVert a - p\rVert$$

GD measures convergence; IGD also penalises gaps in the coverage. The **hypervolume** (HV) is the volume
of the region dominated by `A` and bounded by a reference point (1.1 times the nadir point of the front):
exact for up to three objectives, a Monte Carlo estimate beyond. A set of 100 random points of the
5-objective DTLZ2 front has IGD about 0.21, which is the floor for 100 points.

## Problems

| Name | Objectives | Variables | Front |
| --- | --- | --- | --- |
| `Power2_X2` | 1 (`X2`) | 10 | the origin |
| `Power2_X2_reverse` | 2 (`X2`, `X2_reverse`) | 10 | analytic curve |
| `Fitness` | 3 (`X2`, `X2_reverse`, `Fitness`) | 10 | not known |
| `SCH` | 2 | 1 | convex |
| `ZDT1`, `ZDT2`, `ZDT3`, `ZDT4`, `ZDT6` | 2 | 30, 30, 30, 10, 10 | convex, concave, disconnected, convex (multimodal), concave (biased) |
| `DTLZ1`, `DTLZ2`, `DTLZ3`, `DTLZ4` | any (`--objectives`, default 3) | M + 4 (DTLZ1), M + 9 | linear, sphere, sphere (multimodal), sphere (biased) |
| `WFG1` ... `WFG9` | any (`--objectives`, default 3) | 2 (M - 1) + 20 | convex/mixed, convex/disconnected, linear (degenerate), concave (WFG4-9) |

The `Power2` and `Fitness` objectives live in `Objective.py`, the place to add your own: they are
small smooth problems on `[-100, 100]^10` with *named* objectives, so that the best and the average
value of each objective can be plotted over time. `X2 = sum x_i^2`, `X2_reverse = sum (100 - x_i)^2` (the
sphere centred on the opposite corner; the Pareto set is the diagonal and the front
`(n b^2 t^2, n b^2 (1 - t)^2)`), and `Fitness = sum x_i^2 (100 - x_i)^2 / 100^2`. The WFG suite follows
the specification of Huband et al. (2006): the transformations (polynomial, flat, parameter-dependent
bias; linear, deceptive, multimodal shift; weighted-sum and non-separable reduction) and the linear,
convex, concave, mixed and disconnected shapes; `wfg.pareto_optimal_variables` returns decision vectors
on the Pareto set.

## Install, run, test

Python 3.12 or 3.13:

```sh
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt   # numpy; matplotlib (plots); pytest
.venv/bin/python Main.py --problem zdt1 --seed 1
.venv/bin/python Main.py --problem dtlz2 --objectives 5 --iterations 300 --plot out/dtlz2_5.png
.venv/bin/python Main.py --problem wfg4 --objectives 3 --images out/wfg4
.venv/bin/python Main.py --problem Power2_X2_reverse --images images/
.venv/bin/python stats.py --problem dtlz2 --objectives 5 --runs 10 --variants crowding bfe bfe-swarms
.venv/bin/python -m pytest
```

`Main.py` (and `demo.py`, which takes the same options) prints the IGD every 50 iterations and a summary:
evaluations, archive size and whether it is mutually non-dominated, GD, IGD, relative hypervolume
(or the best value of every objective when the front is unknown), loudness and pulse-rate trend, and the
run time. Nothing is written unless `--plot` or `--images` is given; missing folders are created.

| Option | Meaning | Default |
| --- | --- | --- |
| `--problem NAME` | problem, case-insensitive (`--list` shows all) | `zdt1` |
| `--objectives M` | objectives of DTLZ and WFG | 3 |
| `--n-var N` | variables of ZDT and Power2 | the problem's |
| `-k K`, `-l L` | DTLZ: distance variables `k`; WFG: position variables `k` and distance variables `l` | 5 for DTLZ1, 10 for other DTLZ; WFG: `2(M - 1)`, 20 |
| `--bats N`, `--swarms S`, `--archive N` | bats, cooperating swarms, archive capacity | 50, 4, 100 |
| `--selection {auto,crowding,bfe}` | archive truncation and leader scoring | `auto` |
| `--balance B [B_END]` | BFE diversity weight, constant or first and last iteration | `0.02 0.2` |
| `--convergence {sum,norm}`, `--niche N` | BFE convergence measure; niche size (0: global) | `sum`, 4 |
| `--migration-interval N` | iterations between elite exchanges (0: never) | 10 |
| `--offspring N` | children of the evolutionary step (0: off) | 50 |
| `--iterations N`, `--seed N`, `--report-every N` | iterations, seed, IGD report interval (0: never) | 200, 1, 50 |
| `--plot PATH` | final front (scatter in 2-D and 3-D, parallel coordinates beyond) and IGD curve | |
| `--images DIR` | `<problem>_Best.png`, `<problem>_AVG.png` (best and average of every objective over time) and `<problem>_front.png` | |

Exit status 0 on success, 2 for invalid arguments; every numeric option is range-checked.

### Comparing variants

`stats.py` runs variants over several seeds and scores every final archive by IGD, GD and the
relative hypervolume. Each variant is compared with the first one by the Wilcoxon rank-sum test
(`+` significantly better, `-` worse, `=` no difference at the 5 % level); the signed-rank test is
available for paired samples. The tests are implemented here and checked against reference p-values.

```sh
.venv/bin/python stats.py --problem dtlz2 --objectives 5 --runs 10 --variants crowding bfe bfe-swarms
.venv/bin/python stats.py --problem wfg4 --objectives 5 --runs 10 --iterations 300 \
    --variants crowding bfe4:selection=bfe,n_swarms=4,balance=0.1 --csv out/runs.csv --plot out/igd.png
```

Variants are presets (`default`, `crowding`, `bfe`, `bfe-swarms`, `no-evolution`, `no-cooperation`) or
`label:key=value,...` with any numeric or string option of the optimiser (`n_swarms`, `selection`,
`balance`, `niche`, `offspring`, `cooperation`, ...). `--csv` writes one row per run, `--plot` a box plot of
the IGD.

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

```python
from Objective import get_problem
from mobat import MultiObjectiveBatSearch
from pareto import generational_distance, inverted_generational_distance

problem = get_problem("DTLZ2", n_obj=5)           # also "WFG4", "Power2_X2_reverse", ...
opt = MultiObjectiveBatSearch(problem.evaluate, problem.lower, problem.upper, seed=1)
result = opt.run(200)
reference = problem.reference_front(1000)
print(generational_distance(result.f, reference), inverted_generational_distance(result.f, reference))
```

Pass `vectorized=False` if the objective takes one point (a 1-D array) and returns its objective values.
`run(iterations, callback=None)` returns a `BatSearchResult` with the archive (`x`, `f`), `n_evaluations`,
the per-iteration `mean_loudness`, `mean_pulse_rate`, `archive_size`, `best_f` (smallest value of every
objective in the archive) and `mean_f` (mean over the bats), and the `selection` used; `callback(t, optimiser)`
is called after every iteration.

| Parameter | Meaning | Default |
| --- | --- | --- |
| `n_bats`, `n_swarms` | total bats, cooperating swarms | 50, 4 |
| `archive_size` | archive capacity | 100 |
| `selection` | `"auto"` (crowding up to 3 objectives, else BFE), `"crowding"`, `"bfe"` | `"auto"` |
| `balance` | BFE diversity weight `beta`: a number, or (first, last iteration) | `(0.02, 0.2)` |
| `convergence`, `niche` | BFE convergence measure `"sum"`/`"norm"`; niche size | `"sum"`, 4 |
| `migration_interval`, `migration_size` | iterations between elite exchanges; bats exchanged | 10, 1 |
| `f_min`, `f_max` | frequency range | 0, 2 |
| `inertia` | velocity inertia `w` | 0.7 |
| `cooperation` | weight `c` of the ring-neighbour pull (0 disables it) | 0.5 |
| `loudness` | initial loudness `A0` | 1.0 |
| `pulse_rate` | limit `r0` of the pulse rate | 0.5 |
| `alpha`, `gamma` | loudness decay in (0, 1), pulse-rate growth > 0 | 0.9, 0.9 |
| `walk_scale` | random-walk size `s`, as a fraction of the box width | 0.1 |
| `offspring` | children of the evolutionary step per iteration (0 disables it) | 50 |
| `eta_c`, `eta_m` | SBX and polynomial-mutation distribution indices | 20, 20 |
| `vectorized` | objective takes a batch `(n, D)` rather than one point | `True` |
| `seed` | `int`, `numpy.random.Generator` or `None`; one generator drives every draw | `None` |

Sizes are capped (bats, archive, offspring, variables) and bounds must be finite, so a mistyped value
cannot exhaust memory.

## Measured results

Default parameters, 200 iterations (20,050 evaluations), 1000-point reference fronts, seeds 0-9;
median (worst) over the ten runs. "Crowding only" is the single-swarm, crowding-distance-only search
(`--selection crowding --swarms 1`).

| Problem | IGD, crowding only | IGD, default | GD, crowding only | GD, default | time per run |
| --- | --- | --- | --- | --- | --- |
| ZDT1, 30 variables | 0.0071 (0.0108) | 0.0067 (0.0125) | 0.0052 (0.0097) | 0.0047 (0.0104) | 0.74 s / 0.78 s |
| ZDT2, 30 variables | 0.0056 (0.0117) | 0.0052 (0.0062) | 0.0035 (0.0112) | 0.0029 (0.0043) | 0.69 s / 0.73 s |
| DTLZ2, 3 objectives | 0.096 (0.110) | 0.095 (0.101) | 0.051 (0.066) | 0.045 (0.053) | 1.2 s / 1.2 s |
| **DTLZ2, 5 objectives** | **0.649 (0.741)** | **0.273 (0.293)** | **1.153 (1.272)** | **0.131 (0.196)** | 1.6 s / 1.5 s |

Up to three objectives nothing changes (the default uses crowding distance there). On **5-objective
DTLZ2 the archive converges** with BFE: GD 1.15 (crowding only) down to 0.13, IGD 0.65 down to 0.27; a perfectly spread set of
100 points has IGD 0.21, so the coverage is close to the floor. With 300 iterations (`--seed 1`): GD 0.129,
IGD 0.266, relative hypervolume 0.81. The IGD curve of that run is the right panel of the figure at the top.

`stats.py`, 6 runs of 200 iterations (seeds 0-5), mean +- standard deviation, `+` = significantly better
than the first row (Wilcoxon rank-sum, 5 %):

| Problem | Variant | IGD | GD | relative HV |
| --- | --- | --- | --- | --- |
| DTLZ2, 5 objectives | crowding, 1 swarm | 0.655 +- 0.036 | 1.193 +- 0.065 | 0.086 |
| | BFE, 1 swarm | 0.287 +- 0.012 `+` | 0.183 +- 0.026 `+` | 0.760 `+` |
| | BFE, 4 swarms (default) | 0.272 +- 0.008 `+` | 0.141 +- 0.027 `+` | 0.777 `+` |
| DTLZ2, 8 objectives | crowding, 1 swarm | 1.288 +- 0.148 | 1.809 +- 0.023 | 0.004 |
| | BFE, 1 swarm | 0.511 +- 0.016 `+` | 0.419 +- 0.064 `+` | 0.651 `+` |
| | BFE, 4 swarms (default) | 0.488 +- 0.018 `+` | 0.370 +- 0.046 `+` | 0.687 `+` |
| WFG4, 5 objectives | crowding, 1 swarm | 1.830 +- 0.041 | 1.347 +- 0.034 | 0.401 |
| | BFE, 1 swarm | 1.475 +- 0.024 `+` | 0.839 +- 0.052 `+` | 0.607 `+` |
| | BFE, 4 swarms (default) | 1.466 +- 0.031 `+` | 0.817 +- 0.046 `+` | 0.632 `+` |
| ZDT1 | crowding, 1 swarm | 0.0101 +- 0.0056 | 0.0085 +- 0.0063 | 0.981 |
| | crowding, 4 swarms | 0.0069 +- 0.0010 `=` | 0.0049 +- 0.0011 `=` | 0.987 `=` |
| | BFE, 4 swarms | 0.0113 +- 0.0017 `=` | 0.0009 +- 0.0003 `+` | 0.982 `=` |

Ablations on 5-objective DTLZ2 (same protocol, baseline: the default):

| Variant | IGD | GD | relative HV |
| --- | --- | --- | --- |
| default (BFE, 4 swarms) | 0.272 | 0.141 | 0.777 |
| no evolutionary step (`offspring=0`) | 0.325 `-` | 0.296 `-` | 0.596 `-` |
| no ring pull and no migration (`cooperation=0`, `migration_interval=0`) | 0.273 `=` | 0.140 `=` | 0.787 `=` |
| no niche (`niche=0`, convergence measured globally) | 1.013 `-` | 0.044 `+` | 0.128 `-` |

The evolutionary step does much of the work, the regions of the swarms add a little on top of BFE, and
the ring pull and the migration make no measurable difference on this problem. Without the niche the sum
of objectives favours the middle of the front: the archive converges (low GD) but collapses onto the
centre (IGD 1.0), which is why the convergence is measured relative to the niche.

Speed: truncating 250 five-objective points to 100 takes 0.009 s with the incremental update of the
nearest-neighbour angles, 0.092 s when every removal recomputes the fitness from scratch. A 200-iteration
run costs about as much as before (the table above), since the objective evaluations dominate.

## Code layout

| File | Contents |
| --- | --- |
| `Main.py`, `demo.py`, `cli.py` | command line (`Main.py` and `demo.py` take the same options) |
| `mobat.py` | `MultiObjectiveBatSearch`: the optimiser that ties the parts together |
| `Bat.py` | bat state and the echolocation moves (vectorised over all bats) |
| `Swarm.py` | swarms: membership, rings, regions, leader selection, migration |
| `EA.py` | SBX, polynomial mutation, tournaments, children |
| `bfe.py` | balanceable fitness estimation: normalisation, convergence, angles, fitness, truncation |
| `pareto.py` | dominance, crowding distance, archive, GD, IGD, hypervolume |
| `Objective.py` | `Power2_X2`, `Power2_X2_reverse`, `Fitness` and the registry of all problems |
| `problems.py`, `wfg.py` | SCH, ZDT, DTLZ; WFG1-9 |
| `plotting.py` | best/average plots, fronts, IGD curve (matplotlib, imported only when plotting) |
| `stats.py` | variant comparison, Wilcoxon rank-sum and signed-rank tests |
| `tests/` | pytest suite |

Static checks: `ruff check .` (rules in `ruff.toml`) and `mypy` (`mypy.ini`) pass.

## What is and is not from the papers

Zhang and Hui (2019) build on a cooperative bat algorithm (a communication topology through which all bats
share information) and extend it to many objectives with a *balanceable fitness estimation* that they
take over from Lin et al. (2018), whose particle swarm optimiser uses it to keep selection pressure in
many-objective problems; both papers evaluate on the DTLZ and WFG suites. This folder was written from
the published descriptions of these ideas, not from the authors' code.

Implemented: Yang's bat dynamics (random frequency, velocity towards a leader, local random walk
scaled by the mean loudness, loudness and pulse-rate update on acceptance); cooperating swarms with ring
topologies, regions, a shared archive and migration; the BFE idea of estimating fitness from a
convergence and a diversity part with an adjustable balance, used for archive truncation and for leader
selection; an evolutionary step on the archive; the WFG and DTLZ suites. The exact form of the estimate
differs from the papers: here the diversity part is the smallest angle to another solution, the
convergence part is the sum (or norm) of the normalised objectives taken relative to the niche, and the
balance is a linear schedule; the papers' exact formulas and coefficients are not reproduced. The
statistical comparisons of the papers are replaced by `stats.py`.

## References

- X.-S. Yang, "A new metaheuristic bat-inspired algorithm", in *Nature Inspired Cooperative
  Strategies for Optimization* (NICSO 2010), SCI 284, Springer, 2010, pp. 65-74. arXiv:1004.4170
- X.-S. Yang, "Bat algorithm for multi-objective optimisation", *Int. J. Bio-Inspired Computation*
  3(5), 2011, pp. 267-274. arXiv:1203.6571
- H. Zhang, Q. Hui, "Many objective cooperative bat searching algorithm", *Applied Soft Computing*
  77, 2019, pp. 412-437. doi:10.1016/j.asoc.2019.01.033
- Q. Lin, S. Liu, Q. Zhu, C. Tang, R. Song, J. Chen, C. A. Coello Coello, K.-C. Wong, J. Zhang, "Particle
  swarm optimization with a balanceable fitness estimation for many-objective optimization problems",
  *IEEE Trans. Evolutionary Computation* 22(1), 2018, pp. 32-46. doi:10.1109/TEVC.2016.2631279
- M. Li, S. Yang, X. Liu, "Shift-based density estimation for Pareto-based algorithms in many-objective
  optimization", *IEEE Trans. Evolutionary Computation* 18(3), 2014, pp. 348-365.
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
- S. Huband, P. Hingston, L. Barone, L. While, "A review of multiobjective test problems and a scalable
  test problem toolkit", *IEEE Trans. Evolutionary Computation* 10(5), 2006, pp. 477-506 (WFG problems).
- F. Wilcoxon, "Individual comparisons by ranking methods", *Biometrics Bulletin* 1(6), 1945, pp. 80-83;
  H. B. Mann, D. R. Whitney, *Annals of Mathematical Statistics* 18(1), 1947, pp. 50-60.
