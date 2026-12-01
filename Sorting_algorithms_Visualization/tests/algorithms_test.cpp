// Properties of the ten algorithms, of the initial orders and of the column heights, checked without Qt.
//
// A recording observer keeps its own copy of the input and applies every reported exchange to it,
// so the test also proves that the steps the window animates lead exactly to the sorted result.

#include "sort_algorithms.hpp"

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <random>
#include <set>
#include <stdexcept>
#include <string>
#include <vector>

namespace {

int failures = 0;
int checks = 0;

void check(bool ok, const std::string& what)
{
    ++checks;
    if (!ok) {
        ++failures;
        std::printf("FAILED: %s\n", what.c_str());
    }
}

template <typename T>
struct Recorder {
    std::vector<T> replay;  // the input, with every reported exchange applied
    std::uint64_t comparisons = 0;
    std::uint64_t swaps = 0;
    bool selfExchange = false;
    bool outOfRange = false;
    std::uint64_t stopAfter = UINT64_MAX;  // throw once this many steps were reported

    void compared(std::size_t i, std::size_t j)
    {
        ++comparisons;
        outOfRange = outOfRange || i >= replay.size() || j >= replay.size();
        maybeStop();
    }

    void swapped(std::size_t i, std::size_t j)
    {
        ++swaps;
        selfExchange = selfExchange || i == j;
        if (i >= replay.size() || j >= replay.size()) {
            outOfRange = true;
        } else {
            std::swap(replay[i], replay[j]);
        }
        maybeStop();
    }

