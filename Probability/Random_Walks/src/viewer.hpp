#pragma once

#include "averages.hpp"
#include "walks.hpp"

#include <cstdint>
#include <string>

enum class Show { Walkers, Board, Averages };

struct ViewerOptions {
    Show show = Show::Walkers;
    std::uint32_t seed = 1;
    walks::Step step = walks::Step::Square;
    int walkers = 3000;
    int rows = 12;
    double right = 0.5;
    walks::Source source = walks::Source::Die;
    int size = 30;           ///< numbers in every average
    int head_start = 0;      ///< steps or balls that are done before the window opens
    int frames = 0;          ///< close after this many frames (0: stay open)
    std::string screenshot;  ///< with frames: PNG of the last frame
};

/// Opens the window and returns the process exit status.
int run_viewer(const ViewerOptions& options);
