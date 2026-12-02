#pragma once

#include "params.h"
#include "utils.h"
#include "worker_thread.h"

#include <atomic>
#include <cstddef>
#include <memory>
#include <mutex>
#include <string>
#include <vector>

class Worker
{
public:
    Worker();

    // Hint pass: iterates the starting point of every pixel and keeps the ones
    // whose orbit escapes between p.min_depth and p.depth iterations.
    // Replaces the current hints and returns how many were found.
    std::size_t calculate_hints(int num_threads);

    // Hint files are raw arrays of (re, im) pairs of little-endian doubles.
    // Both functions return false (and print why) on failure; on failure
    // read_hints_from_file leaves the current hints unchanged.
    bool read_hints_from_file(const std::string& filename);
    bool save_hints_to_file(const std::string& filename) const;

    // Samples orbits around the hints with num_threads threads and adds them to
    // the per-pixel hit counts. Returns false, without starting any thread, if
    // there are no hints or num_threads < 1.
    bool computation(int num_threads);

    // Writes the histogram-equalised image as a BMP, creating the parent
    // directories if needed. Returns false if the file could not be written.
    bool save_image(const std::string& path) const;

    const std::vector<Complex>& get_hints() const { return hints; }
    const std::vector<long>& get_points() const { return points; }

private:
    std::mutex mu;
    std::vector<Complex> hints;
    std::vector<long> points;

    int calculate_value(double x, double y) const;
    bool good_point(double x, double y) const;
    void calculate_hint_rows(std::atomic<int>& next_row, int& rows_done);
    void update_points_from_thread(const WorkerThread& t);
};

// Histogram equalisation, weighted by hits: the pixels sorted by hit count are
// cut into 255 groups that each hold about 1/255 of all hits. The returned
// breakpoints are the hit counts at the cuts, in ascending order.
long calculate_histogram_interval(const std::vector<long>& v);
std::vector<long> histogram_breakpoints(const std::vector<long>& points);

// Number of breakpoints below val, clamped to [0, 255]. save_image() draws
// the pixel with grey 255 - level, so empty pixels are white.
int histogram_level(long val, const std::vector<long>& breakpoints);
