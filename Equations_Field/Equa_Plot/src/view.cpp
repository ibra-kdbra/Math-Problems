// Equa Plot: choosing a good view for a set of curves.
// SPDX-License-Identifier: MIT
#include "view.hpp"

#include <algorithm>
#include <cmath>

namespace equaplot {

std::optional<Range> robust_y_range(const std::vector<const std::vector<Polyline>*>& curves, double x_min, double x_max,
                                    double trim, double margin) {
    std::vector<double> values;
    for (const std::vector<Polyline>* pieces : curves) {
        if (pieces == nullptr) continue;
        for (const Polyline& piece : *pieces)
            for (std::size_t i = 0; i < piece.x.size(); ++i)
                if (piece.x[i] >= x_min && piece.x[i] <= x_max && std::isfinite(piece.y[i])) values.push_back(piece.y[i]);
    }
    if (values.empty()) return std::nullopt;
    std::sort(values.begin(), values.end());
    trim = std::clamp(trim, 0.0, 0.49);
    const std::size_t last = values.size() - 1;
    const std::size_t lo = static_cast<std::size_t>(std::floor(trim * static_cast<double>(last)));
    const std::size_t hi = last - lo;
    double low = values[lo], high = values[hi];
    if (!(high > low)) {
        const double scale = std::max(1.0, 0.1 * std::fabs(low));
        return Range{low - scale, low + scale};
    }
    const double pad = margin * (high - low);
    return Range{low - pad, high + pad};
}

}  // namespace equaplot
