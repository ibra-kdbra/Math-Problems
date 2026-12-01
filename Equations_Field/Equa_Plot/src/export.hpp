// Equa Plot: writing results to files (CSV of the plotted points, safe file output).
// SPDX-License-Identifier: MIT
#pragma once

#include <cstdint>
#include <string>
#include <string_view>
#include <vector>

#include "sampling.hpp"

namespace equaplot {

// One curve to export: its label (the formula) and the pieces the sampler made.
struct ExportCurve {
    std::string label;
    std::vector<Polyline> pieces;
};

// RFC 4180 CSV with the header "series,piece,x,y", one row per plotted point.
// Numbers are written with 17 significant digits so that they read back
// exactly. Piece k of a curve is one connected part of the graph; the curve is
// broken between pieces (a pole, a jump, the edge of the domain).
// A label that a spreadsheet would read as a formula (it starts with = + - @)
// gets a leading apostrophe.
std::string curves_to_csv(const std::vector<ExportCurve>& curves);

// Writes `data` to `path` through a temporary file in the same directory that
// is renamed into place, so an interrupted write never leaves a half-written
// file. Returns false and fills `error` on failure.
bool write_file_atomic(const std::string& path, const void* data, std::size_t size, std::string* error);

// "stem-001.ext", "stem-002.ext", ...: the first name that does not exist yet
// in the directory `directory` (the current directory if empty).
std::string unused_file_name(std::string_view stem, std::string_view extension, const std::string& directory = "");

}  // namespace equaplot
