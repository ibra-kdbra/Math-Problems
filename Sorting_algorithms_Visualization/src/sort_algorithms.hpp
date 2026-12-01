// Sorting algorithms written against a small "probe" interface, so that every comparison and every
// exchange of two positions can be observed. Nothing here depends on Qt: the window plugs in an
// observer that publishes each step and waits, the tests plug in one that records and replays them.
//
// An observer is any object with two member functions:
//     void compared(std::size_t i, std::size_t j);   // values[i] and values[j] were compared
//     void swapped(std::size_t i, std::size_t j);    // values[i] and values[j] were exchanged (i != j)
// swapped() is called after the exchange. Either function may throw to abandon the sort; the
// vector is then still a permutation of its input, because each exchange is complete before the
// observer hears about it.
#pragma once

#include <algorithm>
#include <array>
#include <cstddef>
#include <optional>
#include <string_view>
#include <utility>
#include <vector>

namespace sortvis {

enum class Algorithm { Bubble, RecursiveBubble, Cocktail, Gnome, Quick, Heap, Insertion, Selection, Shell, Comb };

struct AlgorithmInfo {
    Algorithm algorithm;
    std::string_view title;    // shown in the window
    std::string_view option;   // accepted by --algorithm
    std::string_view summary;  // one line under the list: how many comparisons it makes
};

inline constexpr std::array<AlgorithmInfo, 10> kAlgorithms{{
    {Algorithm::Bubble, "Bubble Sort", "bubble", "Always n(n-1) comparisons; swaps = inversions."},
    {Algorithm::RecursiveBubble, "Recursive Bubble Sort", "recursive-bubble",
     "Always n(n-1)/2 comparisons; swaps = inversions."},
    {Algorithm::Cocktail, "Cocktail Sort", "cocktail",
     "Bubble passes in both directions; n-1 comparisons on sorted input, O(n^2) otherwise."},
    {Algorithm::Gnome, "Gnome Sort", "gnome",
     "Walks right, steps back after each swap; at most 2 inv + n-1 comparisons."},
    {Algorithm::Quick, "Quick Sort", "quick",
     "Lomuto partition around the last column: about 1.39 n log2 n comparisons on average, n(n-1)/2 on sorted input."},
    {Algorithm::Heap, "Heap Sort", "heap", "Builds a max-heap, then moves the maximum to the end: at most 2n log2 n + 2n comparisons."},
    {Algorithm::Insertion, "Insertion Sort", "insertion",
     "Moves each column left into place: inv + n-1 comparisons at most; swaps = inversions."},
    {Algorithm::Selection, "Selection Sort", "selection",
     "Always n(n-1)/2 comparisons but at most n-1 swaps: one per column."},
    {Algorithm::Shell, "Shell Sort", "shell",
     "Insertion sort over shrinking gaps (701, 301, 132, 57, 23, 10, 4, 1): far fewer swaps than insertion sort."},
    {Algorithm::Comb, "Comb Sort", "comb",
     "Bubble passes over a gap that shrinks by the factor 1.3 until it reaches 1."},
}};

inline std::optional<Algorithm> algorithmFromOption(std::string_view option)
{
    for (const AlgorithmInfo& info : kAlgorithms)
        if (info.option == option)
            return info.algorithm;
    return std::nullopt;
}

// How the columns are arranged before the sort.
enum class Order { Random, Reversed, NearlySorted, FewUnique, Sorted };

struct OrderInfo {
    Order order;
    std::string_view title;   // shown in the window
    std::string_view option;  // accepted by --order
};

inline constexpr std::array<OrderInfo, 5> kOrders{{
    {Order::Random, "Random", "random"},
    {Order::Reversed, "Reversed", "reversed"},
    {Order::NearlySorted, "Nearly sorted", "nearly-sorted"},
    {Order::FewUnique, "Few unique heights", "few-unique"},
    {Order::Sorted, "Already sorted", "sorted"},
}};

inline std::optional<Order> orderFromOption(std::string_view option)
{
    for (const OrderInfo& info : kOrders)
        if (info.option == option)
            return info.order;
    return std::nullopt;
}

// Number of distinct heights of Order::FewUnique (fewer when there are fewer columns).
inline constexpr std::size_t kFewUniqueLevels = 5;

// Heights of n columns forming a staircase: column k (1-based) is k/n of `top`. Each height is
// computed from its index (never by repeated addition), so there are always exactly n distinct
// heights and the last one is exactly `top`.
inline std::vector<double> rampHeights(std::size_t n, double top = 1.0)
{
    std::vector<double> heights(n);
    for (std::size_t k = 1; k <= n; ++k)
        heights[k - 1] = top * (static_cast<double>(k) / static_cast<double>(n));
    return heights;
}

// The column heights in the requested order. All orders use the staircase heights of rampHeights,
// except FewUnique, which has kFewUniqueLevels equally spaced heights (each used about n/5 times).
// `rng` is any UniformRandomBitGenerator.
template <typename Rng>
std::vector<double> makeColumns(Order order, std::size_t n, Rng& rng)
{
    std::vector<double> heights = rampHeights(n);
    switch (order) {
    case Order::Random:
        std::shuffle(heights.begin(), heights.end(), rng);
        break;
    case Order::Reversed:
        std::reverse(heights.begin(), heights.end());
        break;
    case Order::NearlySorted:
        // About one column in ten is displaced by up to four places.
        for (std::size_t k = 0; k < n / 10 + (n > 1 ? 1 : 0); ++k) {
            const std::size_t i = static_cast<std::size_t>(rng() % n);
            const std::size_t j = std::min(n - 1, i + 1 + static_cast<std::size_t>(rng() % 4));
            std::swap(heights[i], heights[j]);
        }
        break;
    case Order::FewUnique: {
        const std::size_t levels = std::min(n, kFewUniqueLevels);
        for (std::size_t k = 0; k < n; ++k)
            heights[k] = static_cast<double>(k * levels / n + 1) / static_cast<double>(levels);
        std::shuffle(heights.begin(), heights.end(), rng);
        break;
    }
    case Order::Sorted:
        break;
    }
    return heights;
}

// The vector being sorted, seen through the observer: algorithms only touch values via less()
// and exchange().
template <typename T, typename Observer>
class Probe {
public:
    Probe(std::vector<T>& values, Observer& observer) : values_(values), observer_(observer) {}

