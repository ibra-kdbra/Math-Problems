#include "worker.h"
#include "bmp_writer.h"

#include <algorithm>
#include <chrono>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <numeric>
#include <system_error>
#include <thread>
#include <tuple>

Worker::Worker() :
    points(static_cast<std::size_t>(p.dim) * p.dim, 0)
{}

bool Worker::computation(int num_threads)
{
    if (hints.empty())
    {
        std::cerr << "error: no hints available, nothing to sample "
                     "(the hint file is empty or no pixel escaped between "
                  << p.min_depth << " and " << p.depth << " iterations)" << std::endl;
        return false;
    }
    if (num_threads < 1)
    {
        std::cerr << "error: need at least one thread" << std::endl;
        return false;
    }

    std::vector<std::unique_ptr<WorkerThread>> threads;
    for (int i=0; i<num_threads; i++)
    {
        threads.push_back(std::make_unique<WorkerThread>(i, hints));
        threads.back()->start();
    }

    // Report progress while the threads run.
    const long total = static_cast<long>(p.samples) * num_threads;
    int last_percent = -1;
    while (true)
    {
        long done = 0;
        for (const auto& t : threads)
            done += t->samples_done();
        const int percent = total > 0 ? static_cast<int>(100 * done / total) : 100;
        if (percent != last_percent)
        {
            std::cout << "\rSampling: " << percent << "%" << std::flush;
            last_percent = percent;
        }
        if (done >= total)
            break;
        std::this_thread::sleep_for(std::chrono::milliseconds(200));
    }
    std::cout << std::endl;

    for (auto& t : threads)
    {
        t->finish();
        update_points_from_thread(*t);
    }
    return true;
}


bool Worker::save_hints_to_file(const std::string& filename) const
{
    std::ofstream ofile(filename, std::ios::binary);
    for (auto const& value : hints)
    {
        const double v[2] = {value.r, value.i};
        ofile.write(reinterpret_cast<const char*>(v), sizeof v);
    }
    ofile.close();
    if (ofile.fail())
    {
        std::cerr << "error: could not write hint file " << filename << std::endl;
        return false;
    }
    return true;
}

bool Worker::read_hints_from_file(const std::string& filename)
{
    constexpr std::streamoff record_size = 2 * sizeof(double);

    std::ifstream ifile(filename, std::ios::binary | std::ios::ate);
    if (!ifile.is_open())
    {
        std::cerr << "Hint file " << filename << " not found." << std::endl;
        return false;
    }

    const std::streamoff size = ifile.tellg();
    if (size <= 0 || size % record_size != 0)
    {
        std::cerr << "error: hint file " << filename << " has " << size
                  << " bytes; expected a positive multiple of " << record_size << std::endl;
        return false;
    }

    ifile.seekg(0);
    std::vector<Complex> loaded;
    loaded.reserve(static_cast<std::size_t>(size / record_size));
    double v[2];
    while (ifile.read(reinterpret_cast<char*>(v), sizeof v))
    {
        loaded.emplace_back(v[0], v[1]);
    }
    if (static_cast<std::streamoff>(loaded.size()) != size / record_size)
    {
        std::cerr << "error: could not read hint file " << filename << std::endl;
        return false;
    }

    hints = std::move(loaded);
    return true;
}

int Worker::calculate_value(double x, double y) const
{
    Complex co {0.0, 0.0};
    Complex o {x, y};

    int iterations = p.depth;
    int escaped_after = 0;

    while (escaped_after < iterations && !escaped(co))
    {
        recurse(co, o);
        escaped_after++;
    }

    return escaped_after;
}

bool Worker::good_point(double x, double y) const
{
    auto val = calculate_value(x, y);
    return p.min_depth < val && val < p.depth;
}

void Worker::calculate_hint_rows(std::atomic<int>& next_row, int& rows_done)
{
    std::vector<Complex> found;

    for (int r = next_row++; r < p.dim; r = next_row++)
    {
        const double y = get_y(r);
        for (int c=0; c<p.dim; c++)
        {
            const double x = get_x(c);
            if (good_point(x, y))
            {
                found.emplace_back(x, y);
            }
        }

        std::lock_guard<std::mutex> lk(mu);
        const int done = ++rows_done;
        const int percent = 100 * done / p.dim;
        if (percent != 100 * (done - 1) / p.dim)
        {
            std::cout << "\rHint pass: " << percent << "%" << std::flush;
        }
    }

    std::lock_guard<std::mutex> lk(mu);
    hints.insert(hints.end(), found.begin(), found.end());
}

std::size_t Worker::calculate_hints(int num_threads)
{
    hints.clear();
    std::atomic<int> next_row{0};
    int rows_done = 0;  // guarded by mu

    std::vector<std::thread> hint_threads;
    for (int i=0; i<std::max(1, num_threads); i++)
    {
        hint_threads.emplace_back(&Worker::calculate_hint_rows, this,
                                  std::ref(next_row), std::ref(rows_done));
    }

    for (auto& t : hint_threads)
    {
        t.join();
    }
    std::cout << std::endl;

    // The threads finish rows in an arbitrary order; sort so that the hint list,
    // and therefore the image, does not depend on the scheduling.
    std::sort(hints.begin(), hints.end(), [](const Complex& a, const Complex& b) {
        return std::tie(a.i, a.r) < std::tie(b.i, b.r);
    });
    return hints.size();
}

long calculate_histogram_interval(const std::vector<long>& v)
{
    return std::accumulate(std::begin(v), std::end(v), 0L) / 255;
}

std::vector<long> histogram_breakpoints(const std::vector<long>& points)
{
    std::vector<long> sorted(points);
    std::sort(std::begin(sorted), std::end(sorted));

    std::vector<long> breakpoints;
    long current_point_number {0};
    const auto interval = calculate_histogram_interval(points);
    for (const auto e : sorted)
    {
        current_point_number += e;
        if (current_point_number > interval)
        {
            breakpoints.push_back(e);
            current_point_number = 0;
        }
    }

    return breakpoints;
}

int histogram_level(long val, const std::vector<long>& breakpoints)
{
    const auto below = std::lower_bound(breakpoints.begin(), breakpoints.end(), val) - breakpoints.begin();
    return static_cast<int>(std::min<std::ptrdiff_t>(below, 255));
}

bool Worker::save_image(const std::string& path) const
{
    const std::filesystem::path parent = std::filesystem::path(path).parent_path();
    if (!parent.empty())
    {
        std::error_code ec;
        std::filesystem::create_directories(parent, ec);
        if (ec)
        {
            std::cerr << "error: could not create directory " << parent.string()
                      << ": " << ec.message() << std::endl;
            return false;
        }
    }

    BmpImage img(p.dim, p.dim);

    const auto breakpoints = histogram_breakpoints(points);

    for (int r=0; r<p.dim; r++)
    {
        for (int c=0; c<p.dim; c++)
        {
            const long val = points[static_cast<std::size_t>(r)*p.dim + c];
            const auto color = static_cast<uint8_t>(255 - histogram_level(val, breakpoints));

            // Row r is the imaginary axis; drawing it along x turns the figure
            // upright (the real axis runs down the image).
            img.set_pixel(r, c, color, color, color);
        }
    }

    if (!img.save(path))
    {
        std::cerr << "error: could not write " << path << std::endl;
        return false;
    }
    return true;
}

void Worker::update_points_from_thread(const WorkerThread& t)
{
    for (const auto& e : t.point_map)
    {
        points[e.first] += e.second;
    }
}
