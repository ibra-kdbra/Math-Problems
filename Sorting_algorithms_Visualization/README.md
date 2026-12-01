# Sorting Algorithms Visualization

A Qt Widgets program that animates ten sorting algorithms on a row of columns, step by step, while
counting every comparison, swap and array access. Pause it, advance it one step at a time, change the
speed while it runs, and start from a random, reversed, nearly sorted or few-unique order.

![The window sorting 120 nearly sorted columns with Shell sort, coloured by height; the pair being compared glows amber and fades](preview/window.png)

| Bubble Sort | Recursive Bubble Sort |
| :---: | :---: |
| [![Bubble Sort](preview/bubble-sort.png)](preview/bubble-sort.mp4) | [![Recursive Bubble Sort](preview/recursive-bubble-sort.png)](preview/recursive-bubble-sort.mp4) |
| **Cocktail Sort** | **Gnome Sort** |
| [![Cocktail Sort](preview/cocktail-sort.png)](preview/cocktail-sort.mp4) | [![Gnome Sort](preview/gnome-sort.png)](preview/gnome-sort.mp4) |
| **Quick Sort** | **Heap Sort** |
| [![Quick Sort](preview/quick-sort.png)](preview/quick-sort.mp4) | [![Heap Sort](preview/heap-sort.png)](preview/heap-sort.mp4) |
| **Insertion Sort** | **Selection Sort** |
| [![Insertion Sort](preview/insertion-sort.png)](preview/insertion-sort.mp4) | [![Selection Sort](preview/selection-sort.png)](preview/selection-sort.mp4) |
| **Shell Sort** | **Comb Sort** |
| [![Shell Sort](preview/shell-sort.png)](preview/shell-sort.mp4) | [![Comb Sort](preview/comb-sort.png)](preview/comb-sort.mp4) |

Click a picture to open its clip (MP4, 800 x 450, about 10 to 20 s; 100 columns, seed 2026; the delays are
in [`tools/record_previews.sh`](tools/record_previews.sh), which recorded them).

## What it shows

The window holds n columns whose heights form a staircase, $h_k = k/n$ of the canvas height for
$k = 1, \dots, n$. They are arranged in the chosen initial order (shuffled uniformly with `std::shuffle`
and a Mersenne Twister, by default) and then sorted into ascending order by the chosen algorithm. After
every comparison the sort pauses for the chosen delay. The pair of columns involved in the latest step
glows amber (compared) or red (swapped) and fades back over about a fifth of a second, columns slide to
their new height instead of jumping, and when the sort is over the columns turn green from left to right.

Three counters run above the columns:

* **Comparisons**: how many times two columns were compared.
* **Swaps**: how many times two different columns were exchanged.
* **Array accesses**: reads and writes of the columns, 2 per comparison and 4 per swap (an exchange
  reads and writes both columns).

### Initial orders

| Order | Columns |
| --- | --- |
| Random | the staircase, shuffled uniformly |
| Reversed | the staircase upside down: every pair is an inversion, $n(n-1)/2$ of them |
| Nearly sorted | the staircase with about $n/10$ columns moved by up to four places: few inversions |
| Few unique heights | five equally spaced heights, each used about $n/5$ times, shuffled |
| Already sorted | the staircase: the best case of the adaptive algorithms and the worst case of quick sort |

### A little mathematics

A shuffled row is a permutation $\pi$ of $1..n$. An *inversion* is a pair of positions $i < j$ with
$\pi(i) > \pi(j)$. Exchanging two neighbours that are out of order removes exactly one inversion, so
every algorithm that only swaps neighbours (bubble, recursive bubble, cocktail, gnome, insertion) makes exactly
$\operatorname{inv}(\pi)$ swaps. For a uniformly random permutation each of the $\binom{n}{2}$ pairs is
inverted with probability 1/2:

$$\mathbb{E}[\operatorname{inv}(\pi)] = \frac{n(n-1)}{4}, \qquad \text{for example } 2475 \text{ for } n = 100.$$

