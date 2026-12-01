// Preconditioners: each M^-1 r is compared with a dense solve with the matrix M the preconditioner
// stands for, and the incomplete factorisations are checked against their defining property:
// L L^T (or L U) reproduces A exactly on the sparsity pattern of A.
#include "harness.h"
#include "problems.h"

#include <type_traits>
#include <vector>

namespace {

using Dense = std::vector<long double>;

Dense multiply(const Dense& a, const Dense& b, std::size_t n) {
	Dense c(n * n, 0.0L);
	for (std::size_t i = 0; i < n; ++i) {
		for (std::size_t k = 0; k < n; ++k) {
			if (a[i * n + k] != 0) {
				for (std::size_t j = 0; j < n; ++j) {
					c[i * n + j] += a[i * n + k] * b[k * n + j];
				}
			}
		}
	}
	return c;
}

Dense transposed(const Dense& a, std::size_t n) {
	Dense t(n * n);
	for (std::size_t i = 0; i < n; ++i) {
		for (std::size_t j = 0; j < n; ++j) {
			t[j * n + i] = a[i * n + j];
		}
	}
	return t;
}

/// Checks out == M^-1 in (or M^-T in) for the dense matrix M, and that applying in place gives the same.
template<typename T, typename P>
void checkApply(const P& preconditioner, const Dense& m, int n, bool transpose, double tolerance) {
	const SMM::Vector<T> in = problems::randomVector<T>(n, 99);
	SMM::Vector<T> out(n);
	const int status = transpose ? preconditioner.applyTranspose(in, out) : preconditioner.apply(in, out);
	REQUIRE_EQ(status, 0);
	const Dense expected = problems::denseSolve(transpose ? transposed(m, static_cast<std::size_t>(n)) : m,
		Dense(in.begin(), in.end()));
	CHECK_LE(problems::relativeError(out.data(), expected), tolerance);
	SMM::Vector<T> inPlace = in;
	REQUIRE_EQ(transpose ? preconditioner.applyTranspose(inPlace, inPlace) : preconditioner.apply(inPlace, inPlace), 0);
	for (int i = 0; i < n; ++i) {
		CHECK_EQ(inPlace[i], out[i]);
	}
}

template<typename T>
constexpr double tolerance() {
	return sizeof(T) == sizeof(float) ? 1e-4 : 1e-11;
}

} // namespace

TEST_CASE_FLOATS(jacobi_divides_by_the_diagonal) {
	const SMM::CSRMatrix<T> a = problems::randomNonSymmetric<T>(30, 3, 4);
	SMM::JacobiPreconditioner<T> jacobi(a);
	REQUIRE_EQ(jacobi.init(), 0);
	const SMM::Vector<T> in = problems::randomVector<T>(30, 1);
	SMM::Vector<T> out(30);
	REQUIRE_EQ(jacobi.apply(in, out), 0);
	for (int i = 0; i < 30; ++i) {
		CHECK_NEAR(out[i], static_cast<double>(in[i]) / static_cast<double>(a.getValue(i, i)), tolerance<T>());
	}
	const SMM::CSRMatrix<T> zeroDiagonal = problems::fromDense<T>(2, 2, {1, 1, 1, 0});
	SMM::JacobiPreconditioner<T> failing(zeroDiagonal);
	CHECK_EQ(failing.init(), 1);
	CHECK_NE(failing.apply(in, out), 0);
}

TEST_CASE_FLOATS(symmetric_gauss_seidel_inverts_its_product_form) {
	for (const bool symmetric : {true, false}) {
		CONTEXT(symmetric ? "symmetric" : "non-symmetric");
		const int n = 40;
		const SMM::CSRMatrix<T> a = symmetric ? problems::randomSPD<T>(n, 3, 21) : problems::randomNonSymmetric<T>(n, 3, 22);
		SMM::SymmetricGaussSeidelPreconditioner<T> sgs(a);
		REQUIRE_EQ(sgs.init(), 0);
		// M = (D + L) D^-1 (D + U), built densely
		const Dense dense = problems::toDense(a);
		const auto size = static_cast<std::size_t>(n);
		Dense lower(size * size, 0.0L), upperScaled(size * size, 0.0L);
		for (std::size_t i = 0; i < size; ++i) {
			for (std::size_t j = 0; j < size; ++j) {
				if (j <= i) {
					lower[i * size + j] = dense[i * size + j];
				}
				if (j >= i) {
					upperScaled[i * size + j] = dense[i * size + j] / dense[i * size + i];
				}
			}
		}
		const Dense m = multiply(lower, upperScaled, size);
		checkApply<T>(sgs, m, n, false, tolerance<T>());
		checkApply<T>(sgs, m, n, true, tolerance<T>());
	}
}

