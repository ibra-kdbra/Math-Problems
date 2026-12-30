# L-systems

Take a word, and a rule for every letter. Replace all letters at the same time, again and again, and the word grows. Now
let a turtle walk along it: some letters draw a line, others turn it, and square brackets hold a branch. Three or four
short rules are enough for a snowflake, a tiling that never repeats, or a tree.

![The window with a tree in space whose branches fork in two or three, next to its rules](screenshot.png)

*A tree from four rules. Chance decides at every fork whether two or three branches go on.*

## The mathematics

**Rewriting.** Aristid Lindenmayer described the growth of algae in 1968 with two rules: a grown cell `A` divides into
`AB`, and a young cell `B` grows up to `A`. All cells do so at once:

```text
A → AB → ABA → ABAAB → ABAABABA → …
```

The lengths 1, 2, 3, 5, 8 are Fibonacci numbers. For a picture, letters become orders for the turtle. With `F` as "draw
a line" and `+`, `-` as "turn by 60°", the single rule `F = F+F--F+F` gives every line a bump. Six bumps on six
bumps are the Koch snowflake.

**Counting without rewriting.** After 20 steps the snowflake has $3 \cdot 4^{20}$ lines, over three million millions. The
program counts them without writing the word. Let $M_{ij}$ be the number of letters $j$ that a letter $i$ turns into.
Then the numbers of all letters after $n$ steps are

$$v_n = v_0 M^n .$$

In the long run every step makes $\rho$ times as many lines, where $\rho$ is the largest eigenvalue of $M$ among
the letters that lead to lines. When chance picks the rules, $M$ holds averages, and so do the results. The spruce and the
lupin have $\rho = 1$: their old shoots go on growing but no branching starts anew, so the lines grow only like $n^3$ and
$n^2$.

**Dimension.** The way of a letter is the sum of the ways of the letters it becomes, each turned by what comes before
it. That is a matrix as well, with a rotation in every place, and it tells by which factor $s$ the drawing grows. If a
drawing that is $s$ times as large holds $\rho$ times as many lines, its dimension is

$$D = \frac{\log \rho}{\log s} .$$

| System | Lines, every step | Size, every step | Dimension |
| --- | --- | --- | --- |
| Koch snowflake | 4 | 3 | 1.2619 |
| Sierpinski arrowhead | 3 | 2 | 1.5850 |
| Dragon curve | 2 | $\sqrt 2$ | 2 |
| Gosper curve | 7 | $\sqrt 7$ | 2 |
| Penrose tiling | $\varphi^2$ | $\varphi$ | 2 |
| Hilbert curve in space | 8 | 2 | 3 |

A plain line has dimension 1 and a filled square 2. The snowflake is in between, more than a line and less than a
surface. Hilbert's curve is a line that fills a square, and its cousin fills a cube. $\varphi$ is the golden ratio.

![A Penrose tiling in 4660 lines, coloured in the order in which the turtle draws them](../../docs/src/assets/imgs/l_systems/penrose.png)

**Penrose's tiling** comes from two triangles that split into smaller ones of the same two kinds. The letters `R` and
`B` stand for the triangles, `r` and `b` for their mirror images, and `L` and `M` for ways that grow by the golden
ratio, so that the turtle finds the corners. Each step has $\varphi^2$ times as many triangles, in all as large as the
decagon at the start.

**The golden angle.** The blossoms of the lupin follow each other by 137.5° around the stem. No simple fraction of a
turn comes near it, so none hangs right above another.

## The window

| Input | Action |
| --- | --- |
| Left, Right | another system |
| Up, Down | more or fewer steps |
| +, - | a larger or smaller angle, with Shift by a tenth of a degree |
| Drag, wheel | turn a plant in space or move a flat one, zoom |
| Right-drag | move a plant in space |
| Space | watch the turtle draw |
| R | another plant, when there is chance in the rules |
| T, 0 | spin, reset the view |
| H, S, V | hide the panel, save the picture as PNG or as SVG |

## Your own rules

A system is a text file. This is [`examples/fern.txt`](examples/fern.txt):

```text
axiom = +(8)X
X = F(2)[+Y][-Y]-(5)*(0.9)!(0.9)X             # the stem goes on, a little shorter, thinner and to the right
Y = F(1.1)[+(50)@(0.8)][-(50)@(0.8)]*(0.86)Y  # a leaflet with leaves on both sides
end X = @
end Y = @(0.8)
angle = 58
steps = 22
look = plant
width = 1.2
```

```bash
./build/l-systems --file examples/fern.txt
```

Keep the window open while you edit the file: it reads it again whenever it changes, and shows a mistake in the
panel. `--system NAME --rules` prints any system of the gallery as a start for your own.