    std::size_t size() const { return values_.size(); }

    // true when values[i] < values[j]
    bool less(std::size_t i, std::size_t j)
    {
        observer_.compared(i, j);
        return values_[i] < values_[j];
    }

    void exchange(std::size_t i, std::size_t j)
    {
        using std::swap;
        swap(values_[i], values_[j]);
        observer_.swapped(i, j);
    }

private:
    std::vector<T>& values_;
    Observer& observer_;
};

namespace detail {

// One left-to-right pass over the first `end` positions, exchanging neighbours that are out of order.
template <typename P>
void bubblePass(P& p, std::size_t end)
{
    for (std::size_t j = 0; j + 1 < end; ++j)
        if (p.less(j + 1, j))
            p.exchange(j, j + 1);
}

// The textbook version without any shortcut: n full passes, n(n-1) comparisons whatever the input.
template <typename P>
void bubble(P& p)
{
    for (std::size_t pass = 0; pass < p.size(); ++pass)
        bubblePass(p, p.size());
}

// After one pass over the first `end` positions the largest of them sits at end-1, so the rest of
// the problem is the same sort on end-1 positions: (n-1) + (n-2) + ... + 1 = n(n-1)/2 comparisons.
template <typename P>
void recursiveBubble(P& p, std::size_t end)
{
    if (end < 2)
        return;
    bubblePass(p, end);
    recursiveBubble(p, end - 1);
}

// Bubble passes in alternating directions over the still unsorted window [lo, hi). A forward pass
// leaves everything after its last exchange in place, a backward pass everything before its last
// exchange, so the window shrinks to the last exchange; a pass without exchanges ends the sort.
template <typename P>
void cocktail(P& p)
{
    std::size_t lo = 0;
    std::size_t hi = p.size();
    while (hi > lo + 1) {
        std::size_t boundary = lo;  // stays lo when nothing moves
        for (std::size_t j = lo; j + 1 < hi; ++j) {
            if (p.less(j + 1, j)) {
                p.exchange(j, j + 1);
                boundary = j + 1;
            }
        }
        hi = boundary;
        if (hi <= lo + 1)
            break;

        boundary = hi;  // stays hi when nothing moves
        for (std::size_t j = hi - 1; j > lo; --j) {
            if (p.less(j, j - 1)) {
                p.exchange(j - 1, j);
                boundary = j;
            }
        }
        lo = boundary;
    }
}

// The gnome walks right while its two neighbours are in order; when they are not it exchanges them
// and steps back one place to check the element it just moved.
template <typename P>
void gnome(P& p)
{
    std::size_t pos = 1;
    while (pos < p.size()) {
        if (pos > 0 && p.less(pos, pos - 1)) {
            p.exchange(pos - 1, pos);
            --pos;
        } else {
            ++pos;
        }
    }
}

// Lomuto partition of [lo, hi] around the pivot at hi. Elements smaller than the pivot are
// gathered at the front; the pivot then moves just after them, to its final position.
template <typename P>
std::size_t lomutoPartition(P& p, std::size_t lo, std::size_t hi)
{
    std::size_t store = lo;
    for (std::size_t j = lo; j < hi; ++j) {
        if (p.less(j, hi)) {
            if (store != j)
                p.exchange(store, j);
            ++store;
        }
    }
    if (store != hi)
        p.exchange(store, hi);
    return store;
}

// Sorts [lo, hi). Recursing into the smaller part and looping on the larger keeps the stack depth
// logarithmic even when the pivot choice degenerates (sorted input).
template <typename P>
void quick(P& p, std::size_t lo, std::size_t hi)
{
    while (hi > lo + 1) {
        const std::size_t pivot = lomutoPartition(p, lo, hi - 1);
        if (pivot - lo < hi - pivot - 1) {
            quick(p, lo, pivot);
            lo = pivot + 1;
        } else {
            quick(p, pivot + 1, hi);
            hi = pivot;
        }
    }
}

// Restores the max-heap property below `root` in the heap stored in [0, end): children of k are
// 2k+1 and 2k+2.
template <typename P>
void siftDown(P& p, std::size_t root, std::size_t end)
{
    for (;;) {
        std::size_t child = 2 * root + 1;
        if (child >= end)
            return;
        if (child + 1 < end && p.less(child, child + 1))
            ++child;
        if (!p.less(root, child))
            return;
        p.exchange(root, child);
        root = child;
    }
}

template <typename P>
void heap(P& p)
{
    const std::size_t n = p.size();
    for (std::size_t k = n / 2; k-- > 0;)
        siftDown(p, k, n);
    // The maximum is at the root: move it behind the heap and repair the smaller heap.
    for (std::size_t end = n; end-- > 1;) {
        p.exchange(0, end);
        siftDown(p, 0, end);
    }
}

// Moves each column to the left until its left neighbour is not larger. Every exchange removes one
// inversion; the walk stops at the left edge without a further comparison.
template <typename P>
void insertion(P& p)
{
    for (std::size_t i = 1; i < p.size(); ++i)
        for (std::size_t j = i; j > 0 && p.less(j, j - 1); --j)
            p.exchange(j - 1, j);
}

// Finds the smallest of the unsorted columns with n-1-i comparisons and exchanges it to the front.
template <typename P>
void selection(P& p)
{
    for (std::size_t i = 0; i + 1 < p.size(); ++i) {
        std::size_t smallest = i;
        for (std::size_t j = i + 1; j < p.size(); ++j)
            if (p.less(j, smallest))
                smallest = j;
        if (smallest != i)
            p.exchange(i, smallest);
    }
}

// Insertion sort over the columns a gap apart, for a shrinking sequence of gaps. The gaps are
// Ciura's empirically good sequence 1, 4, 10, 23, 57, 132, 301, 701, continued by 2.25 times the
// previous gap for more than 1000 columns.
inline std::vector<std::size_t> shellGaps(std::size_t n)
{
    std::vector<std::size_t> gaps = {1, 4, 10, 23, 57, 132, 301, 701};
    while (gaps.back() * 9 / 4 < n)
        gaps.push_back(gaps.back() * 9 / 4);
    std::vector<std::size_t> used;
    for (auto it = gaps.rbegin(); it != gaps.rend(); ++it)
        if (*it < n || *it == 1)
            used.push_back(*it);
    return used;
}

template <typename P>
void shell(P& p)
{
    for (const std::size_t gap : shellGaps(p.size()))
        for (std::size_t i = gap; i < p.size(); ++i)
            for (std::size_t j = i; j >= gap && p.less(j, j - gap); j -= gap)
                p.exchange(j - gap, j);
}

// Bubble passes comparing columns a gap apart; the gap shrinks by 1.3 per pass, down to 1, and the
// sort ends after a pass with gap 1 that exchanges nothing.
template <typename P>
void comb(P& p)
{
    const std::size_t n = p.size();
    std::size_t gap = n;
    bool exchanged = true;
    while (gap > 1 || exchanged) {
        gap = std::max<std::size_t>(1, gap * 10 / 13);
        exchanged = false;
        for (std::size_t i = 0; i + gap < n; ++i) {
            if (p.less(i + gap, i)) {
                p.exchange(i, i + gap);
                exchanged = true;
            }
        }
    }
}

}  // namespace detail

// Sorts `values` in ascending order with the chosen algorithm, reporting every step to `observer`.
template <typename T, typename Observer>
void sortWith(Algorithm algorithm, std::vector<T>& values, Observer& observer)
{
    Probe<T, Observer> p(values, observer);
    switch (algorithm) {
    case Algorithm::Bubble:
        detail::bubble(p);
        break;
    case Algorithm::RecursiveBubble:
        detail::recursiveBubble(p, p.size());
        break;
    case Algorithm::Cocktail:
        detail::cocktail(p);
        break;
    case Algorithm::Gnome:
        detail::gnome(p);
        break;
    case Algorithm::Quick:
        detail::quick(p, 0, p.size());
        break;
    case Algorithm::Heap:
        detail::heap(p);
        break;
    case Algorithm::Insertion:
        detail::insertion(p);
        break;
    case Algorithm::Selection:
        detail::selection(p);
        break;
    case Algorithm::Shell:
        detail::shell(p);
        break;
    case Algorithm::Comb:
        detail::comb(p);
        break;
    }
}

}  // namespace sortvis
