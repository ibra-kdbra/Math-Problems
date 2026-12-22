# Double Pendulum

Hang a pendulum from the end of another one and let go. The motion follows exactly from the start, and yet two
pendulums that start a thousandth of a degree apart are doing entirely different things ten seconds later. This
program shows them side by side, measures how fast they part, and draws a map of all starts.

![Two double pendulums with looping trails that have just drifted apart](screenshot.png)

*Two pendulums that started 0.001° apart, after nine seconds. The chart at the left shows the distance between
them on a logarithmic scale.*

## The mathematics

Two masses $m_1$ and $m_2$ hang on rods of lengths $l_1$ and $l_2$ that have no weight, and nothing rubs. With the
angles $\theta_1$ and $\theta_2$ measured from hanging straight down, the Lagrangian (kinetic minus potential
energy) gives two coupled equations:

$$(m_1 + m_2)\, l_1 \ddot\theta_1 + m_2 l_2 \ddot\theta_2 \cos(\theta_1 - \theta_2) + m_2 l_2 \dot\theta_2^2 \sin(\theta_1 - \theta_2) + (m_1 + m_2)\, g \sin\theta_1 = 0,$$

$$l_2 \ddot\theta_2 + l_1 \ddot\theta_1 \cos(\theta_1 - \theta_2) - l_1 \dot\theta_1^2 \sin(\theta_1 - \theta_2) + g \sin\theta_2 = 0.$$

They have no solution as a formula. The program solves them for the accelerations and takes 1000 steps per second
with the classical fourth-order Runge-Kutta method. The energy should stay the same, so its error, shown in the
window, tells how far the numbers can be trusted.

**Chaos.** A tiny difference $\delta_0$ between two starts grows on average like $\delta_0\, e^{\lambda t}$. The rate
$\lambda$ is the largest Lyapunov exponent; the program measures it with a second pendulum that is pulled back
next to the first ten times per second. For the start in the picture $\lambda \approx 1.4$ per second: ten times
further apart about every 1.6 seconds. A better measurement of the start hardly helps:

| The starts differ by | 10 cm apart after |
| --- | --- |
| 1° | 2.3 s |
| 0.1° | 5.3 s |
| 0.001° | 7.6 s |
| a millionth of a degree | 11.9 s |
| a billionth of a degree | 16.4 s |

**Order.** With little energy the same pendulum is regular. Small swings are a mixture of two modes: both rods to
the same side (slow) or against each other (fast). For equal masses and rods their squared frequencies are
$(2 \mp \sqrt2)\, g / l$, and the angles are in the ratio $\pm\sqrt2$. The starts `together` and `opposed` show them.

**The flip map.** Every point of the map is a start at rest: $\theta_1$ across, $\theta_2$ up, both from -180° to
180°. The colour is the time until an arm first swings over the top. Grey starts never do, because they have too
little energy; a flip from rest needs

$$(m_1 + m_2)\, l_1 \cos\theta_1 + m_2\, l_2 \cos\theta_2 \le \lvert (m_1 + m_2)\, l_1 - m_2\, l_2 \rvert,$$

which for equal masses and rods is $2\cos\theta_1 + \cos\theta_2 \le 1$ and rules out 31% of all starts. Where the
colours are mixed finely, no measurement of the start is good enough to say when the pendulum will flip.

## The window

| Input | Action |
| --- | --- |
| Drag a mass | set the start by hand |
| 1 to 8 | the built-in starts |
| M | the flip map; click it to let go from there |
| Up, Down | more or fewer pendulums, up to 500 |
| Page Up, Page Down | ten times more or less difference between the first and the last |
| Left, Right | slower, faster |
| Space, R | pause, let go again |
| T, H | show or hide the trails, the panel |

## The command line

