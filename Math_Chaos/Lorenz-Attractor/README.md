# Animated 3D Simulation of Lorenz Attractor (Mathematical Butterfly Effect / Chaos Theory)

## What does it mean?

The Lorenz attractor is a set of three differential equations that define a path in three-dimensional space:

$$
\frac{dx}{dt} = \sigma (y - x), \qquad
\frac{dy}{dt} = x (\rho - z) - y, \qquad
\frac{dz}{dt} = x y - \beta z
$$

Given a 3D point in space (x,y,z) at time t0, you can calculate the next point t1 by using a numerical iterative method (such as Runge-Kutta). If you apply this again and again you can generate a set of points that can be rendered and animated.

So what about it? This path has a "butterfly" shape and exhibits chaotic properties: a small change in the initial point can lead to completely different (and apparently random) paths.

The program uses the classic parameters sigma = 10, rho = 28 (`r` in the code), beta = 8/3 (`b`), integrates
`points` steps of size `dt` (keeping every `skip + 1`-th step) and colours the path from blue to red along time.
Six integrators can be selected: Euler, EulerMod (midpoint), RungeKutta2, RungeKutta3 (the default),
RungeKutta4 and RKF45 (adaptive Runge-Kutta-Fehlberg 4(5) with tolerance 1e-9); `make test` checks their
order of accuracy.

## Origin

Based on [lorenz](https://github.com/MarioAriasGa/lorenz) by Mario Arias (released under the WTFPL, version 2).
This copy fixes the Runge-Kutta stages and the adaptive RKF45 step, adds `make test`, and fixes the
timer, the FPS counter and the immediate-mode renderer.

## Dependencies

Under OSX, having Xcode installed.

Under Linux: `sudo apt-get install g++ make freeglut3-dev libglu1-mesa-dev`

## Compiling

`$ make`

`$ make test` runs the numerical tests of the integrators (no display needed).

## Running

`$ ./lorenz`

The status line at the bottom shows the FPS, the solver, the number of points, skip, dt, the integrated time T,
sigma, b, r, the initial point and whether the animation is running.

## Usage

| Key | Action |
|---|---|
| Space | Play / pause |
| Esc | Exit |
| Mouse drag | Rotate |
| `1` - `5` | Presets (see below) |
| `+` / `-` | Zoom in / out |
| `a` / `z` | sigma × 1.2 / ÷ 1.2 |
| `s` / `x` | b (beta) × 1.2 / ÷ 1.2 |
| `d` / `c` | r (rho) × 1.2 / ÷ 1.2 |
| `f` / `v` | dt × 2 / ÷ 2 |
| `g` / `b` | Number of points × 2 (at most 1 000 000) / ÷ 2 |
| `h` / `n` | Skip × 2 (at most 10) / ÷ 2 |
| `i` | Next integrator (Euler, EulerMod, RungeKutta2, RungeKutta3, RungeKutta4, RKF45) |
| `r` / `t` | Animation slower / faster (points added per tick − 1 / + 1) |
| `y` | Restart the animation |
| `u` | Animation mode: full graph, start to current point, moving trail |
| `o` | Draw mode: triangle strip, points, line strip, lines |
| `p` | Cycle views: 3D figure, x/y/z projection graphs, both |
| `k` / `l` | Auto-rotation faster / slower |
| `,` / `.` | Opacity − 0.1 / + 0.1 |
| `m` | Toggle immediate-mode rendering (same picture, drawn with glBegin/glEnd instead of a VBO) |

Changing a parameter recomputes the whole trajectory.

### Presets

All presets use sigma = 10, rho = 28, beta = 8/3; they differ in the initial point, the step and the drawing.

| Key | Initial point | dt | skip | points | Draw mode | Animation |
|---|---|---|---|---|---|---|
| `1` | (1, -2, 1) | 0.001 | 1 | 50 000 | points | full graph |
| `2` | (5, -30, 5) | 0.001 | 2 | 50 000 | points, opacity 0.2 | full graph |
| `3` | (0, 10, 0) | 0.005 | 4 | 100 000 | triangle strip, opacity 0.08 | start to current |
| `4` | (5, -30, 5) | 0.001 | 1 | 100 000 | line strip | start to current |
| `5` | (5.1, -29.9, 5.1) | 0.001 | 1 | 100 000 | line strip | moving trail (also starts playing) |

Preset 1 is loaded at start. Presets 4 and 5 differ only by 0.1 in each coordinate of the initial point:
compare them to see the sensitive dependence on initial conditions.

## Screenshots

![Lorenz attractor, preset 1](screenshots/screenshot1.png)
![Lorenz attractor](screenshots/screenshot2.png)
![Lorenz attractor](screenshots/screenshot3.png)
![Lorenz attractor](screenshots/screenshot4.png)
![Lorenz attractor](screenshots/screenshot5.png)
![Lorenz attractor](screenshots/screenshot6.png)
