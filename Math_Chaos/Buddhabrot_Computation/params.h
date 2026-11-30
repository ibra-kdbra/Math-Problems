#pragma once

// The map z -> f(z) + c that is iterated for every starting point c.
// Each one has a matching hint file in data/<name>_hints.bin.
enum class Formula
{
    chesnut,     // z^2 + z + c (default)
    mandelbrot,  // z^2 + c (the classic Buddhabrot)
    rabbit,      // z^3 + 2 z^2 + c
};

// Parameters of the simulation. main() may override some of them from the
// command line before any thread starts; after that they are only read.
struct Params
{
    int dim = 1024;                    // the image is dim x dim pixels
    int min_depth = 10000;             // an orbit counts if it escapes after more than min_depth
    int depth = 100000;                // and fewer than depth iterations
    int samples = 100000;              // starting points tried by each worker thread
    int samples_per_iteration = 1000;

    double fuzz = 0.00001;             // random offset added to a hint to get a starting point
    double threshold = 5.0;            // escape radius
    double offset_x = 2.2;             // view: Re z in [-offset_x, x_range - offset_x)
    double offset_y = 1.25;            //       Im z in [-offset_y, y_range - offset_y)
    double x_range = 2.5;
    double y_range = 2.5;

    Formula formula = Formula::chesnut;
};

inline Params p;
