// Preconditioners. A preconditioner M approximates A while M z = r stays cheap to solve; a Krylov
// method then works with M^-1 A, whose eigenvalues are (ideally) clustered near 1.
//
// Every class follows the same protocol:
//     int init();                                  // set up; 0 on success
//     int apply(const T* in, T* out) const;        // out = M^-1 in; 0 on success
//     int applyTranspose(const T* in, T* out) const;  // out = M^-T in (used by BiCG)
// apply() fails (returns non zero) until init() has succeeded, which makes the solvers return
// SolverStatus::PRECONDITIONER_FAILED. in and out may be the same array.
#pragma once

#include "common.h"
#include "csr_matrix.h"

#include <cmath>
#include <vector>

namespace SMM {

/// M = I, the default of every solver. The solvers recognise this type and work without the extra
/// vectors and copies a preconditioned iteration needs.
struct NoPreconditioner {
	int init() { return 0; }
};

namespace detail {

/// Position of the diagonal entry of every row in the CSR arrays, or -1 when it is not stored.
template<typename T>
std::vector<int> diagonalPositions(const CSRMatrix<T>& a) {
	const int n = a.getDenseRowCount();
	const auto& offsets = a.getRowOffsets();
	const auto& columns = a.getColumnIndices();
	std::vector<int> positions(static_cast<std::size_t>(n), -1);
	for (int i = 0; i < n; ++i) {
		const auto first = columns.begin() + offsets[i];
		const auto last = columns.begin() + offsets[i + 1];
		const auto found = std::lower_bound(first, last, i);
		if (found != last && *found == i) {
			positions[static_cast<std::size_t>(i)] = static_cast<int>(found - columns.begin());
		}
	}
	return positions;
}

template<typename T>
bool usablePivot(T value) {
	return value != T(0) && std::isfinite(value);
}

} // namespace detail

/// Jacobi (diagonal) preconditioning: M = D = diag(A). Needs every diagonal entry stored, finite and non zero.
/// It is symmetric positive definite when the diagonal is positive, so it may be used with ConjugateGradient.
template<typename T>
class JacobiPreconditioner {
public:
	explicit JacobiPreconditioner(const CSRMatrix<T>& a) : matrix(&a) {}
	/// The preconditioner reads the matrix in init(), so a temporary cannot be used.
	explicit JacobiPreconditioner(const CSRMatrix<T>&&) = delete;

	int init() {
		ready = false;
		const int n = matrix->getDenseRowCount();
		if (n != matrix->getDenseColCount()) {
			return 1;
		}
		const std::vector<int> diagonal = detail::diagonalPositions(*matrix);
		inverseDiagonal.assign(static_cast<std::size_t>(n), T(0));
		for (int i = 0; i < n; ++i) {
			const int k = diagonal[static_cast<std::size_t>(i)];
			if (k < 0 || !detail::usablePivot(matrix->getValues()[static_cast<std::size_t>(k)])) {
				return 1;
			}
			inverseDiagonal[static_cast<std::size_t>(i)] = T(1) / matrix->getValues()[static_cast<std::size_t>(k)];
		}
		ready = true;
		return 0;
	}

	int apply(const T* in, T* out) const {
		if (!ready) {
			return 1;
		}
		const T* scale = inverseDiagonal.data();
		detail::forRanges(static_cast<int>(inverseDiagonal.size()), [=](int begin, int end) {
			for (int i = begin; i < end; ++i) {
				out[i] = scale[i] * in[i];
			}
		});
		return 0;
	}
	int applyTranspose(const T* in, T* out) const { return apply(in, out); }

private:
	const CSRMatrix<T>* matrix;
	std::vector<T> inverseDiagonal;
	bool ready = false;
};

/// Symmetric Gauss-Seidel: with A = L + D + U (strictly lower, diagonal, strictly upper parts),
///     M = (D + L) D^-1 (D + U),
/// i.e. one forward Gauss-Seidel sweep followed by one backward sweep. For symmetric A with a positive
/// diagonal, U = L^T and M is symmetric positive definite. It needs no factorisation, only a non zero
/// diagonal, and keeps a pointer to the matrix (which must outlive it).
template<typename T>
class SymmetricGaussSeidelPreconditioner {
public:
	explicit SymmetricGaussSeidelPreconditioner(const CSRMatrix<T>& a) : matrix(&a) {}
	/// The preconditioner reads the matrix in init(), so a temporary cannot be used.
	explicit SymmetricGaussSeidelPreconditioner(const CSRMatrix<T>&&) = delete;

