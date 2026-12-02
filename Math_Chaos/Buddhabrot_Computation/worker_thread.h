#pragma once

#include "params.h"
#include "utils.h"

#include <atomic>
#include <cstddef>
#include <random>
#include <thread>
#include <unordered_map>
#include <vector>

/* Thread to compute sets of points that contribute to the final image.
   Each thread is seeded with its id, so a run with the same parameters,
   hints and thread count always produces the same image. */
class WorkerThread {
public:
    // Throws std::invalid_argument if hints is empty.
    WorkerThread(int id, const std::vector<Complex>& hints);
    ~WorkerThread();
    WorkerThread(const WorkerThread&) = delete;
    WorkerThread& operator=(const WorkerThread&) = delete;

    void start();
    void finish();
    int samples_done() const { return samples_so_far; }

    std::unordered_map<int, unsigned long> point_map;

private:
    const std::vector<Complex>& hints;
    std::atomic<int> samples_so_far;
    std::mt19937 mt;
    std::uniform_real_distribution<double> dist;
    std::uniform_int_distribution<std::size_t> hint_dist;
    std::thread t;

    void record(const Complex& o);
    Complex get_rand();
    bool iteration();
    void compute();
};
