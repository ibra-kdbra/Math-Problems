#pragma once

#include "plane.hpp"

#include <string>

enum class Show { Spiral, Plane, Steps };

struct ViewerOptions {
    Show show = Show::Spiral;
    primes::u64 start = 1;   ///< the number in the middle of the spiral
    int rings = 500;         ///< of the spiral
    bool divisors = false;   ///< colour the spiral by the number of divisors
    bool lines = true;       ///< mark the diagonals on which most primes are expected
    primes::Lattice lattice = primes::Lattice::Gauss;
    int jump = 8;            ///< squared length of the longest jump
    int zeros = 0;           ///< waves that are there from the start
    int up_to = 100;         ///< the last number of the staircase
    double across = 0;       ///< numbers across the picture (0: chosen for the view)
    int frames = 0;          ///< close after this many frames (0: stay open)
    std::string screenshot;  ///< with frames: PNG of the last frame
};

/// Opens the window and returns the process exit status.
int run_viewer(const ViewerOptions& options);