	int init() {
		ready = false;
		if (matrix->getDenseRowCount() != matrix->getDenseColCount()) {
			return 1;
		}
		diagonal = detail::diagonalPositions(*matrix);
		for (const int k : diagonal) {
			if (k < 0 || !detail::usablePivot(matrix->getValues()[static_cast<std::size_t>(k)])) {
				return 1;
			}
		}
		ready = true;
		return 0;
	}

	/// out = M^-1 in: solve (D + L) y = in, then (D + U) out = D y, i.e. out_i = y_i - (U out)_i / d_i.
	int apply(const T* in, T* out) const {
		if (!ready) {
			return 1;
		}
		const int n = matrix->getDenseRowCount();
		const int* offsets = matrix->getRowOffsets().data();
		const int* columns = matrix->getColumnIndices().data();
		const T* values = matrix->getValues().data();
		for (int i = 0; i < n; ++i) {
			const int d = diagonal[static_cast<std::size_t>(i)];
			detail::Accumulator<T> s = in[i];
			for (int k = offsets[i]; k < d; ++k) {
				s -= detail::Accumulator<T>(values[k]) * out[columns[k]];
			}
			out[i] = static_cast<T>(s / values[d]);
		}
		for (int i = n - 1; i >= 0; --i) {
			const int d = diagonal[static_cast<std::size_t>(i)];
			detail::Accumulator<T> s(0);
			for (int k = d + 1; k < offsets[i + 1]; ++k) {
				s += detail::Accumulator<T>(values[k]) * out[columns[k]];
			}
			out[i] = static_cast<T>(out[i] - s / values[d]);
		}
		return 0;
	}

	/// out = M^-T in, with M^T = (D + U^T) D^-1 (D + L^T). Both triangular solves read the transposed factors
	/// row by row, so they run column-oriented: a solved unknown is scattered into the ones still to come.
	int applyTranspose(const T* in, T* out) const {
		if (!ready) {
			return 1;
		}
		const int n = matrix->getDenseRowCount();
		const int* offsets = matrix->getRowOffsets().data();
		const int* columns = matrix->getColumnIndices().data();
		const T* values = matrix->getValues().data();
		if (in != out) {
			std::copy(in, in + n, out);
		}
		// (D + U^T) w = in: column j of U^T is row j of U
		for (int j = 0; j < n; ++j) {
			const int d = diagonal[static_cast<std::size_t>(j)];
			out[j] /= values[d];
			for (int k = d + 1; k < offsets[j + 1]; ++k) {
				out[columns[k]] -= values[k] * out[j];
			}
		}
		// (D + L^T) out = D w: column j of L^T is row j of L
		for (int i = 0; i < n; ++i) {
			out[i] *= values[diagonal[static_cast<std::size_t>(i)]];
		}
		for (int j = n - 1; j >= 0; --j) {
			const int d = diagonal[static_cast<std::size_t>(j)];
			out[j] /= values[d];
			for (int k = offsets[j]; k < d; ++k) {
				out[columns[k]] -= values[k] * out[j];
			}
		}
		return 0;
	}

private:
	const CSRMatrix<T>* matrix;
	std::vector<int> diagonal;
	bool ready = false;
};

template<typename T>
using SGSPreconditioner = SymmetricGaussSeidelPreconditioner<T>;

/// Incomplete Cholesky factorisation with zero fill-in, IC(0): M = L L^T where L is lower triangular with
/// exactly the sparsity pattern of the lower triangle of A, and (L L^T)_ij = a_ij on that pattern.
/// Only the lower triangle of A is read, so A is assumed symmetric. init() returns 1 when A is not square or a
/// diagonal entry is missing, and 2 when a pivot is not positive (A is not positive definite, or the incomplete
/// factorisation broke down). The factor is a copy: the matrix may be destroyed after init().
template<typename T>
class IC0Preconditioner {
public:
	explicit IC0Preconditioner(const CSRMatrix<T>& a) : matrix(&a) {}
	/// The preconditioner reads the matrix in init(), so a temporary cannot be used.
	explicit IC0Preconditioner(const CSRMatrix<T>&&) = delete;

