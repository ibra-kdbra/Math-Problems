// Properties of the six algorithms and of the column heights, checked without Qt.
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
    return a == Algorithm::Bubble || a == Algorithm::RecursiveBubble || a == Algorithm::Cocktail || a == Algorithm::Gnome;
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
            if (label == "ascending" && (info.algorithm == sortvis::Algorithm::Cocktail || info.algorithm == sortvis::Algorithm::Gnome))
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
    for (int t = 0; t < trials; ++t) {
        std::vector<double> v = sortvis::rampHeights(n);
        std::shuffle(v.begin(), v.end(), rng);
        inversionSum += static_cast<double>(inversions(v));
        Recorder<double> r;
        r.replay = v;
        sortvis::sortWith(sortvis::Algorithm::Quick, v, r);
        quickSum += static_cast<double>(r.comparisons);
    }
    double harmonic = 0.0;
    for (std::size_t k = 1; k <= n; ++k)
        harmonic += 1.0 / static_cast<double>(k);
    const double expectedInversions = n * (n - 1) / 4.0;
    const double expectedQuick = 2.0 * (n + 1) * harmonic - 4.0 * n;
    const double meanInversions = inversionSum / trials;
    const double meanQuick = quickSum / trials;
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
}

}  // namespace

int main()
{
    testAllInputs();
    testDeepInputs();
    testAverageCounts();
    testAbandonedSortIsAPermutation();
    testRampHeights();
    testAlgorithmTable();
    std::printf("%d of %d checks failed\n", failures, checks);
    return failures == 0 ? 0 : 1;
}
