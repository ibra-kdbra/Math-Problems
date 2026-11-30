# Path planning: Bi-RRT and artificial potential fields

Two classic planners for a point robot in a rectangular 2-D world with circular
obstacles:

- **Bi-RRT**: bidirectional rapidly-exploring random trees in the RRT-Connect style.
  Sampling-based, probabilistically complete, randomised (reproducible with a seed).
- **APF**: an artificial potential field. The goal attracts, obstacles repel, and the
  robot descends the total potential on a grid or in continuous space. Deterministic
  and fast, but it can get stuck in local minima; the planner detects that and says so.

Both come as a small library (`pathplan/`), a command-line tool each (`bi_rrt.py`,
`pf.py`) and a Streamlit app (`app.py`).

![Bi-RRT on the default scenario](./images/bi_rrt.png)

## Files

| Path | Contents |
| --- | --- |
| `pathplan/geometry.py` | `World`, `Circle`, exact segment-vs-disc collision tests |
| `pathplan/birrt.py` | `plan_birrt`: RRT-Connect, path extraction, shortcut smoothing |
| `pathplan/apf.py` | `PotentialField`, `plan_apf`, grid and continuous descent |
| `pathplan/scenarios.py` | the ready-made worlds `scattered`, `gap` and `cup` |
| `pathplan/plotting.py` | Matplotlib figures (no pyplot state, never writes files) |
| `bi_rrt.py`, `pf.py` | command-line tools |
| `app.py` | Streamlit front end |
| `tests/` | pytest suite |

## The mathematics

### World and collisions

The world is the closed rectangle $[x_{min}, x_{max}] \times [y_{min}, y_{max}]$; obstacle
$i$ is the closed disc with centre $c_i$ and radius $r_i$. A path is a polyline, so the
basic test is segment against disc. With $s(t) = p + t\,(q - p)$, $t \in [0, 1]$, the point
of the segment nearest to $c$ has

$$t^\ast = \operatorname{clamp}\left(\frac{(c - p)\cdot(q - p)}{\lVert q - p\rVert^2},\ 0,\ 1\right),$$

and the segment hits the disc exactly when $\lVert c - s(t^\ast)\rVert \le r$. The clamp is
what separates a segment test from an infinite-line test: a short edge whose extension
crosses a disc is still free. Touching the rim counts as a collision. Because the
rectangle is convex, a segment with both end points inside it stays inside.

### Bidirectional RRT (RRT-Connect)

Two trees grow, $T_a$ rooted at the start and $T_b$ at the goal. Each iteration:

1. Sample $q_{rand}$ uniformly from the world, or, with probability `goal_bias`, take the
   root of the other tree.
2. **EXTEND** $T_a$: find the nearest node $q_{near}$, and step towards $q_{rand}$ by at
   most the step size $\alpha$:
   $\theta = \operatorname{atan2}(y_{rand} - y_{near},\ x_{rand} - x_{near})$,
   $q_{new} = q_{near} + \alpha\,(\cos\theta, \sin\theta)$ (or $q_{rand}$ itself if it is
   closer than $\alpha$). The edge is added only if the segment is collision-free.
3. If a node was added, **CONNECT** $T_b$ to $q_{new}$: repeat EXTEND towards $q_{new}$
   until blocked or until $q_{new}$ is reached. Reaching it joins the trees through
   collision-free edges.
4. Swap the roles of the trees.

When the trees meet, the path is the parent chain from the start to the meeting node
followed by the chain from the meeting node to the goal. Optional greedy shortcut
smoothing then jumps from each kept vertex to the farthest later vertex that is visible
along a free segment; the result is never longer and is still collision-free. If no
connection happens within `max_iter` iterations the planner returns `success=False`
together with both trees, so the attempt can still be drawn.

RRT-Connect is probabilistically complete (the chance of finding an existing path tends
to 1 as the number of iterations grows), but its paths are not optimal.

### Artificial potential field

The robot descends $U(q) = U_{att}(q) + \sum_i U_{rep,i}(q)$. With
$\rho = \lVert q - q_{goal}\rVert$ the attractive part is one of

| Shape | $U_{att}$ | $\nabla U_{att}$ |
| --- | --- | --- |
| conical | $k_{att}\,\rho$ | $k_{att}\,(q - q_{goal})/\rho$ |
| paraboloid | $\tfrac12 k_{att}\,\rho^2$ | $k_{att}\,(q - q_{goal})$ |
| combined | $\tfrac12 k_{att}\rho^2$ if $\rho \le d^\ast$, else $k_{att} d^\ast \rho - \tfrac12 k_{att} {d^\ast}^2$ | quadratic inside, conical outside |

