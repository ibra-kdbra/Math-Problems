# Random Walks

A walker takes steps in random directions. Where one walker ends up nobody can say, but where a thousand of them end up
is almost certain. This program shows how order comes out of chance in three ways: a crowd of random walkers, balls that
fall through a Galton board into a bell curve, and averages that settle down. Next to every measured number it prints
the one that theory predicts.

![A cloud of 6000 walkers around the start, half of them inside a circle, with the paths of five in colour](screenshot.png)

*6000 walkers after 2529 steps. The circle is computed, not fitted: half of the walkers are inside.*

## The mathematics

**How far does a walker get?** Every step has length 1. If the steps know nothing of each other, their squares simply
add up:

$$\mathbb{E}\,\lvert X_1 + \dots + X_n \rvert^2 = n.$$

So the typical distance after $n$ steps is $\sqrt n$: to get twice as far, a walker needs four times as long. The same
law describes ink that spreads in water. The kind of step changes the factor, but not the square root:

| Steps | Mean squared distance | Half of the walkers within |
| --- | --- | --- |
| on a square grid, or in any direction | $n$ | $\sqrt{n \ln 2}$ |
| on the grid, but never straight back | $2n - \tfrac32 (1 - 3^{-n})$ | $\sqrt{2n \ln 2}$ |
| Lévy flight | infinite | $\approx 2.07\, n^{2/3}$ |

The circles hold half of the walkers once there are many steps. In a **Lévy flight** a share of $L^{-1.5}$ of all steps
is longer than $L$. A few huge jumps decide everything, so no typical distance exists and the square root law breaks.

**Does the walker come home?** Pólya proved in 1921 that it depends on the dimension. On a line and in the plane a walker
on a grid comes back to the start for certain, but it can take very long. In space there is a chance of 66 % that it
never does:

| Steps | On a line | In the plane | In space |
| --- | --- | --- | --- |
| 10 | 75.4 % | 42.1 % | 25.3 % |
| 1000 | 97.5 % | 67.8 % | 33.1 % |
| for ever | 100 % | 100 % | 34.05 % |

The program computes these chances exactly. Being at the start after $2m$ steps means a first return after $2j$ steps
and a loop of $2(m - j)$ steps after it, so the first returns follow one by one.

**The Galton board.** At each of $n$ pegs a ball goes right with chance $p$. The bin counts the turns to the right, so
bin $k$ has the binomial chance

$$P(k) = \binom nk p^k (1 - p)^{n - k}.$$

With more rows it comes closer and closer to the bell curve with mean $np$ and standard deviation $\sqrt{np(1-p)}$.

**Averages.** Four thousand people each average their own random numbers. The more numbers, the closer everybody gets to
the mean $\mu$ (law of large numbers), and the errors follow a bell curve of width $\sigma / \sqrt n$ (central limit
theorem), whatever the numbers themselves look like. Four times as many numbers halve the error. There are five kinds:

| `--source` | Numbers | What happens |
| --- | --- | --- |
| `die` | 1 to 6 | the bell curve is there after a few throws |
| `waiting` | mostly short, sometimes long | lopsided at first, close to a bell from about 30 |
| `humps` | from 0 to 1 or from 4 to 5 | the average lies where no single number can be |
| `lottery` | one ticket in a hundred wins 100 | after 100 tickets 37 % have still won nothing |
| `cauchy` | where a spinning lamp lights a wall | no mean: averages never settle, however many numbers |

![Averages of waiting times: 4000 averages narrow towards 1, next to a histogram with a bell curve](../../docs/src/assets/imgs/random_walks/averages.png)

## The window

| Input | Action |
| --- | --- |
| Tab | walkers, Galton board, averages |
| 1 to 4 | walkers: the kind of step |
| 1 to 5 | averages: the kind of number |
| Left, Right | half or double the walkers, the chance to go right, or how many numbers in an average |
| Drag | averages: choose how many numbers |
| +, -, wheel | rows of the board |
| Z | averages: zoom in |
| Up, Down | faster, slower |
| Space, R | pause, start again with new random numbers |
| H, S | hide the panel, save the picture |

## The command line

```console
$ ./build/random-walks --report
steps        Square grid: one step north, south, east or west
walkers      3000

   steps     distance     expected    half within       expected   been back    expected
       1         1.00         1.00           1.00           0.83       0.0 %       0.0 %
      10         3.17         3.16           2.83           2.63      40.6 %      42.1 %
     100         9.90        10.00           8.25           8.33      57.1 %      58.3 %
    1000        31.54        31.62          26.31          26.33      67.0 %      67.8 %

distance: root mean square. It grows like the square root of the number of steps.
```

| Option | Meaning |
| --- | --- |
| `--show NAME` | `walkers`, `board` or `averages` |
| `--step NAME` | `square`, `any`, `forward` or `levy` |
| `--walkers N`, `--steps N` | how many walkers and steps |
| `--rows N`, `--right P`, `--balls N` | the board |
| `--source NAME`, `--size N`, `--people N` | the averages |
| `--seed N` | another run of chance; the same seed always gives the same run |
| `--report` | print the numbers and what theory says about them |
| `--home` | the chance of coming home on a line, in the plane and in space, computed and measured |
| `--image FILE`, `--pixels WxH` | one long walk as a BMP picture |
| `--frames N`, `--screenshot FILE` | close the window after N frames and save the last one |

```bash
./build/random-walks --image walk.bmp --steps 300000 --pixels 1400x800 --seed 13
```

![One walk of 300,000 steps, coloured from blue at the start to yellow at the end](../../docs/src/assets/imgs/random_walks/long-walk.png)

*One walk of 300,000 steps, from blue at the start to yellow at the end.*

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
./build/random-walks
ctest --test-dir build --output-on-failure
```

Add `-DWALKS_VIEWER=OFF` to the first command to build only the command line, without raylib.

Chance makes testing harder, so the tests lean on what is known exactly. They take every possible walk of up to eight
steps in the plane and six in space, and compare the distances and the returns with the formulas. They check the chance
of coming home in space against Pólya's constant. The random runs have fixed seeds and must lie within the error that
theory allows.

## Files

| File | Contents |
| --- | --- |
| `src/random.hpp` | the random number generator |
| `src/walks.hpp` | walkers, their expected distance, and the way home |
| `src/board.hpp` | the Galton board, the binomial distribution and the bell curve |
| `src/averages.hpp` | the five kinds of numbers, averages and histograms |
| `src/picture.hpp` | one long walk as a BMP file |
| `src/viewer.cpp` | the window |
| `src/main.cpp` | the command line |

## References

- G. Pólya, "Über eine Aufgabe der Wahrscheinlichkeitsrechnung betreffend die Irrfahrt im Straßennetz", *Mathematische
  Annalen* 84, 1921: coming home on a grid.
- F. Galton, *Natural Inheritance*, Macmillan, 1889: the board.
- W. Feller, *An Introduction to Probability Theory and Its Applications*, volume 1, Wiley, 1968: walks, returns and
  limit theorems.
- D. Blackman and S. Vigna, "Scrambled linear pseudorandom number generators", *ACM Transactions on Mathematical
  Software* 47, 2021: the generator, xoshiro128++.
