// Finds a TrueType font on this system for the on-screen text. No font ships with the program.
#pragma once

#include <optional>
#include <string>

namespace chaos {

// In order: the file named by the CHAOS_FONT environment variable; fontconfig's match for
// "DejaVu Sans", then for any sans-serif TrueType font (when built with fontconfig); a list of
// usual locations on Linux, macOS and Windows. nullopt when nothing readable is found.
std::optional<std::string> findSystemFont();

}  // namespace chaos