For obstacle $i$ let $s_i = \lVert q - c_i\rVert - r_i$ be the distance to its surface and
$\rho_0$ the influence radius. The repulsive potential (Khatib 1986) is

$$U_{rep,i}(q) = \begin{cases} \tfrac12 k_{rep}\left(\dfrac{1}{s_i} - \dfrac{1}{\rho_0}\right)^2 & 0 < s_i \le \rho_0 \\ 0 & s_i > \rho_0 \\ +\infty & s_i \le 0 \end{cases}
\qquad
\nabla U_{rep,i} = k_{rep}\left(\frac{1}{\rho_0} - \frac{1}{s_i}\right)\frac{1}{s_i^2}\,\frac{q - c_i}{\lVert q - c_i\rVert}.$$

The world boundary is a hard limit, not a source of repulsion. Two descent schemes are
available:

- **grid** (default): the world is sampled at nodes $x_i = x_{min} + i h$,
  $y_j = y_{min} + j h$. Start and goal are mapped to their nearest nodes with
  $i = \operatorname{round}((x - x_{min})/h)$, and back with $x = x_{min} + i h$, so the
  path is always reported in world coordinates. From the current node the robot moves to
  the 8-neighbour (all eight directions) with the lowest potential, provided that it is
  lower than the current one and the move is collision-free.
- **continuous**: normalised gradient steps
  $q_{k+1} = q_k - \alpha_k\,\nabla U(q_k)/\lVert\nabla U(q_k)\rVert$, starting with
  $\alpha_k = \alpha$ and halving it until the step is collision-free and lowers $U$.

In both schemes every move strictly lowers $U$, so the robot can never cycle. It stops when

- **reached**: the goal (node) is one move away along a free segment; the robot steps onto
  it;
- **local minimum**: no neighbour is lower (grid), or no step down to $\alpha/256$ lowers
  $U$, the gradient vanishes, or the robot covered less than one step of net distance in
  25 moves (continuous); the report gives the position and the remaining distance;
- **max steps**: the move limit was hit.

![APF in a cup-shaped trap](./images/apf_trap.png)

The trap above is the textbook failure of potential fields: in front of a concave
obstacle the attraction and repulsion cancel and the gradient vanishes. Bi-RRT solves
the same scenario (`python3 bi_rrt.py --scenario cup`).

## Install

Python 3.12 or 3.13:

```bash
python3 -m venv .venv
. .venv/bin/activate
python3 -m pip install -r requirements.txt        # numpy, matplotlib, streamlit
python3 -m pip install -r requirements-dev.txt    # adds pytest
```

## Run

### Command line

Both tools print a one-line report and exit with status 0 on success, 1 when no path was
found (or the robot got stuck) and 2 for invalid arguments. They write a plot only when
asked with `--save PATH` (relative paths are relative to the current directory; missing
folders are created). Without `--save` they open a window, or just print a note on a
headless machine.

```bash
python3 bi_rrt.py                                  # default scenario, fresh random seed
python3 bi_rrt.py -i 500 --seed 7 --save out/bi_rrt.png
python3 bi_rrt.py --scenario cup --seed 3 --save cup.svg

python3 pf.py                                      # grid descent, conical, grid size 0.5
python3 pf.py -g 1.0 -f paraboloid --save out/apf.png
python3 pf.py -m continuous --step 0.2 -f combined --switch 4
python3 pf.py --scenario cup                       # reports the local minimum
python3 pf.py --size 20 10 --obstacles "10,5,2;15,8,1" --start 1 5 --goal 19 5.5
```

<details>
<summary><code>bi_rrt.py -h</code></summary>

```
usage: bi_rrt.py [-h] [-i ITER] [-s STEP] [-b GOAL_BIAS] [--seed SEED] [--no-smooth]
                 [--scenario {cup,gap,scattered}] [--size W H] [--obstacles SPEC] [--start X Y]
                 [--goal X Y] [--save PATH] [--dpi DPI] [--show]

options:
  -i, --iter ITER       maximum number of iterations; default=1000
  -s, --step STEP       tree step size (longest new edge); default=1.0
  -b, --goal-bias GOAL_BIAS
                        probability of sampling the other tree's root; default=0.05
  --seed SEED           random seed for a reproducible run; default: a fresh seed, printed
  --no-smooth           skip shortcut smoothing of the path
```
</details>

<details>
<summary><code>pf.py -h</code></summary>

