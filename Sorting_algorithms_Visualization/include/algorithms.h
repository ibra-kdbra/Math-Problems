#ifndef THREAD_H
#define THREAD_H

#include <QThread>
#include <QtWidgets>

#include <vector>

#include "sorting_algorithms.h"

// Runs one of the algorithms of sorting_algorithms.h on a copy of the column heights and reports every
// step to the window: compared(count) after each comparison, swapped(i, j) after each exchange. It sleeps
// for the chosen delay after every comparison so that the sort can be watched.
class Thread : public QThread
{
    Q_OBJECT
public:
    Thread(int delayMs, int algorithm, std::vector<double> columnsHeight, QObject* parent = nullptr);

signals:
    void compared(int comparisons);
    void swapped(int i, int j);
    void sortDone(int column);
    void changeButtonStatus(int state);

protected:
    void run() override;

private:
    std::vector<double> columnsHeight;
    int sortDoneDelay;
    int sortDelay;
    int sortWith;
    int comparisons = 0;

    // Thrown by pause() to unwind the (possibly recursive) sort when interruption is requested.
    struct Interrupted {};
    // Sleeps for ms milliseconds in short slices; stops the sort if interruption was requested.
    void pause(int ms);

    // Observer passed to the algorithms
    friend struct ThreadObserver;
    void onCompare();
    void onSwap(int i, int j);

    // Colours the columns green one after another once the sort is finished
    void Sorted();
};

#endif // THREAD_H
