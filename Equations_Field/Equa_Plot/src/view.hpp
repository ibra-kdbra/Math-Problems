// Equa Plot: choosing a good view for a set of curves.
// SPDX-License-Identifier: MIT
#pragma once

#include <optional>
#include <vector>

#include "sampling.hpp"

namespace equaplot {

struct Range {
    double low = 0.0;
    double high = 0.0;
};

// A vertical range that shows the bulk of the curves. Poles and fast growth
// would make the plain minimum and maximum useless (tan(x) reaches 1e16), so
// the lowest and highest `trim` fraction of the points do not count; the
// remaining range is widened by `margin` of its height on each side. Only
// points with x in [x_min, x_max] count. A flat curve gets a range of
// +-max(1, 10% of its value) around it. Returns nothing if no point qualifies.
std::optional<Range> robust_y_range(const std::vector<const std::vector<Polyline>*>& curves, double x_min, double x_max,
                                    double trim = 0.02, double margin = 0.08);

}  // namespace equaplot
