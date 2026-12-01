// The six sorting algorithms of the visualization, without Qt, so that they can be tested on their own.
//
// Every algorithm sorts `values` in ascending order and reports its steps to an observer with two
// member functions:
//   void compare(int i, int j)  called before values[i] and values[j] are compared
//   void swap(int i, int j)     called after values[i] and values[j] were exchanged (never with i == j)
// The GUI's observer animates the columns and sleeps; an observer may throw to stop the sort early.

#ifndef SORTING_ALGORITHMS_H
#define SORTING_ALGORITHMS_H

#include <utility>
#include <vector>

namespace sorting {

// Order of the entries in the algorithm list of the window
enum class Algorithm {
    Bubble = 0,
    RecursiveBubble = 1,
    Cocktail = 2,
    Gnome = 3,
    Quick = 4,
    Heap = 5,
};

constexpr int ALGORITHM_COUNT = 6;

// Heights of n columns in a scene of the given height: height * i / n for i = 1..n, so exactly n distinct
// values, the last one equal to the full height. (Accumulating height / n in a loop can end one short.)
inline std::vector<double> columnHeights(int n, double height)
{
    std::vector<double> heights;
    if (n <= 0)
        return heights;
    heights.reserve(static_cast<std::size_t>(n));
    for (int i = 1; i <= n; ++i)
        heights.push_back(height * i / n);
    return heights;
}

namespace detail {

template <class Observer>
bool greater(std::vector<double>& values, int i, int j, Observer& observer)
{
    observer.compare(i, j);
    return values[static_cast<std::size_t>(i)] > values[static_cast<std::size_t>(j)];
}

template <class Observer>
void exchange(std::vector<double>& values, int i, int j, Observer& observer)
{
    if (i == j)
        return;
    std::swap(values[static_cast<std::size_t>(i)], values[static_cast<std::size_t>(j)]);
    observer.swap(i, j);
}

template <class Observer>
void recursiveBubble(std::vector<double>& values, int n, Observer& observer)
{
    if (n <= 1)
        return;
    for (int i = 0; i < n - 1; ++i)
        if (greater(values, i, i + 1, observer))
            exchange(values, i, i + 1, observer);
    recursiveBubble(values, n - 1, observer);
}

// Lomuto partition around the last element
template <class Observer>
int partition(std::vector<double>& values, int begin, int end, Observer& observer)
{
    int i = begin - 1;
    for (int j = begin; j < end; ++j)
    {
        // values[j] <= pivot
        if (!greater(values, j, end, observer))
        {
            ++i;
            exchange(values, i, j, observer);
        }
    }
    exchange(values, i + 1, end, observer);
    return i + 1;
}

template <class Observer>
void quick(std::vector<double>& values, int begin, int end, Observer& observer)
{
    if (begin >= end)
        return;
    const int pivot = partition(values, begin, end, observer);
    quick(values, begin, pivot - 1, observer);
    quick(values, pivot + 1, end, observer);
}

template <class Observer>
void heapify(std::vector<double>& values, int n, int i, Observer& observer)
{
    int largest = i;
    const int left = 2 * i + 1;
    const int right = 2 * i + 2;
    if (left < n && greater(values, left, largest, observer))
        largest = left;
    if (right < n && greater(values, right, largest, observer))
        largest = right;
    if (largest != i)
    {
        exchange(values, i, largest, observer);
        heapify(values, n, largest, observer);
    }
}

} // namespace detail

// Bubble sort without the early exit: always n(n-1) comparisons
template <class Observer>
void bubbleSort(std::vector<double>& values, Observer& observer)
{
    const int n = static_cast<int>(values.size());
    for (int pass = 0; pass < n; ++pass)
        for (int j = 0; j < n - 1; ++j)
            if (detail::greater(values, j, j + 1, observer))
                detail::exchange(values, j, j + 1, observer);
}

// One bubbling pass over the first n elements, then the same for n - 1: n(n-1)/2 comparisons
template <class Observer>
void recursiveBubbleSort(std::vector<double>& values, Observer& observer)
{
    detail::recursiveBubble(values, static_cast<int>(values.size()), observer);
}

// Bubble passes in alternating directions, stopping after a pass without swaps
template <class Observer>
void cocktailSort(std::vector<double>& values, Observer& observer)
{
    int start = 0;
    int end = static_cast<int>(values.size()) - 1;
    bool swapped = true;
    while (swapped)
    {
        swapped = false;
        for (int i = start; i < end; ++i)
            if (detail::greater(values, i, i + 1, observer))
            {
                detail::exchange(values, i, i + 1, observer);
                swapped = true;
            }
        if (!swapped)
            break;
        swapped = false;
        --end;
        for (int i = end - 1; i >= start; --i)
            if (detail::greater(values, i, i + 1, observer))
            {
                detail::exchange(values, i, i + 1, observer);
                swapped = true;
            }
        ++start;
    }
}

// Moves forward while neighbours are in order and steps back after every swap
template <class Observer>
void gnomeSort(std::vector<double>& values, Observer& observer)
{
    const int n = static_cast<int>(values.size());
    int index = 1;
    while (index < n)
    {
        if (index == 0 || !detail::greater(values, index - 1, index, observer))
            ++index;
        else
        {
            detail::exchange(values, index, index - 1, observer);
            --index;
        }
    }
}

// Quick sort with the Lomuto partition (last element as pivot)
template <class Observer>
void quickSort(std::vector<double>& values, Observer& observer)
{
    detail::quick(values, 0, static_cast<int>(values.size()) - 1, observer);
}

// Builds a max-heap, then repeatedly moves the maximum to the end
template <class Observer>
void heapSort(std::vector<double>& values, Observer& observer)
{
    const int n = static_cast<int>(values.size());
    for (int i = n / 2 - 1; i >= 0; --i)
        detail::heapify(values, n, i, observer);
    for (int i = n - 1; i > 0; --i)
    {
        detail::exchange(values, 0, i, observer);
        detail::heapify(values, i, 0, observer);
    }
}

template <class Observer>
void sort(Algorithm algorithm, std::vector<double>& values, Observer& observer)
{
    switch (algorithm)
    {
        case Algorithm::Bubble: bubbleSort(values, observer); break;
        case Algorithm::RecursiveBubble: recursiveBubbleSort(values, observer); break;
        case Algorithm::Cocktail: cocktailSort(values, observer); break;
        case Algorithm::Gnome: gnomeSort(values, observer); break;
        case Algorithm::Quick: quickSort(values, observer); break;
        case Algorithm::Heap: heapSort(values, observer); break;
    }
}

} // namespace sorting

#endif // SORTING_ALGORITHMS_H
