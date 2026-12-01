# Lorenz Attractor

![The Lorenz attractor drawn as points, preset 1](screenshots/screenshot1.png)

An animated 3D view of the Lorenz system, the classic example of deterministic chaos and of
sensitive dependence on initial conditions (the "butterfly effect"). The program integrates the
equations with one of six explicit Runge-Kutta methods, stores the trajectory in an OpenGL vertex
buffer and draws it with fixed-function OpenGL and GLUT. Parameters, integrator, step size, the
drawing style and the animation are all controlled from the keyboard.

| File | Contents |
|---|---|
| [`lorenz.hpp`](lorenz.hpp), [`lorenz.cpp`](lorenz.cpp) | the vector field, the integrators and trajectory sampling (no OpenGL) |
| [`viewer.cpp`](viewer.cpp) | the GLUT program `lorenz`: rendering, animation, keys, command line |
| [`tests/lorenz_test.cpp`](tests/lorenz_test.cpp) | numerical tests, run by `make test` |

## The mathematics

### The system

$$
\frac{dx}{dt} = \sigma (y - x), \qquad
\frac{dy}{dt} = x (\rho - z) - y, \qquad
\frac{dz}{dt} = x y - \beta z .
$$

Edward Lorenz derived these equations in 1963 from a model of convection in a fluid layer heated
from below. The program starts with his parameters $\sigma = 10$, $\rho = 28$, $\beta = 8/3$.

* **Equilibria.** The origin, and for $\rho > 1$ the two points
  $C_\pm = \big(\pm\sqrt{\beta(\rho-1)},\, \pm\sqrt{\beta(\rho-1)},\, \rho - 1\big)$, the centres of
  the two "wings" (drawn as small white dots). For the classic parameters all three are unstable.
* **Volume contraction.** The divergence of the vector field is
  $\partial_x \dot x + \partial_y \dot y + \partial_z \dot z = -(\sigma + 1 + \beta) \approx -13.7$
  everywhere, so every volume of initial conditions shrinks like $e^{-13.7\,t}$: trajectories
  collapse onto a set of zero volume, the strange attractor.
* **Symmetry.** $(x, y, z) \mapsto (-x, -y, z)$ maps solutions to solutions, which is why the two
  wings are mirror images.
* **Chaos.** Nearby trajectories separate like $e^{\lambda t}$ with largest Lyapunov exponent
  $\lambda \approx 0.906$: an initial error of $10^{-8}$ reaches the size of the attractor after
  about 25 time units. Presets 4 and 5 start 0.1 apart and show this directly.

### Integrators

A step of size $h$ maps $\mathbf y_n$ to $\mathbf y_{n+1}$ with slopes $\mathbf k_i = f(\cdot)$:

| Name in the program | Method | Step | Order |
|---|---|---|---|
| `Euler` | forward Euler | $\mathbf y + h\mathbf k_1$ | 1 |
| `EulerMod` | Heun (modified Euler): average of the slopes at both ends | $\mathbf k_2 = f(\mathbf y + h\mathbf k_1)$, $\mathbf y + \tfrac h2(\mathbf k_1 + \mathbf k_2)$ | 2 |
| `RungeKutta2` | explicit midpoint rule | $\mathbf k_2 = f(\mathbf y + \tfrac h2\mathbf k_1)$, $\mathbf y + h\mathbf k_2$ | 2 |
| `RungeKutta3` (default) | Kutta's third-order rule | $\mathbf k_3 = f(\mathbf y - h\mathbf k_1 + 2h\mathbf k_2)$, $\mathbf y + \tfrac h6(\mathbf k_1 + 4\mathbf k_2 + \mathbf k_3)$ | 3 |
| `RungeKutta4` | classical Runge-Kutta | $\mathbf y + \tfrac h6(\mathbf k_1 + 2\mathbf k_2 + 2\mathbf k_3 + \mathbf k_4)$ | 4 |
| `RKF45` | adaptive Runge-Kutta-Fehlberg 4(5) | see below | 4 |

where $\mathbf k_1 = f(\mathbf y)$ and, for the classical method,
$\mathbf k_2 = f(\mathbf y + \tfrac h2 \mathbf k_1)$, $\mathbf k_3 = f(\mathbf y + \tfrac h2 \mathbf k_2)$,
$\mathbf k_4 = f(\mathbf y + h \mathbf k_3)$. A method of order $p$ has global error proportional to
$h^p$: halving the step divides the error by $2^p$.

**RKF45** evaluates six slopes and combines them into a fourth-order and a fifth-order solution.
Their difference estimates the local error $e$ of the fourth-order solution, which is the one
kept. Each output step of size `dt` is covered by as many substeps as needed to keep
$|e_i| \le 10^{-9}\,(1 + |y_i|)$ in every component; after each attempt the substep is multiplied
by $0.9\,(\text{tolerance}/|e|)^{1/5}$, limited to $[0.2, 5]$, and a rejected substep is retried
with the smaller size.

### Sampling

The trajectory holds `points` points starting at the initial point, with `skip + 1` integration
steps of size `dt` between consecutive points, so it covers $T = (\text{points} - 1)(\text{skip} + 1)\,dt$
time units (shown as `T` in the status line). It is coloured from blue at the start to red at the
end. If an integration blows up (for example Euler with a large `dt`) the trajectory is cut at
the first non-finite point and the status line says "diverged".

## Build

Needs a C++17 compiler, make, OpenGL and GLUT (and the GLU headers that GLUT includes).

* Debian/Ubuntu: `sudo apt-get install g++ make freeglut3-dev libglu1-mesa-dev`
* macOS: the Xcode command line tools (OpenGL and GLUT frameworks)