	int init() {
		ready = false;
		const int n = matrix->getDenseRowCount();
		if (n != matrix->getDenseColCount()) {
			return 1;
		}
		// Copy the lower triangle row by row; the diagonal ends up last in each row.
		const auto& aOffsets = matrix->getRowOffsets();
		const auto& aColumns = matrix->getColumnIndices();
		const auto& aValues = matrix->getValues();
		offsets.assign(static_cast<std::size_t>(n) + 1, 0);
		columns.clear();
		values.clear();
		for (int i = 0; i < n; ++i) {
			for (int k = aOffsets[i]; k < aOffsets[i + 1] && aColumns[k] <= i; ++k) {
				columns.push_back(aColumns[k]);
				values.push_back(aValues[k]);
			}
			if (static_cast<int>(columns.size()) == offsets[i] || columns.back() != i) {
				return 1;
			}
			offsets[i + 1] = static_cast<int>(columns.size());
		}
		// Row i of L from rows k < i (all final by then):
		//     l_ik = (a_ik - sum_{j<k} l_ij l_kj) / l_kk,   l_ii = sqrt(a_ii - sum_{j<i} l_ij^2)
		// where the sums only run over positions present in the pattern.
		using Acc = detail::Accumulator<T>;
		std::vector<int> where(static_cast<std::size_t>(n), -1); // column -> position in the current row
		for (int i = 0; i < n; ++i) {
			const int first = offsets[i];
			const int diag = offsets[i + 1] - 1;
			for (int p = first; p < diag; ++p) {
				where[static_cast<std::size_t>(columns[p])] = p;
			}
			for (int p = first; p < diag; ++p) {
				const int k = columns[p];
				Acc s = values[p];
				for (int q = offsets[k]; q < offsets[k + 1] - 1; ++q) {
					const int position = where[static_cast<std::size_t>(columns[q])];
					if (position >= 0) {
						s -= Acc(values[position]) * Acc(values[q]);
					}
				}
				values[p] = static_cast<T>(s / values[offsets[k + 1] - 1]);
			}
			Acc pivot = values[diag];
			for (int p = first; p < diag; ++p) {
				pivot -= Acc(values[p]) * Acc(values[p]);
				where[static_cast<std::size_t>(columns[p])] = -1;
			}
			if (!(pivot > 0) || !std::isfinite(pivot)) {
				return 2;
			}
			values[diag] = static_cast<T>(std::sqrt(pivot));
		}
		ready = true;
		return 0;
	}

	/// out = (L L^T)^-1 in: forward substitution with L, then backward substitution with L^T.
	int apply(const T* in, T* out) const {
		if (!ready) {
			return 1;
		}
		const int n = static_cast<int>(offsets.size()) - 1;
		for (int i = 0; i < n; ++i) {
			const int diag = offsets[i + 1] - 1;
			detail::Accumulator<T> s = in[i];
			for (int p = offsets[i]; p < diag; ++p) {
				s -= detail::Accumulator<T>(values[p]) * out[columns[p]];
			}
			out[i] = static_cast<T>(s / values[diag]);
		}
		// L^T is upper triangular and column i of L^T is row i of L: solve column-oriented.
		for (int i = n - 1; i >= 0; --i) {
			const int diag = offsets[i + 1] - 1;
			out[i] /= values[diag];
			for (int p = offsets[i]; p < diag; ++p) {
				out[columns[p]] -= values[p] * out[i];
			}
		}
		return 0;
	}
	int applyTranspose(const T* in, T* out) const { return apply(in, out); }

	/// The factor L (empty until init() succeeds).
	CSRMatrix<T> getFactor() const {
		CSRMatrix<T> factor;
		if (ready) {
			const int n = static_cast<int>(offsets.size()) - 1;
			factor.initFromCompressedRows(n, n, offsets, columns, values);
		}
		return factor;
	}

private:
	const CSRMatrix<T>* matrix;
	std::vector<int> offsets;
	std::vector<int> columns;
	std::vector<T> values;
	bool ready = false;
};

/// Incomplete LU factorisation with zero fill-in, ILU(0): M = L U with L unit lower triangular and U upper
/// triangular, both restricted to the sparsity pattern of A, such that (L U)_ij = a_ij on that pattern.
/// Works for non-symmetric matrices. init() returns 1 when A is not square or a diagonal entry is missing, and 2
/// when a pivot u_ii is zero or not finite. The factors are a copy: the matrix may be destroyed after init().
template<typename T>
class ILU0Preconditioner {
public:
	explicit ILU0Preconditioner(const CSRMatrix<T>& a) : matrix(&a) {}
	/// The preconditioner reads the matrix in init(), so a temporary cannot be used.
	explicit ILU0Preconditioner(const CSRMatrix<T>&&) = delete;