```console
$ ./build/double-pendulum --report --seconds 10
start          classic: upper rod 120°, lower rod 120°, at rest
pendulum       masses 1 and 1 kg, rods 1 and 1 m, gravity 9.81 m/s^2
energy         14.7150 J; a flip needs -9.8100 J: possible
first flip     after 6.891 s
small swings   together 2.6211 s (lower angle 1.414 x the upper), opposed 1.0857 s (-1.414 x)
chaos          a small difference grows tenfold every 1.6 s, on average

A second pendulum starts with the lower rod 0.001° further:

  time    upper angle    lower angle   distance (m)   energy error
     0     120.000000     120.000000      1.745e-05        0.0e+00
     1     -16.823391     -53.714447      6.620e-06        1.6e-10
     2    -109.524875    -108.281242      1.953e-05        4.5e-11
     3      91.070559      63.683669      5.463e-05        1.4e-10
     4      83.247171      76.790221      7.104e-04        9.3e-11
     5    -118.999939     -91.508027      3.230e-04        6.5e-11
     6     -21.975114     -52.688917      3.039e-03       -9.2e-10
     7      99.788798     191.280198      2.710e-02       -1.7e-10
     8     -85.524342     414.231742      1.668e-01       -5.6e-09
     9      11.805491     773.959110      5.009e-01       -8.7e-09
    10     178.547120     758.535491      1.305e+00       -7.0e-09
```

| Option | Meaning |
| --- | --- |
| `--start NAME`, `--list` | a built-in start with its masses and rods; list them |
| `--angles A,B` | starting angles of the upper and lower rod in degrees |
| `--masses M1,M2`, `--lengths L1,L2`, `--gravity G` | the pendulum, in kilograms, metres and m/s² |
| `--pendulums N`, `--difference D` | how many, and the degrees between the first and the last |
| `--report` | energy, small swings, first flip and the rate of chaos |
| `--csv FILE`, `--seconds T` | the motion as a table, 100 rows per second |
| `--map FILE`, `--size N` | the flip map as a BMP image |
| `--flip-map` | open the window on the flip map |
| `--frames N`, `--screenshot FILE` | close the window after N frames and save the last one |

The map uses every core. This one is for a heavy lower mass:

```bash
./build/double-pendulum --masses 1,5 --map heavy.bmp --size 1200
```

The exit status is 0 on success, 1 when a file cannot be written, and 2 for a mistake on the command line.

## Build, run and test

You need a C++17 compiler, [CMake](https://cmake.org) 3.25 or later and [Ninja](https://ninja-build.org). An
installed raylib 5.0 or later is used; otherwise CMake downloads and builds raylib 5.5, which on Linux needs the
X11 and OpenGL development packages:

```bash
sudo apt-get install cmake ninja-build libx11-dev libxrandr-dev libxinerama-dev libxcursor-dev libxi-dev libgl1-mesa-dev
```

```bash
cmake --preset=default
cmake --build --preset=default
./build/double-pendulum
ctest --test-dir build --output-on-failure
```

Add `-DPENDULUM_VIEWER=OFF` to the first command to build only the command line, without raylib.

The tests put the accelerations into the Euler-Lagrange equations with numerical derivatives of the energy. They
check that the energy, and without gravity the angular momentum, stay the same, that a run backwards returns to its
start, that the motion with almost no lower mass has the exact period of a simple pendulum, that small swings have
the periods of the two modes, that halving the step divides the error by 16, and that starts in the grey part of the
map really never flip.

## Files

| File | Contents |
| --- | --- |
| `src/pendulum.hpp` | the equations, the integrator, energy, modes, Lyapunov exponent and the built-in starts |
| `src/flipmap.hpp` | the flip map, its colours and the BMP file |
| `src/viewer.cpp` | the window |
| `src/main.cpp` | the command line |

## References

- T. Shinbrot, C. Grebogi, J. Wisdom and J. A. Yorke, "Chaos in a double pendulum", *American Journal of Physics* 60,
  1992.
- L. D. Landau and E. M. Lifshitz, *Mechanics*, 3rd edition, Butterworth-Heinemann, 1976: the Lagrangian of the
  double pendulum (section 5) and small oscillations (section 23).
- G. Benettin, L. Galgani, A. Giorgilli and J.-M. Strelcyn, "Lyapunov characteristic exponents for smooth dynamical
  systems and for Hamiltonian systems; a method for computing all of them", *Meccanica* 15, 1980.