```bash
make            # builds ./lorenz
make test       # numerical tests of the integrators (no display needed)
make sanitize   # the tests under AddressSanitizer and UndefinedBehaviorSanitizer
make clean
```

## Run

```bash
./lorenz                                   # preset 1
./lorenz --preset 4 --view both            # trajectory and x/y/z graphs side by side
./lorenz --method RKF45 --rho 99.96        # rho = 99.96: the path settles on a periodic orbit
./lorenz --preset 3 --snapshot out.ppm     # render once to a PPM image and exit
```

| Option | Meaning |
|---|---|
| `--preset N` | start from preset 1 to 5 (default 1); the other options override it |
| `--method NAME` | `Euler`, `EulerMod`, `RungeKutta2`, `RungeKutta3`, `RungeKutta4` or `RKF45` (any case) |
| `--sigma S`, `--rho R`, `--beta B` | parameters |
| `--start X,Y,Z` | initial point |
| `--dt H`, `--skip K`, `--points N` | step size ($10^{-6}$ to 0.1), skipped steps (0 to 10), points (2 to 1 000 000) |
| `--view 3d\|graphs\|both` | what to show |
| `--yaw DEG`, `--pitch DEG`, `--spin DEG` | view angles and auto-rotation per frame (yaw 0, pitch 0 looks along the $y$ axis) |
| `--size WxH` | window size (default 1024x768) |
| `--snapshot FILE` | draw the whole trajectory once, write the window to a binary PPM file and exit |

The two status lines at the bottom show the frame rate, the integrator, the number of points,
skip, `dt`, the integrated time `T`, whether the animation is playing, VBO or immediate-mode
drawing, then $\sigma$, $\rho$, $\beta$, the initial point, the draw and animation modes and the
opacity.

## Keys

| Key | Action |
|---|---|
| Space | play / pause the animation |
| Esc | quit |
| Mouse drag | rotate; the wheel zooms |
| `1` - `5` | presets (below) |
| `+` / `-` | zoom in / out |
| `a` / `z` | $\sigma$ × 1.2 / ÷ 1.2 |
| `s` / `x` | $\beta$ × 1.2 / ÷ 1.2 |
| `d` / `c` | $\rho$ × 1.2 / ÷ 1.2 |
| `f` / `v` | `dt` × 2 / ÷ 2 |
| `g` / `b` | points × 2 (at most 1 000 000) / ÷ 2 (at least 100) |
| `h` / `n` | skip × 2 (at most 10) / ÷ 2 |
| `i` | next integrator: Euler, EulerMod, RungeKutta2, RungeKutta3, RungeKutta4, RKF45 |
| `r` / `t` | animation slower / faster (points added per frame − 1 / + 1) |
| `y` | restart the animation |
| `u` | animation mode: full graph (a white dot runs along it while playing), start to current point, moving trail of 1 000 points |
| `o` | draw mode: triangle strip, points, line strip, lines (pairs of points) |
| `p` | view: 3D figure, x/y/z graphs over time, both |
| `k` / `l` | auto-rotation faster / slower (negative reverses it) |
| `,` / `.` | opacity − 0.1 / + 0.1 |
| `m` | toggle immediate-mode drawing (the same picture with `glBegin`/`glEnd` instead of a vertex buffer) |
| `?` | show / hide the key list in the window |

Changing a parameter, `dt`, the points, skip or the integrator recomputes the whole trajectory.

### Presets

All presets set $\sigma = 10$, $\rho = 28$, $\beta = 8/3$ and keep the current integrator.

| Key | Initial point | `dt` | skip | points | Draw mode | Animation |
|---|---|---|---|---|---|---|
| `1` | (1, −2, 1) | 0.001 | 1 | 50 000 | points | full graph |
| `2` | (5, −30, 5) | 0.001 | 2 | 50 000 | points, opacity 0.2 | full graph |
| `3` | (0, 10, 0) | 0.005 | 4 | 100 000 | triangle strip, opacity 0.08 | start to current, playing |
| `4` | (5, −30, 5) | 0.001 | 1 | 100 000 | line strip | start to current, playing |
| `5` | (5.1, −29.9, 5.1) | 0.001 | 1 | 100 000 | line strip | moving trail, playing |

Presets 4 and 5 differ only by 0.1 in each coordinate of the initial point: switch between them
to watch the two trajectories agree at first and then go separate ways.

## Tests

`make test` builds `tests/lorenz_test` (it does not need a display) and checks:

* the vector field vanishes at the three equilibria and has divergence $-(\sigma + 1 + \beta)$;
* on the $z$ axis, where the system reduces to $\dot z = -\beta z$, one step of each fixed-step
  method multiplies $z$ by exactly the Taylor polynomial of $e^{-\beta h}$ of the method's order,
  and RKF45 follows $z_0 e^{-\beta t}$ to $10^{-8}$;
* the observed order of accuracy of each method (errors at $h$ and $h/2$ against a fine
  reference), and the RKF45 error at tolerance $10^{-9}$;
* exact mirror symmetry of trajectories under $(x, y, z) \mapsto (-x, -y, z)$ for every method;
* trajectory sampling (`skip`, number of points, duration) and that a long run stays bounded;
* the largest Lyapunov exponent, estimated with Benettin's renormalisation method, is about 0.906;
* integrator names, cycling order and name parsing.

## Screenshots

| | |
|---|---|
| ![Preset 3 drawn as a translucent triangle strip](screenshots/screenshot2.png) | ![Preset 4 with the x, y and z graphs](screenshots/screenshot3.png) |
| Preset 3: triangle strip, opacity 0.08 | Preset 4 with the x/y/z graphs (`--view both`) |
| ![Preset 2 seen from another side](screenshots/screenshot4.png) | |
| Preset 2 with RKF45, yaw −60° | |