```
usage: pf.py [-h] [-m {grid,continuous}] [-g GRID] [--step STEP]
             [-f {conical,paraboloid,combined}] [-a ATTRACTIVE] [-r REPULSIVE] [-q INFLUENCE]
             [--switch SWITCH] [-n MAX_STEPS] [--scenario {cup,gap,scattered}] [--size W H]
             [--obstacles SPEC] [--start X Y] [--goal X Y] [--save PATH] [--dpi DPI] [--show]

options:
  -m, --mode {grid,continuous}
                        descend on a grid of nodes or in continuous space; default=grid
  -g, --grid GRID       grid spacing in world units (grid mode); default=0.5
  --step STEP           step length in world units (continuous mode); default=0.25
  -f, --function {conical,paraboloid,combined}
                        attractive potential shape (c and p are accepted for conical and
                        paraboloid); default=conical
  -a, --attractive ATTRACTIVE
                        attractive gain k_att; default=1
  -r, --repulsive REPULSIVE
                        repulsive gain k_rep; default=10
  -q, --influence INFLUENCE
                        influence radius rho_0, measured from an obstacle's surface; default=2
  --switch SWITCH       distance d* where the combined shape turns from quadratic to conical;
                        default=5
  -n, --max-steps MAX_STEPS
                        stop after this many moves; default=1000
```
</details>

Shared options of both tools:

| Option | Meaning |
| --- | --- |
| `--scenario {scattered,gap,cup}` | ready-made world, start and goal (default `scattered`, a 30 x 30 world with seven discs) |
| `--size W H` | use the world $[0, W] \times [0, H]$ |
| `--obstacles SPEC` | discs as `"x,y,r;x,y,r;..."`, or `none` |
| `--start X Y`, `--goal X Y` | end points; they must be free points of the world |
| `--save PATH`, `--dpi DPI`, `--show` | write the plot (format from the extension), its resolution, also open a window |

![APF on the default scenario](./images/apf.png)

### Streamlit app

```bash
streamlit run app.py
```

The sidebar selects the planner and the scenario. The obstacle list (one `x, y, r` per
line), start and goal can be edited, and every planner parameter above has a control;
any change replans immediately. When Bi-RRT finds no path (for example with 0 iterations)
the trees are drawn and a warning is shown; an APF run that gets stuck is reported the
same way. The app never writes files; the plot has a download button instead.

### Library

```python
from pathplan import SCENARIOS, plan_apf, plan_birrt

sc = SCENARIOS["scattered"]
rrt = plan_birrt(sc.world, sc.start, sc.goal, step=1.0, max_iter=1000, seed=1)
apf = plan_apf(sc.world, sc.start, sc.goal, shape="paraboloid", mode="grid", grid_size=0.5)
print(rrt.success, rrt.path.shape, apf.status, apf.message)
```

## Test

```bash
python3 -m pytest          # from this folder; headless, about 20 s
```

The suite checks:

- the segment-disc distance against hand-computed cases (tangent, end point on the rim,
  foot of the perpendicular outside the segment, vertical segments) and against dense
  sampling of 400 random segments;
- Bi-RRT on all scenarios and several seeds: path starts at the start and ends at the
  goal, every path edge and every tree edge is collision-free, tree edges are at most one
  step long, smoothing never lengthens the path, equal seeds give identical trees and
  paths, 0 iterations and an enclosed goal end with "no path" (and still plot);
  `steer` handles every direction including $dx = 0$;
- APF potentials against their formulas and the analytic gradient against finite
  differences; grid-to-world mapping for grid sizes 0.5, 1 and 2; that all three shapes
  reach the goal collision-free with strictly decreasing potential, also when the goal
  needs moves in $-x$ and $-y$; that the cup trap ends as a local minimum and the move
  cap as `max_steps`; that grid size and shape change the result;
- both command-line tools run from another directory, write only where `--save` points,
  reject bad arguments with exit status 2, and leave the project folder untouched;
- the Streamlit app through `streamlit.testing` (skipped if Streamlit is not installed):
  0 iterations gives a warning rather than an error, and the shape and grid controls
  reach the planner.

## References

- J. J. Kuffner and S. M. LaValle, "RRT-Connect: An efficient approach to single-query
  path planning", *Proc. IEEE International Conference on Robotics and Automation*, 2000,
  pp. 995-1001.
- S. M. LaValle, "Rapidly-exploring random trees: A new tool for path planning",
  TR 98-11, Computer Science Department, Iowa State University, 1998.
- O. Khatib, "Real-time obstacle avoidance for manipulators and mobile robots",
  *The International Journal of Robotics Research* 5(1), 1986, pp. 90-98.
- H. Choset, K. M. Lynch, S. Hutchinson, G. Kantor, W. Burgard, L. E. Kavraki and
  S. Thrun, *Principles of Robot Motion*, MIT Press, 2005, chapters 4 and 7.

## History

Earlier versions of this folder held code adapted from
<https://github.com/siddharth17196/path-planning-algorithms>, which has no licence. This
implementation was written from scratch (see issue #33) and is released under the
repository's MIT licence.
