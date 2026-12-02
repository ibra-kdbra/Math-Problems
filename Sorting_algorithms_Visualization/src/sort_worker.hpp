// Runs one sort on a background thread at a watchable pace.
//
// The algorithm works on a private copy of the column heights. After every step it updates a
// published copy under a mutex (exchange the same two values, bump a counter, remember the pair)
// and after every comparison it waits for the chosen delay. The window polls snapshot() once per
// frame, so the GUI thread never touches the vector the algorithm is sorting and no event queue
// fills up with one message per step.
//
// Pausing is cooperative too: while paused, the worker waits after every comparison and every
// exchange; step() lets it perform exactly one more of them.
//
// Cancellation is cooperative: stop() sets a flag and wakes the waiting thread; the observer then
// throws at the next step, the sort unwinds and run() returns.
#pragma once

#include "sort_algorithms.hpp"

#include <QThread>

#include <atomic>
#include <condition_variable>
#include <cstdint>
#include <mutex>
#include <vector>

class SortWorker : public QThread {
    Q_OBJECT

public:
    struct Snapshot {
        std::vector<double> values;
        std::uint64_t comparisons = 0;
        std::uint64_t swaps = 0;
        // the two positions of the latest step (both -1 before the first one)
        int first = -1;
        int second = -1;
        bool lastWasSwap = false;
    };

    SortWorker(sortvis::Algorithm algorithm, std::vector<double> values, int delayMs, QObject* parent = nullptr);
    ~SortWorker() override;  // stops and joins the thread

    // Thread-safe; may be called while sorting. The new delay applies from the next comparison.
    void setDelay(int milliseconds);
    // Thread-safe; returns at once. Use wait() to join.
    void stop();
    // Thread-safe. While paused the sort stops after the current step (a comparison or an exchange).
    void setPaused(bool paused);
    // Thread-safe. Lets a paused sort perform one step; remembered when called before the sort waits.
    void step();
    bool paused() const;

    Snapshot snapshot() const;
    bool completed() const { return completed_.load(); }  // true when the sort ran to the end

protected:
    void run() override;

private:
    struct Stopped {};  // thrown through the algorithm to abandon it
    class Pacer;

    void publish(std::size_t i, std::size_t j, bool swap);
    // Called after every step: waits while paused (consuming one step credit), else after a
    // comparison for the delay.
    void pause(bool afterExchange);

    const sortvis::Algorithm algorithm_;
    std::vector<double> working_;  // owned by the worker thread while it runs

    mutable std::mutex mutex_;
    std::condition_variable wake_;
    bool stopRequested_ = false;  // guarded by mutex_
    bool paused_ = false;         // guarded by mutex_
    int stepCredits_ = 0;         // guarded by mutex_
    Snapshot published_;          // guarded by mutex_

    std::atomic<int> delayMs_;
    std::atomic<bool> completed_{false};
};
