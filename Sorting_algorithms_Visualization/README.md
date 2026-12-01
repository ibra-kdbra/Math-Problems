# Sorting algorithms visualization

**Watch six sorting algorithms sort a set of columns, step by step, in a Qt window.**

## About

The app draws columns of increasing height (a right-angled triangle), shuffles them and sorts them by ascending
height with the algorithm you choose. Every swap is animated, and the window counts the comparisons and swaps.
When the sort is finished the columns turn green one by one.

## Requirements

* Qt 6.2 or newer, or Qt 5.15 (Widgets; the tests also use Qt Test).
* CMake 3.16 or newer and a C++17 compiler.

On Ubuntu 24.04: `sudo apt install qt6-base-dev cmake g++` (`qt6-base-dev` brings Qt Test and the OpenGL
headers that Qt's CMake files need). For Qt 5: `sudo apt install qtbase5-dev`.

## Build and run

```sh
cmake -S . -B build -DCMAKE_BUILD_TYPE=Release
cmake --build build
./build/SortingVisualization
```

Qt 6 is used when it is installed; add `-DSORTING_QT_VERSION=5` to build with Qt 5. `cmake --install build`
installs the program into `<prefix>/bin`. Without a display (CI), run it with `xvfb-run -a ./build/SortingVisualization`
or `QT_QPA_PLATFORM=offscreen`.

The qmake project `SortingVisualization.pro` still works (`qmake6 && make`, or `qmake` with Qt 5) and builds the
same `SortingVisualization` program, but not the tests.

## Tests

```sh
ctest --test-dir build
```

* `sorting_algorithms_test` (no Qt, no display): every algorithm on empty, one- and two-element, sorted,
  reversed, all-equal, duplicate and shuffled inputs. It checks that the result is sorted, that replaying
  the reported swaps reproduces it, the comparison counts of both bubble sorts, that adjacent-swap sorts make
  one swap per inversion, and that n columns get exactly n heights for every n from 1 to 1000.
* `widget_test` (Qt Test on the offscreen platform): changing the column count keeps exactly one item per column,
  a bubble sort ends with sorted columns and the expected counters, and cancelling stops the sort.

## Usage

1. **Select** an algorithm in the list. This enables the controls.
2. (Optional) **Set** the amount of columns (50 to 500, in steps of 50 with the arrows; any value in between
   can be typed) and the delay (1 to 20 ms, waited after every comparison). Changing either reshuffles.
3. Press **sort**. While sorting, the button becomes **cancel**; afterwards it becomes **new sort**, which
   shuffles a new set of columns.

The columns are shuffled with `std::mt19937` seeded from `std::random_device`, so every run is different.

### Counters

* **Comparisons**: how many times two columns were compared.
* **Swaps**: how many times two columns were exchanged (an element is never swapped with itself).

### Algorithms

| Algorithm | Comparisons | Notes |
| --- | --- | --- |
| Bubble Sort | always n(n-1) | n passes over the whole array, no early exit |
| Recursive Bubble Sort | always n(n-1)/2 | one pass over the first n columns, then recurse on n-1 |
| Cocktail Sort | O(n²), O(n) when already sorted | passes in alternating directions until one makes no swap |
| Gnome Sort | O(n²), O(n) when already sorted | steps back after each swap |
| Quick Sort | O(n log n) on average, O(n²) worst case | Lomuto partition with the last column as pivot |
| Heap Sort | O(n log n) | builds a max-heap, then moves the maximum to the end |

For the four adjacent-swap sorts (bubble, recursive bubble, cocktail and gnome) the number of swaps equals the
number of inversions of the shuffled columns.

## Code structure

* `include/sorting_algorithms.h`: the six algorithms as plain C++ templates that report each comparison and swap
  to an observer, and the column heights (`height * i / n` for i = 1..n).
* `include/algorithms.h`, `src/algorithms.cpp`: the worker `QThread`. Its observer emits a signal for every
  comparison and swap and sleeps for the chosen delay; cancelling interrupts the sleep.
* `include/visualization.h`, `src/visualization.cpp`, `src/widget.ui`: the window, which moves the columns
  when it receives a swap.

## Examples

Click a picture to open its clip (MP4, 640 x 360, 50 s or less). Recorded with 200 columns and a 1 ms delay by
an earlier version of the app, whose counters were labelled "Array Accesses" and "Comparisions".

| Bubble Sort | Recursive Bubble Sort |
| :---: | :---: |
| [![Bubble Sort](preview/bubble-sort.png)](preview/bubble-sort.mp4) | [![Recursive Bubble Sort](preview/recursive-bubble-sort.png)](preview/recursive-bubble-sort.mp4) |
| **Cocktail Sort** | **Gnome Sort** |
| [![Cocktail Sort](preview/cocktail-sort.png)](preview/cocktail-sort.mp4) | [![Gnome Sort](preview/gnome-sort.png)](preview/gnome-sort.mp4) |
| **Quick Sort** | **Heap Sort** |
| [![Quick Sort](preview/quick-sort.png)](preview/quick-sort.mp4) | [![Heap Sort](preview/heap-sort.png)](preview/heap-sort.mp4) |

## Origin and licence

This app is [letelete/visualization-of-sorting-algorithms](https://github.com/letelete/visualization-of-sorting-algorithms)
by Bruno Kawka, included under the MIT licence in [`LICENSE`](LICENSE). Local changes: the directory layout
(`include/` instead of `includes/`), the project file name and program name (`SortingVisualization` instead of
`find`), the CMake build and tests, the algorithms moved out of the thread class, cancellable sorting, column
heights computed by index, separate comparison and swap counters, and no leaked column items.