| Algorithm | Comparisons | How it works |
| --- | --- | --- |
| Bubble Sort | exactly $n(n-1)$ | n passes over all n-1 neighbouring pairs, swapping pairs that are out of order; no shortcut |
| Recursive Bubble Sort | exactly $\sum_{k=2}^{n}(k-1) = n(n-1)/2$ | one pass over the first m columns puts their maximum last, then the same on the first m-1 |
| Cocktail Sort | $n-1$ when already sorted, $O(n^2)$ | passes in alternating directions; the unsorted window shrinks to the last swap of each pass, and a pass without swaps ends the sort |
| Gnome Sort | $n-1$ when already sorted, at most $2\operatorname{inv}(\pi) + n - 1$ | walks right while neighbours are in order; after a swap it steps back one place |
| Quick Sort | average $2(n+1)H_n - 4n \approx 1.39\, n \log_2 n$, worst $n(n-1)/2$ (sorted input) | Lomuto partition around the last column; recurses into the smaller part so the stack stays $O(\log n)$ deep |
| Heap Sort | at most $2n\log_2 n + 2n$ | builds a max-heap in place (children of $k$ are $2k+1$, $2k+2$), then repeatedly swaps the root behind the heap and sifts down |
| Insertion Sort | $n-1$ when already sorted, at most $\operatorname{inv}(\pi) + n - 1$ | moves each column left, one neighbour swap at a time, until its left neighbour is not larger |
| Selection Sort | exactly $n(n-1)/2$ | finds the smallest of the unsorted columns and swaps it to the front: at most $n-1$ swaps, $n - H_n$ on average |
| Shell Sort | no simple formula; far fewer swaps than insertion sort | insertion sort over the columns a gap apart, for the gaps 701, 301, 132, 57, 23, 10, 4, 1 (Ciura's sequence) |
| Comb Sort | $O(n^2)$ worst case, close to $n \log n$ on shuffles | bubble passes comparing columns a gap apart; the gap starts at $n$ and shrinks by the factor 1.3 until it is 1 |

$H_n = 1 + 1/2 + \dots + 1/n$ is the n-th harmonic number. Selection sort swaps unless the smallest of the
$m$ remaining columns is already first, which has probability $1/m$, so it makes $\sum_{m=2}^{n}(1 - 1/m) =
n - H_n$ swaps on average (94.8 for $n = 100$). The gnome bound follows from counting moves:
each comparison either swaps and steps back or steps forward, and the gnome needs $n-1$ more steps
forward than back.

## Build

Needs CMake 3.16+, a C++17 compiler and Qt 6.2+ (Widgets, and Test for the tests). Qt 5.15 works too.

```sh
sudo apt install cmake g++ qt6-base-dev        # Ubuntu 24.04; qtbase5-dev for Qt 5
cmake -S . -B build -DCMAKE_BUILD_TYPE=Release
cmake --build build
```

Qt 6 is used when it is installed; `-DSORTVIS_QT=5` forces Qt 5 (`-DSORTING_QT_VERSION=5` is accepted as
another name for the same option). `-DSORTVIS_TESTS=OFF` skips the tests (and Qt Test). The test programs
`algorithms_test` and `window_test` can also be built as `sorting_algorithms_test` and `widget_test`.
`cmake --install build` installs `SortingVisualization` into `<prefix>/bin`.

### qmake

The qmake project [`SortingVisualization.pro`](SortingVisualization.pro) builds the same program, with
Qt 6 or Qt 5.15, and no tests:

```sh
mkdir build-qmake && cd build-qmake
qmake6 ../SortingVisualization.pro && make       # qtchooser's "qmake -qt=5" or /usr/lib/qt5/bin/qmake for Qt 5
```

`make install` installs into `/usr/local/bin`, or into `PREFIX/bin` after `qmake PREFIX=/opt/sorting`.
`qmake6` comes with `qt6-base-dev-tools`.

## Run

```sh
./build/SortingVisualization
./build/SortingVisualization --algorithm heap --columns 200 --delay 5 --seed 7 --start
./build/SortingVisualization --algorithm shell --order nearly-sorted --colour --paused --start
```

Without a display use `xvfb-run -a ./build/SortingVisualization` or `QT_QPA_PLATFORM=offscreen`.

| Option | Meaning |
| --- | --- |
| `--algorithm NAME` | preselect `bubble`, `recursive-bubble`, `cocktail`, `gnome`, `quick`, `heap`, `insertion`, `selection`, `shell` or `comb` |
| `--order NAME` | initial order: `random` (default), `reversed`, `nearly-sorted`, `few-unique` or `sorted` |
| `--columns N` | number of columns, 10 to 500 (default 100) |
| `--delay MS` | pause after each comparison, 0 to 50 ms (default 2) |
| `--seed N` | seed for the shuffles; without it every run uses `std::random_device` |
| `--colour`, `--color` | colour the columns by height instead of one colour |
| `--paused` | start the sort paused: step with `N` or the Step button, resume with `Space` |
| `--no-animation` | draw every column at its final height at once: no sliding, no fading |
| `--start` | start sorting one second after the window opens |
| `--exit-when-done` | quit one second after the sort and its green sweep have finished |
| `--screenshot FILE` | save the window to a PNG file and quit; `--after MS` sets the wait (default 1500) |
| `--help`, `--version` | print the options or the version (no display needed) |

### In the window

1. Pick an algorithm in the list (Bubble Sort is selected at start); a line under the list says how many
   comparisons it makes.
2. Choose the **Order** of the columns, the number of **Columns** (arrows step by 10; any value from 10 to
   500 can be typed) and the **Speed**. A new order or column count reshuffles. The speed is a slider
   and a box in milliseconds that follow each other: the delay after every comparison, 0 to 50 ms.
   It can be changed during a sort and applies at once.
3. Press **Sort**. During the sort the button reads **Cancel**; afterwards it reads **Shuffle**, which
   deals a new order. Picking another algorithm after a sort also reshuffles.
4. **Pause** stops the sort after the current step and **Resume** continues it. While paused, **Step**
   performs exactly one step, a comparison or an exchange, so you can watch every one of them. Pressing
   Pause before Sort, or Step on a fresh row, starts the sort paused.
5. **Colour by height** colours the columns from cyan (short) to magenta (tall). **Smooth animation**
   turns the sliding columns and fading highlights off.

| Key | Action |
| --- | --- |
| `Space` | Sort when ready; pause or resume while sorting; Shuffle after a sort |
| `N` | one step (a comparison or an exchange) of a paused sort; from the ready state it starts the sort paused |
| `Esc` | cancel the sort |
| `R` | shuffle a new row |
| `+` / `-` | faster / slower |

The bars are snapped to device pixels, so they stay crisp at every scale factor; with Qt 5 the program
turns high-DPI scaling on itself.

## Tests

```sh
ctest --test-dir build --output-on-failure
```

* `algorithms_test` (no Qt, no display) runs every algorithm on empty, one- and two-element, sorted,
  reversed, all-equal, repeated and shuffled inputs up to 5000 values, and on every initial order, with a
  recording observer. It
  checks that the result equals `std::sort`'s, that replaying the reported swaps on a copy of the input
  gives the same result, that no swap pairs a column with itself, the exact comparison counts of the two
  bubble sorts, of selection sort and of quick sort on sorted input, swaps = inversions for the
  neighbour-swapping sorts, the gnome, insertion, selection and heap bounds, that Shell sort needs a
  quarter of the swaps of insertion sort, the Shell gap sequence, the averages $n(n-1)/4$,
  $2(n+1)H_n - 4n$ and $n - H_n$ over 400 shuffles, the five initial orders (permutations, five distinct
  heights, few inversions, reproducible from the seed), that a sort
  abandoned by an exception from the observer leaves a permutation, and that $n$ columns get $n$
  increasing heights ending exactly at the top for every $n \le 1000$.
* `window_test` (Qt Test on the offscreen platform) drives the real window: one bar per column for
  any column count, a paced bubble sort ending sorted with $n(n-1)$ comparisons and inv swaps, the
  counters of every algorithm matching a run of the same algorithm on the same order, the speed slider
  and the delay box agreeing for every delay, the initial orders, pausing (no step happens while paused),
  exactly one step per click of Step, Step from the ready state, Cancel of a paused sort, the keyboard
  shortcuts, a delay change during a sort, Cancel returning within a second and leaving a permutation,
  closing the window during a sort, the glow and fade of highlighted bars, bars sliding to their new
  heights, colouring by height, bars made of whole pixels at awkward canvas sizes, and the colours of the
  painted bars before and after a sort.

The tests also run cleanly under AddressSanitizer and UndefinedBehaviorSanitizer:
`cmake -S . -B build-asan -DCMAKE_CXX_FLAGS="-fsanitize=address,undefined"`, then build and `ctest`.

## How it is built

* [`src/sort_algorithms.hpp`](src/sort_algorithms.hpp): the ten algorithms as templates over a probe
  that reports each comparison and swap to an observer, the algorithm and initial-order tables and
  the column heights. No Qt.
* [`src/sort_worker.cpp`](src/sort_worker.cpp): a `QThread` that sorts a private copy of the heights. Its
  observer mirrors every step into a published copy under a mutex and waits for the delay on a condition
  variable after each comparison. While paused it waits after every step until it is resumed or given a
  step. Cancelling sets a flag and wakes the wait; the observer then throws, the sort unwinds and the
  thread ends (cooperative cancellation, no `terminate()`).
* [`src/sort_window.cpp`](src/sort_window.cpp): the window. A 60 Hz timer copies the published state
  into the canvas and the counters, so the GUI thread never reads the vector being sorted and no event
  is queued per step. The worker is owned by a `std::unique_ptr` whose destructor stops and joins it.
* [`src/bar_canvas.cpp`](src/bar_canvas.cpp): paints the columns, with the glow and fade of the
  highlights, the easing of heights and the colouring by height.
* [`tools/record_previews.sh`](tools/record_previews.sh): records the clips in `preview/` with Xvfb and
  ffmpeg (`tools/record_previews.sh build/SortingVisualization [docs image directory]`).
* [`SortingVisualization.pro`](SortingVisualization.pro): the qmake project.

## Licence

MIT, like the rest of this repository.
