// Test matrices and a dense reference solver shared by the test programs.
#pragma once

#include "sparse_matrix_math.h"

#include <cmath>
#include <cstdint>
#include <utility>
#include <vector>

namespace problems {

/// SplitMix64: a tiny pseudo-random generator whose output does not depend on the standard library, so the
/// random test matrices are the same on every platform.
class Random {
public:
	explicit Random(std::uint64_t seed) : state(seed) {}
	std::uint64_t next() {
		std::uint64_t z = (state += 0x9E3779B97F4A7C15ULL);
		z = (z ^ (z >> 30)) * 0xBF58476D1CE4E5B9ULL;
		z = (z ^ (z >> 27)) * 0x94D049BB133111EBULL;
		return z ^ (z >> 31);
	}
	/// Uniform in [0, 1)
	double uniform() { return static_cast<double>(next() >> 11) * 0x1.0p-53; }
	double uniform(double low, double high) { return low + (high - low) * uniform(); }
	int below(int n) { return static_cast<int>(next() % static_cast<std::uint64_t>(n)); }

private:
	std::uint64_t state;
};

template<typename T>
SMM::CSRMatrix<T> fromTriplets(int rows, int cols, const std::vector<std::pair<std::pair<int, int>, double>>& entries) {
	SMM::TripletMatrix<T> triplet(rows, cols, static_cast<int>(entries.size()));
	for (const auto& entry : entries) {
		triplet.addEntry(entry.first.first, entry.first.second, static_cast<T>(entry.second));
	}
	return SMM::CSRMatrix<T>(triplet);
}

/// A CSR matrix holding the non zero elements of a dense row-major array.
template<typename T>
SMM::CSRMatrix<T> fromDense(int rows, int cols, const std::vector<double>& dense, double scale = 1.0) {
	SMM::TripletMatrix<T> triplet(rows, cols);
	for (int i = 0; i < rows; ++i) {
		for (int j = 0; j < cols; ++j) {
			const double value = dense[static_cast<std::size_t>(i * cols + j)];
			if (value != 0) {
				triplet.addEntry(i, j, static_cast<T>(value * scale));
			}
		}
	}
	return SMM::CSRMatrix<T>(triplet);
}

/// tridiag(-1, 2 - shift, -1): SPD for shift < 2 - 2 cos(pi / (n + 1)), indefinite for larger shifts.
template<typename T>
SMM::CSRMatrix<T> laplacian1D(int n, double shift = 0.0) {
	SMM::TripletMatrix<T> triplet(n, n, 3 * n);
	for (int i = 0; i < n; ++i) {
		triplet.addEntry(i, i, static_cast<T>(2.0 - shift));
		if (i > 0) {
			triplet.addEntry(i, i - 1, T(-1));
		}
		if (i + 1 < n) {
			triplet.addEntry(i, i + 1, T(-1));
		}
	}
	return SMM::CSRMatrix<T>(triplet);
}

/// 5-point Laplacian on a k x k grid (n = k^2), scaled so that the diagonal is 4.
template<typename T>
SMM::CSRMatrix<T> poisson2D(int k, double scale = 1.0) {
	SMM::TripletMatrix<T> triplet(k * k, k * k, 5 * k * k);
	for (int i = 0; i < k; ++i) {
		for (int j = 0; j < k; ++j) {
			const int row = i * k + j;
			triplet.addEntry(row, row, static_cast<T>(4 * scale));
			if (j > 0) triplet.addEntry(row, row - 1, static_cast<T>(-scale));
			if (j + 1 < k) triplet.addEntry(row, row + 1, static_cast<T>(-scale));
			if (i > 0) triplet.addEntry(row, row - k, static_cast<T>(-scale));
			if (i + 1 < k) triplet.addEntry(row, row + k, static_cast<T>(-scale));
		}
	}
	return SMM::CSRMatrix<T>(triplet);
}

/// -u_xx - u_yy + bx u_x + by u_y on a k x k grid with upwind convection (bx, by >= 0), scaled by h^2:
/// a non-symmetric M-matrix.
template<typename T>
SMM::CSRMatrix<T> convectionDiffusion2D(int k, double bx, double by) {
	const double h = 1.0 / (k + 1);
	SMM::TripletMatrix<T> triplet(k * k, k * k, 5 * k * k);
	for (int i = 0; i < k; ++i) {
		for (int j = 0; j < k; ++j) {
			const int row = i * k + j;
			triplet.addEntry(row, row, static_cast<T>(4 + (bx + by) * h));
			if (j > 0) triplet.addEntry(row, row - 1, static_cast<T>(-1 - bx * h));
			if (j + 1 < k) triplet.addEntry(row, row + 1, T(-1));
			if (i > 0) triplet.addEntry(row, row - k, static_cast<T>(-1 - by * h));
			if (i + 1 < k) triplet.addEntry(row, row + k, T(-1));
		}
	}
	return SMM::CSRMatrix<T>(triplet);
}

/// Random symmetric matrix with `perRow` random off-diagonal pairs per row and diagonal sum|a_ij| + 1, so it is
/// strictly diagonally dominant with a positive diagonal, hence positive definite.
template<typename T>
SMM::CSRMatrix<T> randomSPD(int n, int perRow, std::uint64_t seed) {
	Random random(seed);
	SMM::TripletMatrix<T> triplet(n, n);
	std::vector<double> rowSum(static_cast<std::size_t>(n), 0.0);
	for (int i = 0; i < n; ++i) {
		for (int k = 0; k < perRow; ++k) {
			const int j = random.below(n);
			if (j == i) {
				continue;
			}
			const double value = random.uniform(-1, 1);
			triplet.addEntry(i, j, static_cast<T>(value));
			triplet.addEntry(j, i, static_cast<T>(value));
		}
	}
	for (const auto& entry : triplet) {
		rowSum[static_cast<std::size_t>(entry.getRow())] += std::abs(static_cast<double>(entry.getValue()));
	}
	for (int i = 0; i < n; ++i) {
		triplet.addEntry(i, i, static_cast<T>(rowSum[static_cast<std::size_t>(i)] + 1.0));
	}
	return SMM::CSRMatrix<T>(triplet);
}

/// Random non-symmetric matrix with a dominant positive diagonal (dominance * sum|a_ij| + 1).
template<typename T>
SMM::CSRMatrix<T> randomNonSymmetric(int n, int perRow, std::uint64_t seed, double dominance = 1.0) {
	Random random(seed);
	SMM::TripletMatrix<T> triplet(n, n);
	std::vector<double> rowSum(static_cast<std::size_t>(n), 0.0);
	for (int i = 0; i < n; ++i) {
		for (int k = 0; k < perRow; ++k) {
			const int j = random.below(n);
			if (j != i) {
				triplet.addEntry(i, j, static_cast<T>(random.uniform(-1, 1)));
			}
		}
	}
	for (const auto& entry : triplet) {
		rowSum[static_cast<std::size_t>(entry.getRow())] += std::abs(static_cast<double>(entry.getValue()));
	}
	for (int i = 0; i < n; ++i) {
		triplet.addEntry(i, i, static_cast<T>(dominance * rowSum[static_cast<std::size_t>(i)] + 1.0));
	}
	return SMM::CSRMatrix<T>(triplet);
}

/// Random rows x cols matrix with about density * rows * cols entries (for product tests).
template<typename T>
SMM::CSRMatrix<T> randomRectangular(int rows, int cols, double density, std::uint64_t seed) {
	Random random(seed);
	SMM::TripletMatrix<T> triplet(rows, cols);
	for (int i = 0; i < rows; ++i) {
		for (int j = 0; j < cols; ++j) {
			if (random.uniform() < density) {
				triplet.addEntry(i, j, static_cast<T>(random.uniform(-2, 2)));
			}
		}
	}
	return SMM::CSRMatrix<T>(triplet);
}

template<typename T>
SMM::CSRMatrix<T> diagonal(const std::vector<double>& values) {
	const int n = static_cast<int>(values.size());
	SMM::TripletMatrix<T> triplet(n, n, n);
	for (int i = 0; i < n; ++i) {
		triplet.addEntry(i, i, static_cast<T>(values[static_cast<std::size_t>(i)]));
	}
	return SMM::CSRMatrix<T>(triplet);
}

/// Row-major dense copy in long double.
template<typename T>
std::vector<long double> toDense(const SMM::CSRMatrix<T>& a) {
	const auto cols = static_cast<std::size_t>(a.getDenseColCount());
	std::vector<long double> dense(static_cast<std::size_t>(a.getDenseRowCount()) * cols, 0.0L);
	for (const auto& entry : a) {
		dense[static_cast<std::size_t>(entry.getRow()) * cols + static_cast<std::size_t>(entry.getCol())] = entry.getValue();
	}
	return dense;
}

/// Gaussian elimination with partial pivoting in long double; returns the solution of a x = b.
inline std::vector<long double> denseSolve(std::vector<long double> a, std::vector<long double> b) {
	const std::size_t n = b.size();
	for (std::size_t k = 0; k < n; ++k) {
		std::size_t pivot = k;
		for (std::size_t i = k + 1; i < n; ++i) {
			if (std::abs(a[i * n + k]) > std::abs(a[pivot * n + k])) {
				pivot = i;
			}
		}
		if (pivot != k) {
			for (std::size_t j = 0; j < n; ++j) {
				std::swap(a[k * n + j], a[pivot * n + j]);
			}
			std::swap(b[k], b[pivot]);
		}
		for (std::size_t i = k + 1; i < n; ++i) {
			const long double factor = a[i * n + k] / a[k * n + k];
			if (factor == 0) {
				continue;
			}
			for (std::size_t j = k; j < n; ++j) {
				a[i * n + j] -= factor * a[k * n + j];
			}
			b[i] -= factor * b[k];
		}
	}
	std::vector<long double> x(n);
	for (std::size_t i = n; i-- > 0;) {
		long double s = b[i];
		for (std::size_t j = i + 1; j < n; ++j) {
			s -= a[i * n + j] * x[j];
		}
		x[i] = s / a[i * n + i];
	}
	return x;
}

template<typename T>
std::vector<long double> denseSolve(const SMM::CSRMatrix<T>& a, const T* b) {
	return denseSolve(toDense(a), std::vector<long double>(b, b + a.getDenseRowCount()));
}

/// ||b - A x||_2 evaluated in long double.
template<typename T>
double residualNorm(const SMM::CSRMatrix<T>& a, const T* b, const T* x) {
	std::vector<long double> r(b, b + a.getDenseRowCount());
	for (const auto& entry : a) {
		r[static_cast<std::size_t>(entry.getRow())] -=
			static_cast<long double>(entry.getValue()) * static_cast<long double>(x[entry.getCol()]);
	}
	long double sum = 0;
	for (const long double ri : r) {
		sum += ri * ri;
	}
	return static_cast<double>(std::sqrt(sum));
}

template<typename T>
double norm(int n, const T* v) {
	long double sum = 0;
	for (int i = 0; i < n; ++i) {
		sum += static_cast<long double>(v[i]) * static_cast<long double>(v[i]);
	}
	return static_cast<double>(std::sqrt(sum));
}

/// ||x - reference||_2 / ||reference||_2
template<typename T>
double relativeError(const T* x, const std::vector<long double>& reference) {
	long double difference = 0;
	long double size = 0;
	for (std::size_t i = 0; i < reference.size(); ++i) {
		const long double d = static_cast<long double>(x[i]) - reference[i];
		difference += d * d;
		size += reference[i] * reference[i];
	}
	return static_cast<double>(std::sqrt(difference / size));
}

/// b = A * (1, ..., 1): the system then has the known solution x = 1.
template<typename T>
SMM::Vector<T> rhsForOnes(const SMM::CSRMatrix<T>& a) {
	const SMM::Vector<T> ones(a.getDenseColCount(), T(1));
	SMM::Vector<T> b(a.getDenseRowCount());
	a.rMult(ones, b);
	return b;
}

/// Random right-hand side with entries in [-1, 1].
template<typename T>
SMM::Vector<T> randomVector(int n, std::uint64_t seed) {
	Random random(seed);
	SMM::Vector<T> v(n);
	for (T& vi : v) {
		vi = static_cast<T>(random.uniform(-1, 1));
	}
	return v;
}

} // namespace problems