TEST_CASE_FLOATS(symmetric_gauss_seidel_needs_a_non_zero_diagonal) {
	// Not stored, stored as zero, and (accepted) a tiny but non zero diagonal
	const SMM::CSRMatrix<T> missing = problems::fromDense<T>(2, 2, {4, 1, 1, 0});
	SMM::TripletMatrix<T> triplet(2, 2);
	triplet.addEntry(0, 0, T(1));
	triplet.addEntry(0, 1, T(1));
	triplet.addEntry(1, 0, T(1));
	triplet.addEntry(1, 1, T(0));
	const SMM::CSRMatrix<T> storedZero(triplet);
	const SMM::CSRMatrix<T> tiny = problems::fromDense<T>(2, 2, {4, 1, 1, 4}, 1e-30);
	T in[2] = {1, 1};
	T out[2] = {};
	SMM::SymmetricGaussSeidelPreconditioner<T> a(missing), b(storedZero), c(tiny);
	CHECK_EQ(a.init(), 1);
	CHECK_EQ(b.init(), 1);
	CHECK_EQ(c.init(), 0);
	CHECK_NE(a.apply(in, out), 0);
	CHECK_NE(b.apply(in, out), 0);
	CHECK_EQ(c.apply(in, out), 0);
	// Through getPreconditioner the failure is remembered: apply keeps failing
	const auto fromMatrix = storedZero.template getPreconditioner<SMM::SolverPreconditioner::SYMMETRIC_GAUSS_SEIDEL>();
	CHECK_NE(fromMatrix.apply(in, out), 0);
}

TEST_CASE_FLOATS(ic0_reproduces_the_matrix_on_its_pattern) {
	const SMM::CSRMatrix<T> problemsToCheck[] = {problems::randomSPD<T>(60, 4, 31), problems::poisson2D<T>(8)};
	for (const SMM::CSRMatrix<T>& a : problemsToCheck) {
		SMM::IC0Preconditioner<T> ic0(a);
		REQUIRE_EQ(ic0.init(), 0);
		const SMM::CSRMatrix<T> factor = ic0.getFactor();
		const int n = a.getDenseRowCount();
		const auto size = static_cast<std::size_t>(n);
		const Dense l = problems::toDense(factor);
		const Dense llt = multiply(l, transposed(l, size), size);
		const Dense dense = problems::toDense(a);
		int patternSize = 0;
		for (const auto& entry : a) {
			if (entry.getCol() <= entry.getRow()) {
				++patternSize;
				const std::size_t k = static_cast<std::size_t>(entry.getRow()) * size + static_cast<std::size_t>(entry.getCol());
				CHECK_NEAR(llt[k], dense[k], tolerance<T>() * std::abs(static_cast<double>(dense[k])) + tolerance<T>());
			}
		}
		// L has exactly the pattern of the lower triangle of A, with a positive diagonal
		CHECK_EQ(factor.getNonZeroCount(), patternSize);
		for (const auto& entry : factor) {
			CHECK(entry.getCol() <= entry.getRow());
			CHECK(a.getValue(entry.getRow(), entry.getCol()) != T(0));
			if (entry.getRow() == entry.getCol()) {
				CHECK_GT(entry.getValue(), T(0));
			}
		}
		checkApply<T>(ic0, llt, n, false, tolerance<T>());
		checkApply<T>(ic0, llt, n, true, tolerance<T>());
	}
}

TEST_CASE_FLOATS(ic0_is_exact_cholesky_without_fill_in) {
	// A tridiagonal matrix has no fill-in, so IC(0) is the complete Cholesky factorisation: L L^T = A everywhere
	const int n = 25;
	const SMM::CSRMatrix<T> a = problems::laplacian1D<T>(n);
	SMM::IC0Preconditioner<T> ic0(a);
	REQUIRE_EQ(ic0.init(), 0);
	const auto size = static_cast<std::size_t>(n);
	const Dense l = problems::toDense(ic0.getFactor());
	const Dense llt = multiply(l, transposed(l, size), size);
	const Dense dense = problems::toDense(a);
	for (std::size_t k = 0; k < size * size; ++k) {
		CHECK_NEAR(llt[k], dense[k], tolerance<T>());
	}
}