	int init() {
		ready = false;
		const int n = matrix->getDenseRowCount();
		if (n != matrix->getDenseColCount()) {
			return 1;
		}
		offsets = matrix->getRowOffsets();
		columns = matrix->getColumnIndices();
		values = matrix->getValues();
		diagonal = detail::diagonalPositions(*matrix);
		for (const int d : diagonal) {
			if (d < 0) {
				return 1;
			}
		}
		// Gaussian elimination row by row (the "IKJ" order), dropping every update that falls outside the
		// pattern: for each k < i stored in row i, l_ik = a_ik / u_kk and row i -= l_ik * (row k of U).
		std::vector<int> where(static_cast<std::size_t>(n), -1);
		for (int i = 0; i < n; ++i) {
			for (int p = offsets[i]; p < offsets[i + 1]; ++p) {
				where[static_cast<std::size_t>(columns[p])] = p;
			}
			const int diag = diagonal[static_cast<std::size_t>(i)];
			for (int p = offsets[i]; p < diag; ++p) {
				const int k = columns[p];
				values[p] /= values[diagonal[static_cast<std::size_t>(k)]];
				const T lik = values[p];
				for (int q = diagonal[static_cast<std::size_t>(k)] + 1; q < offsets[k + 1]; ++q) {
					const int position = where[static_cast<std::size_t>(columns[q])];
					if (position >= 0) {
						values[position] -= lik * values[q];
					}
				}
			}
			for (int p = offsets[i]; p < offsets[i + 1]; ++p) {
				where[static_cast<std::size_t>(columns[p])] = -1;
			}
			if (!detail::usablePivot(values[diag])) {
				return 2;
			}
		}
		ready = true;
		return 0;
	}

	/// out = (L U)^-1 in: forward substitution with the unit lower factor, backward substitution with U.
	int apply(const T* in, T* out) const {
		if (!ready) {
			return 1;
		}
		const int n = static_cast<int>(diagonal.size());
		for (int i = 0; i < n; ++i) {
			detail::Accumulator<T> s = in[i];
			for (int p = offsets[i]; p < diagonal[static_cast<std::size_t>(i)]; ++p) {
				s -= detail::Accumulator<T>(values[p]) * out[columns[p]];
			}
			out[i] = static_cast<T>(s);
		}
		for (int i = n - 1; i >= 0; --i) {
			const int diag = diagonal[static_cast<std::size_t>(i)];
			detail::Accumulator<T> s = out[i];
			for (int p = diag + 1; p < offsets[i + 1]; ++p) {
				s -= detail::Accumulator<T>(values[p]) * out[columns[p]];
			}
			out[i] = static_cast<T>(s / values[diag]);
		}
		return 0;
	}

	/// out = (L U)^-T in = L^-T U^-T in. U^T is lower and L^T unit upper triangular; both are read through the
	/// rows of U and L, so the solves run column-oriented.
	int applyTranspose(const T* in, T* out) const {
		if (!ready) {
			return 1;
		}
		const int n = static_cast<int>(diagonal.size());
		if (in != out) {
			std::copy(in, in + n, out);
		}
		for (int k = 0; k < n; ++k) {
			const int diag = diagonal[static_cast<std::size_t>(k)];
			out[k] /= values[diag];
			for (int q = diag + 1; q < offsets[k + 1]; ++q) {
				out[columns[q]] -= values[q] * out[k];
			}
		}
		for (int i = n - 1; i >= 0; --i) {
			for (int p = offsets[i]; p < diagonal[static_cast<std::size_t>(i)]; ++p) {
				out[columns[p]] -= values[p] * out[i];
			}
		}
		return 0;
	}

	/// L and U packed in one matrix with the pattern of A: the strictly lower part holds L (whose unit diagonal
	/// is not stored), the rest holds U. Empty until init() succeeds.
	CSRMatrix<T> getFactors() const {
		CSRMatrix<T> factors;
		if (ready) {
			const int n = static_cast<int>(diagonal.size());
			factors.initFromCompressedRows(n, n, offsets, columns, values);
		}
		return factors;
	}

private:
	const CSRMatrix<T>* matrix;
	std::vector<int> offsets;
	std::vector<int> columns;
	std::vector<T> values;
	std::vector<int> diagonal;
	bool ready = false;
};

template<typename T>
template<SolverPreconditioner kind>
PreconditionerType<kind, T> CSRMatrix<T>::getPreconditioner() const {
	if constexpr (kind == SolverPreconditioner::NONE) {
		return NoPreconditioner{};
	} else {
		PreconditionerType<kind, T> preconditioner(*this);
		preconditioner.init();
		return preconditioner;
	}
}

} // namespace SMM
