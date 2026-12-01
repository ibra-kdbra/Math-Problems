// Tests for the sorting algorithms and the column heights, without Qt or a display.
// Every algorithm must sort, report each swap it makes (the window replays the swaps on its columns)
// and count comparisons as documented.

#include "include/sorting_algorithms.h"

#include <algorithm>
#include <cstdio>
#include <random>
#include <string>
#include <vector>

static int failures = 0;

#define CHECK(condition, ...) do {                                  \
    if (!(condition)) {                                             \
        ++failures;                                                 \
        std::printf("FAIL  ");                                      \
        std::printf(__VA_ARGS__);                                   \
        std::printf("\n");                                          \
    }                                                               \
} while (0)

// Replays every reported swap on a shadow copy and counts the steps
struct RecordingObserver
{
    std::vector<double> shadow;
    long comparisons = 0;
    long swaps = 0;
    bool selfSwap = false;
    bool badIndex = false;

    void compare(int i, int j)
    {
        ++comparisons;
        badIndex = badIndex || !valid(i) || !valid(j);
    }
    void swap(int i, int j)
    {
        ++swaps;
        selfSwap = selfSwap || i == j;
        if (!valid(i) || !valid(j)) { badIndex = true; return; }
        std::swap(shadow[static_cast<std::size_t>(i)], shadow[static_cast<std::size_t>(j)]);
    }
    bool valid(int i) const { return i >= 0 && i < static_cast<int>(shadow.size()); }
};

static long inversions(const std::vector<double>& values)
{
    long count = 0;
    for (std::size_t i = 0; i < values.size(); ++i)
        for (std::size_t j = i + 1; j < values.size(); ++j)
            count += values[i] > values[j];
    return count;
}

static const char* NAMES[] = {"bubble", "recursive bubble", "cocktail", "gnome", "quick", "heap"};

static void checkAlgorithm(int algorithm, const std::vector<double>& input, const std::string& label)
{
    std::vector<double> values = input;
    RecordingObserver observer;
    observer.shadow = input;
    sorting::sort(static_cast<sorting::Algorithm>(algorithm), values, observer);

    const char* name = NAMES[algorithm];
    const long n = static_cast<long>(input.size());
    CHECK(std::is_sorted(values.begin(), values.end()), "%s sort, %s: result is not sorted", name, label.c_str());
    CHECK(std::is_permutation(values.begin(), values.end(), input.begin()), "%s sort, %s: values changed",
          name, label.c_str());
    CHECK(observer.shadow == values, "%s sort, %s: the reported swaps do not reproduce the result", name,
          label.c_str());
    CHECK(!observer.selfSwap, "%s sort, %s: reported a swap of an element with itself", name, label.c_str());
    CHECK(!observer.badIndex, "%s sort, %s: reported an index out of range", name, label.c_str());

    const auto algo = static_cast<sorting::Algorithm>(algorithm);
    if (algo == sorting::Algorithm::Bubble)
    {
        CHECK(observer.comparisons == (n > 0 ? n * (n - 1) : 0), "bubble sort, %s: %ld comparisons, expected n(n-1)",
              label.c_str(), observer.comparisons);
    }
    if (algo == sorting::Algorithm::RecursiveBubble)
    {
        CHECK(observer.comparisons == (n > 0 ? n * (n - 1) / 2 : 0),
              "recursive bubble sort, %s: %ld comparisons, expected n(n-1)/2", label.c_str(), observer.comparisons);
    }
    if (algo == sorting::Algorithm::Bubble || algo == sorting::Algorithm::RecursiveBubble ||
        algo == sorting::Algorithm::Cocktail || algo == sorting::Algorithm::Gnome)
    {
        // adjacent-swap sorts remove exactly one inversion per swap
        CHECK(observer.swaps == inversions(input), "%s sort, %s: %ld swaps, expected %ld inversions", name,
              label.c_str(), observer.swaps, inversions(input));
    }
}

int main()
{
    std::vector<std::pair<std::string, std::vector<double>>> inputs = {
        {"empty", {}},
        {"one element", {3}},
        {"two sorted", {1, 2}},
        {"two reversed", {2, 1}},
        {"all equal", std::vector<double>(30, 7.0)},
        {"duplicates", {3, 1, 2, 3, 1, 2, 3, 1, 2, 2}},
    };
    std::vector<double> ascending, descending;
    for (int i = 1; i <= 50; ++i)
    {
        ascending.push_back(i);
        descending.push_back(51 - i);
    }
    inputs.push_back({"sorted (50)", ascending});
    inputs.push_back({"reversed (50)", descending});
    std::mt19937 generator(20261130);
    for (int n : {3, 17, 100, 257})
    {
        std::vector<double> values = sorting::columnHeights(n, 700.0);
        std::shuffle(values.begin(), values.end(), generator);
        inputs.push_back({"shuffled (" + std::to_string(n) + ")", values});
    }

    for (int algorithm = 0; algorithm < sorting::ALGORITHM_COUNT; ++algorithm)
        for (const auto& input : inputs)
            checkAlgorithm(algorithm, input.second, input.first);

    // Exactly n distinct heights for every column count, the last one equal to the scene height
    // (the old loop that added height / n repeatedly gave n - 1 heights for 221 of the counts 50..500)
    int wrongCounts = 0;
    for (const double height : {700.0, 668.0, 1.0})
    {
        for (int n = 1; n <= 1000; ++n)
        {
            const std::vector<double> heights = sorting::columnHeights(n, height);
            const bool ok = static_cast<int>(heights.size()) == n && heights.back() == height && heights.front() > 0 &&
                            std::adjacent_find(heights.begin(), heights.end(),
                                               [](double a, double b) { return !(a < b); }) == heights.end();
            wrongCounts += !ok;
        }
    }
    CHECK(wrongCounts == 0, "column heights: %d of 3000 column counts are wrong", wrongCounts);
    CHECK(sorting::columnHeights(0, 700.0).empty(), "no heights for 0 columns");

    std::printf("%d failure(s) in %zu inputs x %d algorithms and the column heights\n", failures, inputs.size(),
                sorting::ALGORITHM_COUNT);
    return failures == 0 ? 0 : 1;
}