TEST_CASE_FLOATS(ic0_reports_matrices_that_are_not_positive_definite) {
	const std::vector<std::vector<double>> notPositiveDefinite = {
		{1, 2, 2, 1}, // indefinite: second pivot 1 - 4 < 0
		{1, 1, 1, 1}, // singular: second pivot exactly 0
		{-4, 1, 1, -4}, // negative definite
	};
	for (const auto& dense : notPositiveDefinite) {
		const SMM::CSRMatrix<T> a = problems::fromDense<T>(2, 2, dense);
		SMM::IC0Preconditioner<T> ic0(a);
		CHECK_EQ(ic0.init(), 2);
		T in[2] = {1, 1};
		T out[2];
		CHECK_NE(ic0.apply(in, out), 0);
		CHECK_EQ(ic0.getFactor().getNonZeroCount(), 0);
	}
	const SMM::CSRMatrix<T> offDiagonal = problems::fromDense<T>(2, 2, {0, 1, 1, 0});
	SMM::IC0Preconditioner<T> missingDiagonal(offDiagonal);
	CHECK_EQ(missingDiagonal.init(), 1);
	const SMM::CSRMatrix<T> rectangular = problems::randomRectangular<T>(3, 4, 0.5, 1);
	SMM::IC0Preconditioner<T> notSquare(rectangular);
	CHECK_EQ(notSquare.init(), 1);
	// apply() before init() fails
	const SMM::CSRMatrix<T> spd = problems::laplacian1D<T>(3);
	SMM::IC0Preconditioner<T> uninitialised(spd);
	T in[3] = {1, 1, 1};
	T out[3];
	CHECK_NE(uninitialised.apply(in, out), 0);
}

TEST_CASE_FLOATS(ilu0_reproduces_the_matrix_on_its_pattern) {
	const SMM::CSRMatrix<T> problemsToCheck[] = {
		problems::randomNonSymmetric<T>(60, 4, 41), problems::convectionDiffusion2D<T>(8, 30.0, 5.0)};
	for (const SMM::CSRMatrix<T>& a : problemsToCheck) {
		SMM::ILU0Preconditioner<T> ilu0(a);
		REQUIRE_EQ(ilu0.init(), 0);
		const SMM::CSRMatrix<T> factors = ilu0.getFactors();
		const int n = a.getDenseRowCount();
		const auto size = static_cast<std::size_t>(n);
		Dense l(size * size, 0.0L), u(size * size, 0.0L);
		for (const auto& entry : factors) {
			const std::size_t k = static_cast<std::size_t>(entry.getRow()) * size + static_cast<std::size_t>(entry.getCol());
			(entry.getCol() < entry.getRow() ? l : u)[k] = entry.getValue();
		}
		for (std::size_t i = 0; i < size; ++i) {
			l[i * size + i] = 1;
		}
		const Dense lu = multiply(l, u, size);
		const Dense dense = problems::toDense(a);
		CHECK(factors.getRowOffsets() == a.getRowOffsets());
		CHECK(factors.getColumnIndices() == a.getColumnIndices());
		for (const auto& entry : a) {
			const std::size_t k = static_cast<std::size_t>(entry.getRow()) * size + static_cast<std::size_t>(entry.getCol());
			CHECK_NEAR(lu[k], dense[k], tolerance<T>() * std::abs(static_cast<double>(dense[k])) + tolerance<T>());
		}
		checkApply<T>(ilu0, lu, n, false, tolerance<T>());
		checkApply<T>(ilu0, lu, n, true, tolerance<T>());
	}
}

