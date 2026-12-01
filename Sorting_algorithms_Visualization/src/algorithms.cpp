#include "include/algorithms.h"
#include <algorithm>

struct ThreadObserver
{
    Thread& thread;
    void compare(int, int) { thread.onCompare(); }
    void swap(int i, int j) { thread.onSwap(i, j); }
};

Thread::Thread(int delayMs, int algorithm, std::vector<double> heights, QObject *parent) :
    QThread(parent),
    columnsHeight(std::move(heights)),
    sortDoneDelay(columnsHeight.size() >= 300 ? 2 : 5),
    sortDelay(delayMs),
    sortWith(algorithm)
{
}

void Thread::run()
{
    try
    {
        ThreadObserver observer{*this};
        if (sortWith >= 0 && sortWith < sorting::ALGORITHM_COUNT)
            sorting::sort(static_cast<sorting::Algorithm>(sortWith), columnsHeight, observer);
        Sorted();
    }
    catch (const Interrupted&)
    {
        // cancelled by the user or by the window closing
    }
}

void Thread::pause(int ms)
{
    const int slice = 10;
    for (int slept = 0; slept < ms; slept += slice)
    {
        if (isInterruptionRequested())
            throw Interrupted();
        msleep(static_cast<unsigned long>(std::min(slice, ms - slept)));
    }
    if (isInterruptionRequested())
        throw Interrupted();
}

void Thread::onCompare()
{
    comparisons++;
    emit compared(comparisons);
    pause(sortDelay);
}

void Thread::onSwap(int i, int j)
{
    emit swapped(i, j);
}

void Thread::Sorted()
{
    const int amount = static_cast<int>(columnsHeight.size());
    for (int i = 0; i < amount; i++)
    {
        emit sortDone(i);
        pause(sortDoneDelay);
    }
    emit changeButtonStatus(2);
}
