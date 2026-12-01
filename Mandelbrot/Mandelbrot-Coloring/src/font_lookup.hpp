// Finds a monospaced TrueType font on this system for the overlay text. No font ships with the
// program; when none is found the overlay is drawn with the built-in pixel font (pixel_font.hpp).
#pragma once

#include <optional>
#include <string>
#include <vector>

namespace mandel {

// The usual locations of monospaced fonts on Linux, macOS and Windows, in the order they are tried.
std::vector<std::string> monospace_font_paths();

// In order: the file named by the MANDELBROT_FONT environment variable; fontconfig's match for
// "DejaVu Sans Mono", then for any monospace TrueType font (when built with fontconfig); the files
// of monospace_font_paths(). nullopt when nothing readable is found. `use_environment` false
// ignores MANDELBROT_FONT (for tests).
std::optional<std::string> find_monospace_font(bool use_environment = true);

} // namespace mandel