TEST_CASE_FLOATS(ilu0_is_exact_lu_without_fill_in) {
	// Tridiagonal: no fill-in, so L U = A exactly
	const int n = 20;
	SMM::TripletMatrix<T> triplet(n, n);
	for (int i = 0; i < n; ++i) {
		triplet.addEntry(i, i, T(3));
		if (i > 0) triplet.addEntry(i, i - 1, T(-2));
		if (i + 1 < n) triplet.addEntry(i, i + 1, T(0.5));
	}
	const SMM::CSRMatrix<T> a(triplet);
	SMM::ILU0Preconditioner<T> ilu0(a);
	REQUIRE_EQ(ilu0.init(), 0);
	const SMM::Vector<T> b = problems::randomVector<T>(n, 3);
	SMM::Vector<T> x(n);
	REQUIRE_EQ(ilu0.apply(b, x), 0);
	CHECK_LE(problems::residualNorm(a, b.data(), x.data()), tolerance<T>() * problems::norm(n, b.data()));
}

TEST_CASE_FLOATS(ilu0_reports_unusable_pivots) {
	const SMM::CSRMatrix<T> offDiagonal = problems::fromDense<T>(2, 2, {0, 1, 1, 0});
	SMM::ILU0Preconditioner<T> missing(offDiagonal);
	CHECK_EQ(missing.init(), 1);
	const SMM::CSRMatrix<T> ones = problems::fromDense<T>(2, 2, {1, 1, 1, 1});
	SMM::ILU0Preconditioner<T> singular(ones);
	CHECK_EQ(singular.init(), 2);
	SMM::TripletMatrix<T> triplet(2, 2);
	triplet.addEntry(0, 0, T(0));
	triplet.addEntry(0, 1, T(1));
	triplet.addEntry(1, 0, T(1));
	triplet.addEntry(1, 1, T(1));
	const SMM::CSRMatrix<T> storedZero(triplet);
	SMM::ILU0Preconditioner<T> zeroPivot(storedZero);
	CHECK_EQ(zeroPivot.init(), 2);
	T in[2] = {1, 1};
	T out[2];
	CHECK_NE(zeroPivot.apply(in, out), 0);
	CHECK_NE(zeroPivot.applyTranspose(in, out), 0);
}

TEST_CASE(get_preconditioner_returns_initialised_objects) {
	const SMM::CSRMatrix<double> a = problems::poisson2D<double>(5);
	const auto none = a.getPreconditioner<SMM::SolverPreconditioner::NONE>();
	const auto jacobi = a.getPreconditioner<SMM::SolverPreconditioner::JACOBI>();
	const auto sgs = a.getPreconditioner<SMM::SolverPreconditioner::SYMMETRIC_GAUSS_SEIDEL>();
	const auto ic0 = a.getPreconditioner<SMM::SolverPreconditioner::IC0>();
	const auto ilu0 = a.getPreconditioner<SMM::SolverPreconditioner::ILU0>();
	static_assert(std::is_same_v<std::decay_t<decltype(none)>, SMM::NoPreconditioner>);
	static_assert(std::is_same_v<std::decay_t<decltype(jacobi)>, SMM::JacobiPreconditioner<double>>);
	static_assert(std::is_same_v<std::decay_t<decltype(sgs)>, SMM::SymmetricGaussSeidelPreconditioner<double>>);
	static_assert(std::is_same_v<std::decay_t<decltype(ic0)>, SMM::IC0Preconditioner<double>>);
	static_assert(std::is_same_v<std::decay_t<decltype(ilu0)>, SMM::ILU0Preconditioner<double>>);
	const SMM::Vector<double> in(25, 1.0);
	SMM::Vector<double> out(25);
	CHECK_EQ(jacobi.apply(in, out), 0);
	CHECK_EQ(sgs.apply(in, out), 0);
	CHECK_EQ(ic0.apply(in, out), 0);
	CHECK_EQ(ilu0.apply(in, out), 0);
	// For a symmetric matrix ILU(0) and IC(0) define the same M = L D U, so they agree
	SMM::Vector<double> viaIc0(25);
	REQUIRE_EQ(ic0.apply(in, viaIc0), 0);
	CHECK_LE(problems::relativeError(out.data(), std::vector<long double>(viaIc0.begin(), viaIc0.end())), 1e-13);

#if defined(__GNUC__)
#pragma GCC diagnostic push
#pragma GCC diagnostic ignored "-Wdeprecated-declarations"
#endif
	// The old misspelling still names the same kind
	static_assert(SMM::SolverPreconditioner::SYMMETRIC_GAUS_SEIDEL == SMM::SolverPreconditioner::SYMMETRIC_GAUSS_SEIDEL);
#if defined(__GNUC__)
#pragma GCC diagnostic pop
#endif
}

RUN_ALL_TESTS()
