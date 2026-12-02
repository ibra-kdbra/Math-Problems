#include "sort_worker.hpp"

#include <chrono>
#include <utility>

// The observer handed to the algorithm: publishes each step, and paces the comparisons.
class SortWorker::Pacer {
public:
    explicit Pacer(SortWorker& worker) : worker_(worker) {}

    void compared(std::size_t i, std::size_t j)
    {
        worker_.publish(i, j, false);
        worker_.pause(false);
    }

    void swapped(std::size_t i, std::size_t j)
    {
        worker_.publish(i, j, true);
        worker_.pause(true);
    }

private:
    SortWorker& worker_;
};

SortWorker::SortWorker(sortvis::Algorithm algorithm, std::vector<double> values, int delayMs, QObject* parent)
    : QThread(parent), algorithm_(algorithm), working_(values), delayMs_(delayMs < 0 ? 0 : delayMs)
{
    published_.values = std::move(values);
}

SortWorker::~SortWorker()
{
    stop();
    wait();
}

void SortWorker::setDelay(int milliseconds)
{
    delayMs_.store(milliseconds < 0 ? 0 : milliseconds);
}

void SortWorker::stop()
{
    {
        std::lock_guard<std::mutex> lock(mutex_);
        stopRequested_ = true;
    }
    wake_.notify_all();
}

void SortWorker::setPaused(bool paused)
{
    {
        std::lock_guard<std::mutex> lock(mutex_);
        paused_ = paused;
        if (!paused)
            stepCredits_ = 0;
    }
    wake_.notify_all();
}

void SortWorker::step()
{
    {
        std::lock_guard<std::mutex> lock(mutex_);
        if (stepCredits_ < 1)
            ++stepCredits_;
    }
    wake_.notify_all();
}

bool SortWorker::paused() const
{
    std::lock_guard<std::mutex> lock(mutex_);
    return paused_;
}

SortWorker::Snapshot SortWorker::snapshot() const
{
    std::lock_guard<std::mutex> lock(mutex_);
    return published_;
}

void SortWorker::run()
{
    Pacer pacer(*this);
    try {
        sortvis::sortWith(algorithm_, working_, pacer);
        completed_.store(true);
    } catch (const Stopped&) {
        // cancelled: the published values are the permutation reached so far
    }
}

void SortWorker::publish(std::size_t i, std::size_t j, bool swap)
{
    std::lock_guard<std::mutex> lock(mutex_);
    if (swap) {
        std::swap(published_.values[i], published_.values[j]);
        ++published_.swaps;
    } else {
        ++published_.comparisons;
    }
    published_.first = static_cast<int>(i);
    published_.second = static_cast<int>(j);
    published_.lastWasSwap = swap;
    if (stopRequested_)
        throw Stopped{};
}

void SortWorker::pause(bool afterExchange)
{
    const int delay = delayMs_.load();
    std::unique_lock<std::mutex> lock(mutex_);
    if (paused_) {
        wake_.wait(lock, [this] { return stopRequested_ || !paused_ || stepCredits_ > 0; });
        if (paused_ && stepCredits_ > 0 && !stopRequested_)
            --stepCredits_;
    } else if (!afterExchange && delay > 0) {
        wake_.wait_for(lock, std::chrono::milliseconds(delay), [this] { return stopRequested_ || paused_; });
    }
    if (stopRequested_)
        throw Stopped{};
}