    void maybeStop()
    {
        if (comparisons + swaps >= stopAfter)
            throw std::runtime_error("stop");
    }
};

template <typename T>
std::uint64_t inversions(const std::vector<T>& v)
{
    std::uint64_t count = 0;
    for (std::size_t i = 0; i < v.size(); ++i)
        for (std::size_t j = i + 1; j < v.size(); ++j)
            count += v[j] < v[i] ? 1 : 0;
    return count;
}

std::string nameOf(sortvis::Algorithm algorithm)
{
    for (const auto& info : sortvis::kAlgorithms)
        if (info.algorithm == algorithm)
            return std::string(info.title);
    return "?";
}

bool isAdjacentExchangeSort(sortvis::Algorithm a)
{
    using sortvis::Algorithm;
    return a == Algorithm::Bubble || a == Algorithm::RecursiveBubble || a == Algorithm::Cocktail || a == Algorithm::Gnome ||
           a == Algorithm::Insertion;
}

template <typename T>
Recorder<T> runChecked(sortvis::Algorithm algorithm, const std::vector<T>& input, const std::string& label)
{
    std::vector<T> values = input;
    Recorder<T> recorder;
    recorder.replay = input;
    sortvis::sortWith(algorithm, values, recorder);

    const std::string tag = nameOf(algorithm) + ", " + label + ": ";
    std::vector<T> expected = input;
    std::sort(expected.begin(), expected.end());
    check(values == expected, tag + "result differs from std::sort");
    check(recorder.replay == values, tag + "replaying the reported exchanges does not give the result");
    check(!recorder.selfExchange, tag + "reported an exchange of a position with itself");
    check(!recorder.outOfRange, tag + "reported a position out of range");

    const std::uint64_t n = input.size();
    if (algorithm == sortvis::Algorithm::Bubble)
        check(recorder.comparisons == n * (n == 0 ? 0 : n - 1), tag + "bubble sort must compare n(n-1) times");
    if (algorithm == sortvis::Algorithm::RecursiveBubble)
        check(recorder.comparisons == n * (n == 0 ? 0 : n - 1) / 2, tag + "recursive bubble sort must compare n(n-1)/2 times");
    if (isAdjacentExchangeSort(algorithm))
        check(recorder.swaps == inversions(input), tag + "an adjacent exchange must remove exactly one inversion");
    if (algorithm == sortvis::Algorithm::Gnome && n > 0)
        check(recorder.comparisons <= 2 * recorder.swaps + n - 1, tag + "gnome sort made more than 2 inv + n - 1 comparisons");
    if (algorithm == sortvis::Algorithm::Insertion && n > 0)
        check(recorder.comparisons <= recorder.swaps + n - 1, tag + "insertion sort made more than inv + n - 1 comparisons");
    if (algorithm == sortvis::Algorithm::Selection) {
        check(recorder.comparisons == n * (n == 0 ? 0 : n - 1) / 2, tag + "selection sort must compare n(n-1)/2 times");
        check(recorder.swaps + (n > 0 ? 1 : 0) <= n, tag + "selection sort made more than n-1 exchanges");
    }
    if (algorithm == sortvis::Algorithm::Heap && n > 1) {
        const double bound = 2.0 * n * std::log2(static_cast<double>(n)) + 2.0 * n;
        check(recorder.comparisons <= bound, tag + "heap sort made more than 2n log2 n + 2n comparisons");
    }
    return recorder;
}

std::vector<double> ascending(std::size_t n)
{
    std::vector<double> v(n);
    for (std::size_t i = 0; i < n; ++i)
        v[i] = static_cast<double>(i + 1);
    return v;
}

void testAllInputs()
{
    std::mt19937 rng(424242u);
    std::vector<std::pair<std::string, std::vector<double>>> inputs = {
        {"empty", {}},
        {"one value", {5.0}},
        {"two in order", {1.0, 2.0}},
        {"two reversed", {2.0, 1.0}},
        {"all equal", std::vector<double>(40, 3.5)},
        {"few distinct", {2, 0, 1, 2, 2, 0, 1, 0, 2, 1, 1, 0}},
        {"ascending", ascending(64)},
    };
    std::vector<double> descending = ascending(64);
    std::reverse(descending.begin(), descending.end());
    inputs.emplace_back("descending", descending);
    for (std::size_t n : {3u, 10u, 99u, 100u, 257u, 500u}) {
        std::vector<double> v = sortvis::rampHeights(n);
        std::shuffle(v.begin(), v.end(), rng);
        inputs.emplace_back("shuffled staircase of " + std::to_string(n), v);
    }
    std::uniform_int_distribution<int> small(0, 9);
    std::vector<double> repeats(300);
    for (double& x : repeats)
        x = small(rng);
    inputs.emplace_back("300 values with many repeats", repeats);

    for (const auto& info : sortvis::kAlgorithms) {
        for (const auto& [label, input] : inputs) {
            Recorder<double> r = runChecked(info.algorithm, input, label);
            if (label == "ascending" && (info.algorithm == sortvis::Algorithm::Cocktail || info.algorithm == sortvis::Algorithm::Gnome ||
                                         info.algorithm == sortvis::Algorithm::Insertion))
                check(r.comparisons == input.size() - 1 && r.swaps == 0, nameOf(info.algorithm) + ": sorted input must take one pass");
            if (label == "ascending" && info.algorithm == sortvis::Algorithm::Quick) {
                const std::uint64_t n = input.size();
                check(r.comparisons == n * (n - 1) / 2, "quick sort: sorted input is the Lomuto worst case, n(n-1)/2 comparisons");
            }
            if (label == "shuffled staircase of 500" && info.algorithm == sortvis::Algorithm::Quick) {
                const double n = 500.0;
                check(r.comparisons < 4.0 * n * std::log(n), "quick sort: far more comparisons than O(n log n) on a shuffle");
            }
        }
    }

    // Integers work as well: the algorithms only need operator<.
    std::vector<int> ints = {9, -3, 7, 7, 0, 12, -3, 5};
    for (const auto& info : sortvis::kAlgorithms)
        runChecked(info.algorithm, ints, "integers");
}

// Shell sort makes far fewer exchanges than insertion sort on a long shuffled row, and comb sort
// is close to n log n comparisons.
void testNewAlgorithmsAgainstTheirReferences()
{
    std::mt19937 rng(31337u);
    std::vector<double> v = sortvis::makeColumns(sortvis::Order::Random, 500, rng);
    Recorder<double> insertion = runChecked(sortvis::Algorithm::Insertion, v, "500 shuffled");
    Recorder<double> shell = runChecked(sortvis::Algorithm::Shell, v, "500 shuffled");
    Recorder<double> comb = runChecked(sortvis::Algorithm::Comb, v, "500 shuffled");
    check(insertion.swaps == inversions(v), "insertion sort: swaps must equal the inversions");
    check(shell.swaps * 4 < insertion.swaps, "shell sort should need under a quarter of the exchanges of insertion sort");
    check(comb.comparisons < 25.0 * 500, "comb sort made far more than O(n log n) comparisons");
    check(shell.comparisons < 25.0 * 500, "shell sort made far more than O(n log n) comparisons");

    // The gap sequence: decreasing, ends with 1, every gap below n, extended beyond 701 for big inputs.
    for (std::size_t n : {2u, 5u, 11u, 100u, 701u, 702u, 2000u, 100000u}) {
        const std::vector<std::size_t> gaps = sortvis::detail::shellGaps(n);
        bool ok = !gaps.empty() && gaps.back() == 1 && std::is_sorted(gaps.rbegin(), gaps.rend());
        for (std::size_t g : gaps)
            ok = ok && (g < n || g == 1);
        if (n > 5000)
            ok = ok && gaps.front() > 701;
        check(ok, "shell gaps for n = " + std::to_string(n));
    }
    check(sortvis::detail::shellGaps(100) == std::vector<std::size_t>({57, 23, 10, 4, 1}), "shell gaps for 100 columns");

    // Selection sort on a reversed row: n/2 exchanges, the rest of the columns are already placed.
    std::vector<double> reversed = ascending(100);
    std::reverse(reversed.begin(), reversed.end());
    Recorder<double> selection = runChecked(sortvis::Algorithm::Selection, reversed, "100 reversed");
    check(selection.swaps == 50, "selection sort of a reversed row exchanges n/2 pairs");
}

void testDeepInputs()
{
    // 5000 sorted values: quick sort hits its worst case but must keep a shallow stack; recursive
    // bubble sort recurses 2000 levels deep.
    Recorder<double> quick = runChecked(sortvis::Algorithm::Quick, ascending(5000), "5000 sorted values");
    check(quick.swaps == 0, "quick sort: sorted input needs no exchange");
    std::vector<double> reversed = ascending(2000);
    std::reverse(reversed.begin(), reversed.end());
    runChecked(sortvis::Algorithm::RecursiveBubble, reversed, "2000 reversed values");
}

// Averages over many shuffles against the textbook expectations for a random permutation:
// n(n-1)/4 inversions (each pair is out of order with probability 1/2), and 2(n+1)H(n) - 4n
// comparisons for quick sort with a Lomuto partition.
void testAverageCounts()
{
    const std::size_t n = 100;
    const int trials = 400;
    std::mt19937 rng(99u);
    double inversionSum = 0.0;
    double quickSum = 0.0;
    double selectionSwapSum = 0.0;
    for (int t = 0; t < trials; ++t) {
        std::vector<double> v = sortvis::rampHeights(n);
        std::shuffle(v.begin(), v.end(), rng);
        inversionSum += static_cast<double>(inversions(v));
        Recorder<double> r;
        r.replay = v;
        sortvis::sortWith(sortvis::Algorithm::Quick, v, r);
        quickSum += static_cast<double>(r.comparisons);

        std::vector<double> w = sortvis::rampHeights(n);
        std::shuffle(w.begin(), w.end(), rng);
        Recorder<double> selection;
        selection.replay = w;
        sortvis::sortWith(sortvis::Algorithm::Selection, w, selection);
        selectionSwapSum += static_cast<double>(selection.swaps);
    }
    double harmonic = 0.0;
    for (std::size_t k = 1; k <= n; ++k)
        harmonic += 1.0 / static_cast<double>(k);
    const double expectedInversions = n * (n - 1) / 4.0;
    const double expectedQuick = 2.0 * (n + 1) * harmonic - 4.0 * n;
    const double meanInversions = inversionSum / trials;
    const double meanQuick = quickSum / trials;
    // Selection sort exchanges unless the smallest of m columns is already first (probability 1/m):
    // sum over m = 2..n of (1 - 1/m) = n - H(n) exchanges.
    const double meanSelectionSwaps = selectionSwapSum / trials;
    check(std::fabs(meanSelectionSwaps / (n - harmonic) - 1.0) < 0.01,
          "mean selection sort exchanges " + std::to_string(meanSelectionSwaps) + ", expected " + std::to_string(n - harmonic));
    check(std::fabs(meanInversions / expectedInversions - 1.0) < 0.03,
          "mean inversions " + std::to_string(meanInversions) + ", expected " + std::to_string(expectedInversions));
    check(std::fabs(meanQuick / expectedQuick - 1.0) < 0.03,
          "mean quick sort comparisons " + std::to_string(meanQuick) + ", expected " + std::to_string(expectedQuick));
}

void testAbandonedSortIsAPermutation()
{
    std::mt19937 rng(7u);
    std::vector<double> input = sortvis::rampHeights(120);
    std::shuffle(input.begin(), input.end(), rng);
    for (const auto& info : sortvis::kAlgorithms) {
        for (std::uint64_t stopAfter : {1u, 17u, 300u, 600u}) {
            std::vector<double> values = input;
            Recorder<double> r;
            r.replay = input;
            r.stopAfter = stopAfter;
            bool stopped = false;
            try {
                sortvis::sortWith(info.algorithm, values, r);
            } catch (const std::runtime_error&) {
                stopped = true;
            }
            const std::string tag = nameOf(info.algorithm) + " stopped after " + std::to_string(stopAfter) + " steps: ";
            check(stopped, tag + "the observer's exception did not stop the sort");
            check(std::is_permutation(values.begin(), values.end(), input.begin()), tag + "values lost or duplicated");
            check(r.replay == values, tag + "reported steps do not match the array");
        }
    }
}

template <typename T>
std::size_t distinctCount(const std::vector<T>& v)
{
    return std::set<T>(v.begin(), v.end()).size();
}

void testInitialOrders()
{
    std::mt19937 rng(5u);
    for (std::size_t n : {0u, 1u, 2u, 3u, 7u, 100u, 500u}) {
        const std::vector<double> ramp = sortvis::rampHeights(n);
        const std::string tag = " with " + std::to_string(n) + " columns";
        std::vector<double> sorted = sortvis::makeColumns(sortvis::Order::Sorted, n, rng);
        check(sorted == ramp, "Order::Sorted is the staircase" + tag);
        std::vector<double> reversed = sortvis::makeColumns(sortvis::Order::Reversed, n, rng);
        check(std::is_sorted(reversed.rbegin(), reversed.rend()) && reversed.size() == n, "Order::Reversed descends" + tag);
        check(std::is_permutation(reversed.begin(), reversed.end(), ramp.begin(), ramp.end()), "Order::Reversed is a permutation" + tag);
        std::vector<double> random = sortvis::makeColumns(sortvis::Order::Random, n, rng);
        check(std::is_permutation(random.begin(), random.end(), ramp.begin(), ramp.end()), "Order::Random is a permutation" + tag);
        if (n >= 10)
            check(!std::is_sorted(random.begin(), random.end()), "Order::Random is shuffled" + tag);
        std::vector<double> nearly = sortvis::makeColumns(sortvis::Order::NearlySorted, n, rng);
        check(std::is_permutation(nearly.begin(), nearly.end(), ramp.begin(), ramp.end()), "Order::NearlySorted is a permutation" + tag);
        if (n >= 100) {
            check(!std::is_sorted(nearly.begin(), nearly.end()), "Order::NearlySorted is not sorted" + tag);
            // Few inversions: at most about 4 per displaced column.
            check(inversions(nearly) <= 4 * (n / 10 + 1), "Order::NearlySorted has few inversions" + tag);
        }
        std::vector<double> few = sortvis::makeColumns(sortvis::Order::FewUnique, n, rng);
        check(few.size() == n, "Order::FewUnique has n columns" + tag);
        check(distinctCount(few) == std::min<std::size_t>(n, sortvis::kFewUniqueLevels), "Order::FewUnique has 5 distinct heights" + tag);
        check(n == 0 || *std::max_element(few.begin(), few.end()) == 1.0, "Order::FewUnique reaches the top" + tag);
    }
    // The same seed gives the same shuffle.
    std::mt19937 a(77u), b(77u);
    check(sortvis::makeColumns(sortvis::Order::Random, 300, a) == sortvis::makeColumns(sortvis::Order::Random, 300, b),
          "equal seeds must give equal orders");

    std::set<std::string> options;
    for (const auto& info : sortvis::kOrders) {
        options.insert(std::string(info.option));
        const auto found = sortvis::orderFromOption(info.option);
        check(found && *found == info.order, "order option '" + std::string(info.option) + "' does not round-trip");
    }
    check(options.size() == sortvis::kOrders.size(), "order option names must be unique");
    check(!sortvis::orderFromOption("bogus"), "an unknown order name must be rejected");

    // Every algorithm sorts every order.
    for (const auto& algorithm : sortvis::kAlgorithms)
        for (const auto& order : sortvis::kOrders)
            runChecked(algorithm.algorithm, sortvis::makeColumns(order.order, 150, rng), std::string(order.title) + " order");
}

void testRampHeights()
{
    int wrong = 0;
    for (double top : {1.0, 700.0, 668.0, 0.3}) {
        for (std::size_t n = 1; n <= 1000; ++n) {
            const std::vector<double> h = sortvis::rampHeights(n, top);
            bool ok = h.size() == n && h.front() > 0.0 && h.back() == top;
            for (std::size_t i = 1; ok && i < n; ++i)
                ok = h[i - 1] < h[i];
            wrong += ok ? 0 : 1;
        }
    }
    check(wrong == 0, std::to_string(wrong) + " of 4000 column counts gave wrong heights");
    check(sortvis::rampHeights(0).empty(), "zero columns must give no heights");
    check(sortvis::rampHeights(4, 8.0) == std::vector<double>({2.0, 4.0, 6.0, 8.0}), "heights of 4 columns of 8");
}

void testAlgorithmTable()
{
    std::set<std::string> options;
    for (const auto& info : sortvis::kAlgorithms) {
        options.insert(std::string(info.option));
        const auto found = sortvis::algorithmFromOption(info.option);
        check(found && *found == info.algorithm, "option '" + std::string(info.option) + "' does not round-trip");
    }
    check(options.size() == sortvis::kAlgorithms.size(), "algorithm option names must be unique");
    check(!sortvis::algorithmFromOption("bogo"), "an unknown option name must be rejected");
    for (const auto& info : sortvis::kAlgorithms)
        check(!info.title.empty() && !info.summary.empty(), "every algorithm has a title and a summary");
}

}  // namespace

int main()
{
    testAllInputs();
    testNewAlgorithmsAgainstTheirReferences();
    testDeepInputs();
    testAverageCounts();
    testAbandonedSortIsAPermutation();
    testInitialOrders();
    testRampHeights();
    testAlgorithmTable();
    std::printf("%d of %d checks failed\n", failures, checks);
    return failures == 0 ? 0 : 1;
}
