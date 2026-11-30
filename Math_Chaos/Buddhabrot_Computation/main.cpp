#include "worker.h"

#include <algorithm>
#include <cerrno>
#include <cstdlib>
#include <iostream>
#include <string>
#include <thread>

namespace {

struct Options
{
    int num_threads = 0;
    std::string formula = "chesnut";
    std::string hints_in;       // default: data/<formula>_hints.bin
    std::string hints_out;      // empty: do not save computed hints
    std::string out;            // default: images/<formula>.bmp
    bool recompute_hints = false;
};

void print_usage(std::ostream& os)
{
    os << "Usage: buddhabrotter [options]\n"
          "  --threads N        number of threads (default: hardware threads - 1, at least 1)\n"
          "  --formula NAME     chesnut (z^2+z+c, default), mandelbrot (z^2+c) or rabbit (z^3+2z^2+c)\n"
          "  --hints PATH       hint file to load (default: data/<formula>_hints.bin)\n"
          "  --recompute-hints  run the hint pass instead of loading the hint file (slow)\n"
          "  --hints-out PATH   save the hints computed by the hint pass to PATH\n"
          "  --samples N        starting points sampled per thread (default: " << p.samples << ")\n"
          "  --out PATH         output image (default: images/<formula>.bmp)\n"
          "  -h, --help         show this help\n";
}

bool parse_positive(const std::string& s, int& value)
{
    if (s.empty())
        return false;
    char* end = nullptr;
    errno = 0;
    const long v = std::strtol(s.c_str(), &end, 10);
    if (errno != 0 || *end != '\0' || v < 1 || v > 1000000000L)
        return false;
    value = static_cast<int>(v);
    return true;
}

int default_thread_count()
{
    // hardware_concurrency() may return 0 when unknown; leave one core free
    // but always use at least one thread.
    const int hw = static_cast<int>(std::thread::hardware_concurrency());
    return std::max(1, hw - 1);
}

// Returns 0 to continue, or 1 + the exit code to stop with.
int parse_input(Options& o, int argc, char* argv[])
{
    o.num_threads = default_thread_count();

    for (int k = 1; k < argc; k++)
    {
        const std::string arg = argv[k];
        const bool has_value = k + 1 < argc;
        if (arg == "-h" || arg == "--help")
        {
            print_usage(std::cout);
            return 1 + EXIT_SUCCESS;
        }
        else if (arg == "--recompute-hints")
        {
            o.recompute_hints = true;
        }
        else if (arg == "--threads" && has_value && parse_positive(argv[k + 1], o.num_threads))
        {
            k++;
        }
        else if (arg == "--samples" && has_value && parse_positive(argv[k + 1], p.samples))
        {
            k++;
        }
        else if (arg == "--formula" && has_value)
        {
            o.formula = argv[++k];
        }
        else if (arg == "--hints" && has_value)
        {
            o.hints_in = argv[++k];
        }
        else if (arg == "--hints-out" && has_value)
        {
            o.hints_out = argv[++k];
        }
        else if (arg == "--out" && has_value)
        {
            o.out = argv[++k];
        }
        else
        {
            const bool takes_value = arg == "--threads" || arg == "--samples" || arg == "--formula" ||
                                     arg == "--hints" || arg == "--hints-out" || arg == "--out";
            if (takes_value)
                std::cerr << "Missing or invalid value for " << arg << "\n";
            else
                std::cerr << "Unknown option: " << arg << "\n";
            print_usage(std::cerr);
            return 1 + EXIT_FAILURE;
        }
    }

    if (o.formula == "chesnut")
        p.formula = Formula::chesnut;
    else if (o.formula == "mandelbrot")
        p.formula = Formula::mandelbrot;
    else if (o.formula == "rabbit")
        p.formula = Formula::rabbit;
    else
    {
        std::cerr << "Unknown formula: " << o.formula << "\n";
        print_usage(std::cerr);
        return 1 + EXIT_FAILURE;
    }

    if (o.hints_in.empty())
        o.hints_in = "data/" + o.formula + "_hints.bin";
    if (o.out.empty())
        o.out = "images/" + o.formula + ".bmp";
    return 0;
}

} // namespace


int main(int argc, char* argv[])
{
    Options opt;
    if (const int stop = parse_input(opt, argc, argv))
    {
        return stop - 1;
    }

    std::cout << "Initialize." << std::endl;
    Worker w;

    // Load the hint file; run the (slow) hint pass only on request or if it
    // cannot be loaded. The tracked files under data/ are never overwritten
    // unless --hints-out names one of them.
    bool have_hints = false;
    if (!opt.recompute_hints)
    {
        have_hints = w.read_hints_from_file(opt.hints_in);
        if (have_hints)
            std::cout << "Loaded " << w.get_hints().size() << " hints from " << opt.hints_in << "." << std::endl;
    }
    if (!have_hints)
    {
        std::cout << "Computing hints with " << opt.num_threads << " threads (this takes a while: every pixel is iterated up to " << p.depth << " times)." << std::endl;
        const std::size_t n = w.calculate_hints(opt.num_threads);
        std::cout << "Found " << n << " hints." << std::endl;
        if (!opt.hints_out.empty() && w.save_hints_to_file(opt.hints_out))
            std::cout << "Saved hints to " << opt.hints_out << "." << std::endl;
    }

    std::cout << "Computation with " << opt.num_threads << " threads." << std::endl;
    if (!w.computation(opt.num_threads))
    {
        return EXIT_FAILURE;
    }

    std::cout << "Saving image to " << opt.out << "." << std::endl;
    if (!w.save_image(opt.out))
    {
        return EXIT_FAILURE;
    }

    return EXIT_SUCCESS;
}
