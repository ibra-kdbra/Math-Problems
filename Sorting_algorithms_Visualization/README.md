# Sorting Algorithms Visualization

A Qt Widgets program that animates six sorting algorithms on a row of shuffled columns, step by step,
while counting every comparison and every swap.

| Bubble Sort | Recursive Bubble Sort |
| :---: | :---: |
| [![Bubble Sort](preview/bubble-sort.png)](preview/bubble-sort.mp4) | [![Recursive Bubble Sort](preview/recursive-bubble-sort.png)](preview/recursive-bubble-sort.mp4) |
| **Cocktail Sort** | **Gnome Sort** |
| [![Cocktail Sort](preview/cocktail-sort.png)](preview/cocktail-sort.mp4) | [![Gnome Sort](preview/gnome-sort.png)](preview/gnome-sort.mp4) |
| **Quick Sort** | **Heap Sort** |
| [![Quick Sort](preview/quick-sort.png)](preview/quick-sort.mp4) | [![Heap Sort](preview/heap-sort.png)](preview/heap-sort.mp4) |

Click a picture to open its clip (MP4, 640 x 360, about 10 to 15 s; 100 columns, seed 2026; the delays are
in [`tools/record_previews.sh`](tools/record_previews.sh), which recorded them).

## What it shows

The window holds n columns whose heights form a staircase, $h_k = k/n$ of the canvas height for
$k = 1, \dots, n$. They are shuffled (uniformly, with `std::shuffle` and a Mersenne Twister) and then
sorted into ascending order by the chosen algorithm. After every comparison the sort pauses for the
chosen delay. The pair of columns involved in the latest step is drawn in amber (compared) or red
(swapped), and when the sort is over the columns turn green from left to right.

Two counters run above the columns:

* **Comparisons**: how many times two columns were compared.
* **Swaps**: how many times two different columns were exchanged.

### A little mathematics

A shuffled row is a permutation $\pi$ of $1..n$. An *inversion* is a pair of positions $i < j$ with
$\pi(i) > \pi(j)$. Exchanging two neighbours that are out of order removes exactly one inversion, so
every algorithm that only swaps neighbours (bubble, recursive bubble, cocktail, gnome) makes exactly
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

$H_n = 1 + 1/2 + \dots + 1/n$ is the n-th harmonic number. The gnome bound follows from counting moves:
each comparison either swaps and steps back or steps forward, and the gnome needs $n-1$ more steps
forward than back.

## Build

Needs CMake 3.16+, a C++17 compiler and Qt 6.2+ (Widgets, and Test for the tests). Qt 5.15 works too.

```sh
sudo apt install cmake g++ qt6-base-dev        # Ubuntu 24.04; qtbase5-dev for Qt 5
cmake -S . -B build -DCMAKE_BUILD_TYPE=Release
cmake --build build
```

Qt 6 is used when it is installed; `-DSORTVIS_QT=5` forces Qt 5. `-DSORTVIS_TESTS=OFF` skips the tests
(and Qt Test). `cmake --install build` installs `SortingVisualization` into `<prefix>/bin`.

## Run

```sh
./build/SortingVisualization
./build/SortingVisualization --algorithm heap --columns 200 --delay 5 --seed 7 --start
```

Without a display use `xvfb-run -a ./build/SortingVisualization` or `QT_QPA_PLATFORM=offscreen`.

| Option | Meaning |
| --- | --- |
| `--algorithm NAME` | preselect `bubble`, `recursive-bubble`, `cocktail`, `gnome`, `quick` or `heap` |
| `--columns N` | number of columns, 10 to 500 (default 100) |
| `--delay MS` | pause after each comparison, 0 to 50 ms (default 2) |
| `--seed N` | seed for the shuffles; without it every run uses `std::random_device` |
| `--start` | start sorting one second after the window opens |
| `--exit-when-done` | quit one second after the sort and its green sweep have finished |

### In the window

1. Pick an algorithm in the list (Bubble Sort is selected at start).
2. Set the number of **Columns** (arrows step by 10) and the **Delay**. A new column count reshuffles.
   The delay can be changed during a sort and applies at once.
3. Press **Sort**. During the sort the button reads **Cancel**; afterwards it reads **Shuffle**, which
   deals a new random order. Picking another algorithm after a sort also reshuffles.

## Tests

```sh
ctest --test-dir build --output-on-failure
```

* `algorithms_test` (no Qt, no display) runs every algorithm on empty, one- and two-element, sorted,
  reversed, all-equal, repeated and shuffled inputs up to 5000 values, with a recording observer. It
  checks that the result equals `std::sort`'s, that replaying the reported swaps on a copy of the input
  gives the same result, that no swap pairs a column with itself, the exact comparison counts of the two
  bubble sorts and of quick sort on sorted input, swaps = inversions for the neighbour-swapping sorts,
  the gnome and heap bounds, the averages $n(n-1)/4$ and $2(n+1)H_n - 4n$ over 400 shuffles, that a sort
  abandoned by an exception from the observer leaves a permutation, and that $n$ columns get $n$
  increasing heights ending exactly at the top for every $n \le 1000$.
* `window_test` (Qt Test on the offscreen platform) drives the real window: one bar per column for
  any column count, a paced bubble sort ending sorted with $n(n-1)$ comparisons and inv swaps, the
  counters of every algorithm matching a run of the same algorithm on the same order, a delay change
  during a sort, Cancel returning within a second and leaving a permutation, closing the window during a
  sort, and the colours of the painted bars before and after a sort.

The tests also run cleanly under AddressSanitizer and UndefinedBehaviorSanitizer:
`cmake -S . -B build-asan -DCMAKE_CXX_FLAGS="-fsanitize=address,undefined"`, then build and `ctest`.

## How it is built

* [`src/sort_algorithms.hpp`](src/sort_algorithms.hpp): the six algorithms as templates over a probe
  that reports each comparison and swap to an observer, the algorithm table and the column heights.
  No Qt.
* [`src/sort_worker.cpp`](src/sort_worker.cpp): a `QThread` that sorts a private copy of the heights. Its
  observer mirrors every step into a published copy under a mutex and waits for the delay on a condition
  variable after each comparison. Cancelling sets a flag and wakes the wait; the observer then throws,
  the sort unwinds and the thread ends (cooperative cancellation, no `terminate()`).
* [`src/sort_window.cpp`](src/sort_window.cpp): the window. A 60 Hz timer copies the published state
  into the canvas and the counters, so the GUI thread never reads the vector being sorted and no event
  is queued per step. The worker is owned by a `std::unique_ptr` whose destructor stops and joins it.
* [`src/bar_canvas.cpp`](src/bar_canvas.cpp): paints the columns.
* [`tools/record_previews.sh`](tools/record_previews.sh): records the clips in `preview/` with Xvfb and
  ffmpeg (`tools/record_previews.sh build/SortingVisualization [docs image directory]`).

## Licence

MIT, like the rest of this repository.
