// Small dense m x n matrices: a one-sided Jacobi singular value decomposition and the Jacobi eigenvalue
// algorithm for symmetric matrices. Header-only, no dependencies; meant for matrices up to a few hundred rows.
#pragma once

#include <algorithm>
#include <cmath>
#include <cstddef>
#include <istream>
#include <numeric>
#include <sstream>
#include <stdexcept>
#include <string>
#include <vector>

namespace linmap {

class Dense {
public:
    Dense() = default;
    Dense(std::size_t rows, std::size_t cols) : rows_(rows), cols_(cols), data_(rows * cols, 0.0) {}
    static Dense identity(std::size_t n) {
        Dense out(n, n);
        for (std::size_t i = 0; i < n; ++i) out(i, i) = 1;
        return out;
    }
    std::size_t rows() const { return rows_; }
    std::size_t cols() const { return cols_; }
    double& operator()(std::size_t r, std::size_t c) { return data_[r * cols_ + c]; }
    double operator()(std::size_t r, std::size_t c) const { return data_[r * cols_ + c]; }

private:
    std::size_t rows_ = 0, cols_ = 0;
    std::vector<double> data_;
};

inline Dense transpose(const Dense& m) {
    Dense out(m.cols(), m.rows());
    for (std::size_t r = 0; r < m.rows(); ++r)
        for (std::size_t c = 0; c < m.cols(); ++c) out(c, r) = m(r, c);
    return out;
}

inline Dense operator*(const Dense& p, const Dense& q) {
    if (p.cols() != q.rows()) throw std::invalid_argument("matrix sizes do not match");
    Dense out(p.rows(), q.cols());
    for (std::size_t r = 0; r < p.rows(); ++r)
        for (std::size_t k = 0; k < p.cols(); ++k)
            for (std::size_t c = 0; c < q.cols(); ++c) out(r, c) += p(r, k) * q(k, c);
    return out;
}

/// Reads one row per line, numbers separated by spaces, commas or semicolons; empty lines and text after '#'
/// are skipped. Throws std::runtime_error with the line number when a row is malformed.
inline Dense read_matrix(std::istream& in) {
    std::vector<std::vector<double>> rows;
    std::string line;
    for (int n = 1; std::getline(in, line); ++n) {
        line.resize(std::min(line.find('#'), line.size()));
        std::replace_if(line.begin(), line.end(), [](char c) { return c == ',' || c == ';' || c == '\r'; }, ' ');
        std::istringstream words(line);
        std::vector<double> row;
        for (std::string word; words >> word;) {
            std::size_t used = 0;
            double value = 0;
            try {
                value = std::stod(word, &used);
            } catch (const std::exception&) {
                used = 0;
            }
            if (used != word.size() || !std::isfinite(value))
                throw std::runtime_error("line " + std::to_string(n) + ": '" + word + "' is not a number");
            row.push_back(value);
        }
        if (row.empty()) continue;
        if (!rows.empty() && row.size() != rows[0].size())
            throw std::runtime_error("line " + std::to_string(n) + ": " + std::to_string(row.size()) + " numbers, but the first row has " +
                                     std::to_string(rows[0].size()));
        rows.push_back(std::move(row));
    }
    if (rows.empty()) throw std::runtime_error("the file holds no numbers");
    Dense out(rows.size(), rows[0].size());
    for (std::size_t r = 0; r < out.rows(); ++r)
        for (std::size_t c = 0; c < out.cols(); ++c) out(r, c) = rows[r][c];
    return out;
}

struct DenseSvd {
    std::vector<double> s;  ///< min(m, n) singular values, largest first
    Dense u, v;             ///< columns: left and right singular vectors, a = u diag(s) v^T
    int sweeps = 0;
};

/// One-sided Jacobi: pairs of columns of A V are rotated until all are orthogonal; their lengths are then the
/// singular values. Accurate for small singular values too.
inline DenseSvd svd(const Dense& a) {
    if (a.rows() < a.cols()) {
        DenseSvd t = svd(transpose(a));
        std::swap(t.u, t.v);
        return t;
    }
    const std::size_t m = a.rows(), n = a.cols();
    Dense w = a, v = Dense::identity(n);
    DenseSvd out;
    for (bool rotated = true; rotated && out.sweeps < 60; ++out.sweeps) {
        rotated = false;
        for (std::size_t p = 0; p + 1 < n; ++p) {
            for (std::size_t q = p + 1; q < n; ++q) {
                double alpha = 0, beta = 0, gamma = 0;
                for (std::size_t i = 0; i < m; ++i) {
                    alpha += w(i, p) * w(i, p);
                    beta += w(i, q) * w(i, q);
                    gamma += w(i, p) * w(i, q);
                }
                if (gamma == 0 || std::fabs(gamma) <= 1e-15 * std::sqrt(alpha * beta)) continue;
                rotated = true;
                const double zeta = (beta - alpha) / (2 * gamma);
                const double t = std::copysign(1.0, zeta) / (std::fabs(zeta) + std::hypot(1.0, zeta));
                const double c = 1 / std::hypot(1.0, t), s = c * t;
                const auto rotate = [&](Dense& x, std::size_t rows) {
                    for (std::size_t i = 0; i < rows; ++i) {
                        const double xp = x(i, p), xq = x(i, q);
                        x(i, p) = c * xp - s * xq;
                        x(i, q) = s * xp + c * xq;
                    }
                };
                rotate(w, m);
                rotate(v, n);
            }
        }
    }
    std::vector<double> length(n);
    for (std::size_t c = 0; c < n; ++c) {
        double sum = 0;
        for (std::size_t i = 0; i < m; ++i) sum += w(i, c) * w(i, c);
        length[c] = std::sqrt(sum);
    }
    std::vector<std::size_t> order(n);
    std::iota(order.begin(), order.end(), std::size_t{0});
    std::stable_sort(order.begin(), order.end(), [&](std::size_t x, std::size_t y) { return length[x] > length[y]; });
    out.s.resize(n);
    out.u = Dense(m, n);
    out.v = Dense(n, n);
    for (std::size_t k = 0; k < n; ++k) {
        const std::size_t c = order[k];
        out.s[k] = length[c];
        for (std::size_t i = 0; i < m; ++i) out.u(i, k) = length[c] > 0 ? w(i, c) / length[c] : 0.0;
        for (std::size_t i = 0; i < n; ++i) out.v(i, k) = v(i, c);
    }
    return out;
}

/// Number of singular values above max(m, n) * eps * s[0], as numerical packages count it.
inline std::size_t rank(const Dense& a, const DenseSvd& d) {
    const double limit = static_cast<double>(std::max(a.rows(), a.cols())) * 2.220446049250313e-16 * (d.s.empty() ? 0.0 : d.s[0]);
    return static_cast<std::size_t>(std::count_if(d.s.begin(), d.s.end(), [&](double s) { return s > limit; }));
}

inline bool is_symmetric(const Dense& a) {
    if (a.rows() != a.cols()) return false;
    double scale = 0;
    for (std::size_t r = 0; r < a.rows(); ++r)
        for (std::size_t c = 0; c < a.cols(); ++c) scale = std::max(scale, std::fabs(a(r, c)));
    for (std::size_t r = 0; r < a.rows(); ++r)
        for (std::size_t c = 0; c < r; ++c)
            if (std::fabs(a(r, c) - a(c, r)) > 1e-12 * scale) return false;
    return true;
}

struct SymmetricEigen {
    std::vector<double> value;  ///< largest first
    Dense vector;               ///< columns, orthonormal
};

/// The classical Jacobi algorithm: rotations that zero one off-diagonal pair at a time, sweep after sweep.
inline SymmetricEigen symmetric_eigen(Dense a) {
    if (!is_symmetric(a)) throw std::invalid_argument("the matrix is not symmetric");
    const std::size_t n = a.rows();
    Dense v = Dense::identity(n);
    for (int sweep = 0; sweep < 60; ++sweep) {
        double off = 0, diagonal = 0;
        for (std::size_t r = 0; r < n; ++r) {
            diagonal += a(r, r) * a(r, r);
            for (std::size_t c = 0; c < r; ++c) off += a(r, c) * a(r, c);
        }
        if (off <= 1e-30 * (diagonal + off)) break;
        for (std::size_t p = 0; p + 1 < n; ++p) {
            for (std::size_t q = p + 1; q < n; ++q) {
                if (a(p, q) == 0) continue;
                const double theta = (a(q, q) - a(p, p)) / (2 * a(p, q));
                const double t = std::copysign(1.0, theta) / (std::fabs(theta) + std::hypot(1.0, theta));
                const double c = 1 / std::hypot(1.0, t), s = c * t;
                for (std::size_t k = 0; k < n; ++k) {
                    const double x = a(k, p), y = a(k, q);
                    a(k, p) = c * x - s * y;
                    a(k, q) = s * x + c * y;
                }
                for (std::size_t k = 0; k < n; ++k) {
                    const double x = a(p, k), y = a(q, k);
                    a(p, k) = c * x - s * y;
                    a(q, k) = s * x + c * y;
                }
                for (std::size_t k = 0; k < n; ++k) {
                    const double x = v(k, p), y = v(k, q);
                    v(k, p) = c * x - s * y;
                    v(k, q) = s * x + c * y;
                }
            }
        }
    }
    std::vector<std::size_t> order(n);
    std::iota(order.begin(), order.end(), std::size_t{0});
    std::stable_sort(order.begin(), order.end(), [&](std::size_t x, std::size_t y) { return a(x, x) > a(y, y); });
    SymmetricEigen out;
    out.vector = Dense(n, n);
    for (std::size_t k = 0; k < n; ++k) {
        out.value.push_back(a(order[k], order[k]));
        for (std::size_t i = 0; i < n; ++i) out.vector(i, k) = v(i, order[k]);
    }
    return out;
}

}  // namespace linmap