![The fern from the example file: a curled frond with leaflets on both sides](../../docs/src/assets/imgs/l_systems/fern.png)

| Entry | Meaning |
| --- | --- |
| `axiom = X` | the word to start with |
| `X = F[+X][-X]` | in every step, each `X` becomes this word |
| `X:2 = …` and `X:1 = …` | two rules for a letter: chance picks the first twice as often |
| `end X = @` | applied once, after the last step |
| `angle = 25`, `steps = 6` | degrees of a turn, and a good number of steps |
| `heading = 0` | where the turtle looks at the start: 0 is right, 90 is up |
| `width = 2`, `look = plant` | width of the first line in percent of the drawing, brown and green instead of a rainbow |

| Sign | The turtle |
| --- | --- |
| `F` `G` | draws a line |
| `f` | goes a step without a line |
| `+` `-` | turns left, right |
| `&` `^` | turns down, up |
| `\` `/` | rolls left, right |
| `\|` | turns round |
| `[` `]` | starts a branch, and goes back to where it began |
| `!` `*` | draws thinner lines, makes shorter steps |
| `@` `%` | draws a leaf, a blossom |
| `F(2)` `+(30)` | with a number of their own |

All other letters only grow.

## The command line

```console
$ ./build/l-systems --system penrose --report
…
steps          symbols            lines      times       size
    0              100               20                  2.76
    1              330               40     2.0000      4.466
    2              930              100     2.5000      7.226
    3             2500              260     2.6000      11.69
    4             6620              680     2.6154      18.92
    5            17420             1780     2.6176      30.61

in the long run
  lines      2.618034 times as many with every step
  size       1.618034 times as large with every step
  dimension  2.000000
```

| Option | Meaning |
| --- | --- |
| `--system NAME`, `--file FILE` | one of the gallery, or your own; `-` reads it from the standard input |
| `--steps N`, `--angle A` | instead of the values of the system |
| `--seed N` | another plant; the same seed always gives the same one |
| `--turn A`, `--tilt A` | look at a plant in space from another side |
| `--list` | the gallery |
| `--report` | count symbols and lines, and say how fast they grow |
| `--word`, `--rules` | print the word, or the system as a file |
| `--image FILE`, `--pixels WxH` | write a picture: `.svg` for printing and pen plotters, or `.bmp` |
| `--frames N`, `--screenshot FILE` | close the window after N frames and save the last one |

```bash
./build/l-systems --system dragon --steps 15 --image dragon.svg
```

![The dragon curve after 15 steps: 32,768 lines, from blue at the start to yellow at the end](../../docs/src/assets/imgs/l_systems/dragon.png)

*The dragon after 15 steps. Its 32,768 lines never run over each other.*

The exit status is 0 on success, 1 when a file cannot be read or written or has a mistake in it, and 2 for a mistake on
the command line.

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
./build/l-systems
ctest --test-dir build --output-on-failure
```

Add `-DLSYSTEMS_VIEWER=OFF` to the first command to build only the command line, without raylib.

The tests rewrite every word a second time in a simpler way and compare. They check the drawings against what is known:
the area of the snowflake, that Hilbert's curves visit every square and every cube exactly once, that the dragon draws
no line twice, and that the Penrose triangles fill the decagon without overlap.

## Files

| File | Contents |
| --- | --- |
| `src/grammar.hpp` | words, rules, the text format, and rewriting |
| `src/growth.hpp` | how fast lines and size grow, and the dimension |
| `src/turtle.hpp` | the turtle, in the plane and in space |
| `src/gallery.hpp` | the fourteen systems |
| `src/picture.hpp` | views, colours, BMP and SVG files |
| `src/viewer.cpp` | the window |
| `src/main.cpp` | the command line |
| `examples/fern.txt` | a system to change |

## References

- A. Lindenmayer, "Mathematical models for cellular interactions in development", *Journal of Theoretical Biology* 18,
  1968: the first L-systems.
- P. Prusinkiewicz and A. Lindenmayer, *The Algorithmic Beauty of Plants*, Springer, 1990: the turtle, branches, chance
  and plants in space.
- H. von Koch, "Sur une courbe continue sans tangente, obtenue par une construction géométrique élémentaire", *Arkiv för
  matematik, astronomi och fysik* 1, 1904: the snowflake.
- D. Hilbert, "Über die stetige Abbildung einer Linie auf ein Flächenstück", *Mathematische Annalen* 38, 1891: the curve
  that fills a square.
- R. Penrose, "The rôle of aesthetics in pure and applied mathematical research", *Bulletin of the Institute of
  Mathematics and its Applications* 10, 1974: the tiling.
