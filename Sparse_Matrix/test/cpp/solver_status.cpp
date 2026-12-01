// Tests for the status codes returned by the iterative solvers: every SolverStatus value is produced by
// at least one case below, and no solver may report SUCCESS with a non-finite or unconverged solution.
#include "doctest/doctest.h"
#include "sparse_matrix_math.h"
#include "test_common.h"
#include <cmath>
#include <limits>
#include <string>
#include <type_traits>
#include <vector>

namespace {

enum class Solver {
	CG,
	CG_IC0,
	BICG_SYMMETRIC,
	CGS,
	BICGSTAB,
	BICGSTAB_SGS
};

const char* solverName(Solver solver) {
	switch(solver) {
		case Solver::CG: return "ConjugateGradient";
		case Solver::CG_IC0: return "ConjugateGradient + IC0";
		case Solver::BICG_SYMMETRIC: return "BiCGSymmetric";
		case Solver::CGS: return "ConjugateGradientSquared";
		case Solver::BICGSTAB: return "BiCGStab";
		case Solver::BICGSTAB_SGS: return "BiCGStab + SGS";
	}
	return "";
}

const std::vector<Solver> allSolvers = {
	Solver::CG, Solver::CG_IC0, Solver::BICG_SYMMETRIC, Solver::CGS, Solver::BICGSTAB, Solver::BICGSTAB_SGS
};

const std::vector<Solver> unpreconditionedSolvers = {
	Solver::CG, Solver::BICG_SYMMETRIC, Solver::CGS, Solver::BICGSTAB
};

template<typename T>
SMM::SolverStatus solve(Solver solver, const SMM::CSRMatrix<T>& a, SMM::Vector<T>& b, SMM::Vector<T>& x, int maxIterations, T eps) {
	switch(solver) {
		case Solver::CG:
			return SMM::ConjugateGradient<T>(a, b, x, x, maxIterations, eps);
		case Solver::CG_IC0: {
			typename SMM::CSRMatrix<T>::IC0Preconditioner M(a);
			if(M.init() != 0) {
				return SMM::SolverStatus::PRECONDITIONER_FAILED;
			}
			return SMM::ConjugateGradient<T>(a, b, x, x, maxIterations, eps, M);
		}
		case Solver::BICG_SYMMETRIC:
			return SMM::BiCGSymmetric<T>(a, b, x, maxIterations, eps);
		case Solver::CGS:
			return SMM::ConjugateGradientSquared<T>(a, b, x, maxIterations, eps);
		case Solver::BICGSTAB:
			return SMM::BiCGStab<T>(a, b, x, maxIterations, eps);
		case Solver::BICGSTAB_SGS: {
			using SGS = typename SMM::CSRMatrix<T>::SGSPreconditioner;
			const SGS& M = a.template getPreconditioner<SMM::SolverPreconditioner::SYMMETRIC_GAUS_SEIDEL>();
			return SMM::BiCGStab<SGS, T>(a, b, x, maxIterations, eps, M);
		}
	}
	return SMM::SolverStatus::DIVERGED;
}

/// Build a CSR matrix from a dense row-major array, skipping zeros
template<typename T>
SMM::CSRMatrix<T> fromDense(const int n, const std::vector<double>& dense, const double scale = 1.0) {
	SMM::TripletMatrix<T> triplet(n, n);
	for(int i = 0; i < n; ++i) {
		for(int j = 0; j < n; ++j) {
			if(dense[i * n + j] != 0) {
				triplet.addEntry(i, j, T(dense[i * n + j] * scale));
			}
		}
	}
	return SMM::CSRMatrix<T>(triplet);
}

/// The n x n matrix tridiag(-1, 2, -1) (1D Laplacian): SPD with condition number ~ 4n^2 / pi^2
template<typename T>
SMM::CSRMatrix<T> laplacian1D(const int n) {
	SMM::TripletMatrix<T> triplet(n, n, 3 * n);
	for(int i = 0; i < n; ++i) {
		triplet.addEntry(i, i, T(2));
		if(i > 0) {
			triplet.addEntry(i, i - 1, T(-1));
		}
		if(i + 1 < n) {
			triplet.addEntry(i, i + 1, T(-1));
		}
	}
	return SMM::CSRMatrix<T>(triplet);
}

/// The 5-point Laplacian on a k x k grid (n = k^2). Incomplete Cholesky is not exact for it, so the
/// preconditioned solvers also need several iterations.
template<typename T>
SMM::CSRMatrix<T> laplacian2D(const int k) {
	const int n = k * k;
	SMM::TripletMatrix<T> triplet(n, n, 5 * n);
	for(int i = 0; i < k; ++i) {
		for(int j = 0; j < k; ++j) {
			const int row = i * k + j;
			triplet.addEntry(row, row, T(4));
			if(i > 0) triplet.addEntry(row, row - k, T(-1));
			if(i + 1 < k) triplet.addEntry(row, row + k, T(-1));
			if(j > 0) triplet.addEntry(row, row - 1, T(-1));
			if(j + 1 < k) triplet.addEntry(row, row + 1, T(-1));
		}
	}
	return SMM::CSRMatrix<T>(triplet);
}

/// Diagonal matrix whose entries are spread evenly on a log scale over the given number of decades.
/// Krylov methods in floating point need noticeably more than n iterations for it.
template<typename T>
SMM::CSRMatrix<T> spreadDiagonal(const int n, const double decades) {
	SMM::TripletMatrix<T> triplet(n, n, n);
	for(int i = 0; i < n; ++i) {
		triplet.addEntry(i, i, T(std::pow(10.0, decades * i / (n - 1))));
	}
	return SMM::CSRMatrix<T>(triplet);
}

/// The right hand side for which the solution is a vector of ones
template<typename T>
SMM::Vector<T> rhsForOnes(const SMM::CSRMatrix<T>& a) {
	SMM::Vector<T> ones(a.getDenseRowCount(), T(1));
	SMM::Vector<T> b(a.getDenseRowCount(), T(0));
	a.rMult(ones, b);
	return b;
}

/// L2 norm of b - a.x computed in double precision
template<typename T>
double trueResidual(const SMM::CSRMatrix<T>& a, const SMM::Vector<T>& b, const SMM::Vector<T>& x) {
	std::vector<double> r(a.getDenseRowCount());
	for(int i = 0; i < a.getDenseRowCount(); ++i) {
		r[i] = b[i];
	}
	for(const auto& el : a) {
		r[el.getRow()] -= double(el.getValue()) * double(x[el.getCol()]);
	}
	double sum = 0;
	for(const double ri : r) {
		sum += ri * ri;
	}
	return std::sqrt(sum);
}

template<typename T>
bool allFinite(const SMM::Vector<T>& x) {
	for(const T xi : x) {
		if(!std::isfinite(xi)) {
			return false;
		}
	}
	return true;
}

template<typename T>
double maxErrorFromOnes(const SMM::Vector<T>& x) {
	double error = 0;
	for(const T xi : x) {
		error = std::max(error, std::abs(double(xi) - 1.0));
	}
	return error;
}

}

TEST_CASE_TEMPLATE("Solvers report MAX_ITERATIONS_REACHED when the residual is still above eps", T, float, double) {
	const int n = 100;
	const SMM::CSRMatrix<T> a = laplacian2D<T>(10);
	for(const Solver solver : allSolvers) {
		const std::string name = solverName(solver);
		CAPTURE(name);
		SMM::Vector<T> b(n, T(1));
		SMM::Vector<T> x(n, T(0));
		CHECK_EQ(solve<T>(solver, a, b, x, 2, l2Eps<T>()), SMM::SolverStatus::MAX_ITERATIONS_REACHED);
		CHECK(allFinite(x));
		CHECK_GT(trueResidual(a, b, x), double(l2Eps<T>()));
	}
}

TEST_CASE_TEMPLATE("Solvers honour maxIterations larger than the matrix size", T, float, double) {
	// This system needs more than n iterations in floating point. The solvers used to cap maxIterations
	// at n and then return SUCCESS anyway.
	const int n = 20;
	const double decades = std::is_same_v<T, float> ? 3 : 6;
	const T eps = std::is_same_v<T, float> ? T(1e-4) : T(1e-10);
	const SMM::CSRMatrix<T> a = spreadDiagonal<T>(n, decades);
	for(const Solver solver : unpreconditionedSolvers) {
		const std::string name = solverName(solver);
		CAPTURE(name);
		{
			// n iterations (the old cap, and the default for -1) are not enough
			SMM::Vector<T> b(n, T(1));
			SMM::Vector<T> x(n, T(0));
			CHECK_EQ(solve<T>(solver, a, b, x, n, eps), SMM::SolverStatus::MAX_ITERATIONS_REACHED);
		}
		SMM::Vector<T> b(n, T(1));
		SMM::Vector<T> x(n, T(0));
		REQUIRE_EQ(solve<T>(solver, a, b, x, 20 * n, eps), SMM::SolverStatus::SUCCESS);
		CHECK_LE(trueResidual(a, b, x), 2 * double(eps));
	}
}

TEST_CASE_TEMPLATE("Solvers report SUCCESS without iterating when the initial guess is the solution", T, float, double) {
	// The first iteration used to compute 0 / 0 and return SUCCESS with NaN in x
	const int n = 10;
	const SMM::CSRMatrix<T> a = laplacian1D<T>(n);
	for(const Solver solver : allSolvers) {
		const std::string name = solverName(solver);
		CAPTURE(name);
		SMM::Vector<T> b = rhsForOnes(a);
		SMM::Vector<T> x(n, T(1));
		CHECK_EQ(solve<T>(solver, a, b, x, -1, l2Eps<T>()), SMM::SolverStatus::SUCCESS);
		CHECK_EQ(maxErrorFromOnes(x), 0.0);
	}
}

TEST_CASE_TEMPLATE("BiCGStab solves the identity in one step", T, float, double) {
	// s = r - alpha * A.p is exactly zero here; omega used to be computed as 0 / 0
	const int n = 4;
	const SMM::CSRMatrix<T> a = fromDense<T>(n, {1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1});
	SMM::Vector<T> b({T(1), T(2), T(3), T(4)});
	SMM::Vector<T> x(n, T(0));
	REQUIRE_EQ(SMM::BiCGStab<T>(a, b, x, -1, l2Eps<T>()), SMM::SolverStatus::SUCCESS);
	for(int i = 0; i < n; ++i) {
		CHECK_EQ(x[i], doctest::Approx(T(i + 1)));
	}
}

TEST_CASE_TEMPLATE("ConjugateGradient writes the initial guess to x when it is already the solution", T, float, double) {
	const int n = 10;
	const SMM::CSRMatrix<T> a = laplacian1D<T>(n);
	SMM::Vector<T> b = rhsForOnes(a);
	SMM::Vector<T> x0(n, T(1));
	SMM::Vector<T> x(n, T(-7));
	REQUIRE_EQ(SMM::ConjugateGradient<T>(a, b, x0, x, -1, l2Eps<T>()), SMM::SolverStatus::SUCCESS);
	CHECK_EQ(maxErrorFromOnes(x), 0.0);
}

TEST_CASE_TEMPLATE("Solvers report DIVERGED on breakdown", T, float, double) {
	// A = [[0, 1], [1, 0]], b = [1, 0]: (A.r0, r0) = 0, so alpha cannot be computed in the first iteration
	const SMM::CSRMatrix<T> a = fromDense<T>(2, {0, 1, 1, 0});
	for(const Solver solver : unpreconditionedSolvers) {
		const std::string name = solverName(solver);
		CAPTURE(name);
		SMM::Vector<T> b({T(1), T(0)});
		SMM::Vector<T> x(2, T(0));
		CHECK_EQ(solve<T>(solver, a, b, x, -1, l2Eps<T>()), SMM::SolverStatus::DIVERGED);
		CHECK(allFinite(x));
	}
}

TEST_CASE_TEMPLATE("Solvers report DIVERGED instead of SUCCESS when the residual is not finite", T, float, double) {
	const int n = 10;
	const SMM::CSRMatrix<T> a = laplacian1D<T>(n);
	for(const Solver solver : allSolvers) {
		const std::string name = solverName(solver);
		CAPTURE(name);
		SMM::Vector<T> b(n, T(1));
		b[3] = std::numeric_limits<T>::quiet_NaN();
		SMM::Vector<T> x(n, T(0));
		CHECK_EQ(solve<T>(solver, a, b, x, -1, l2Eps<T>()), SMM::SolverStatus::DIVERGED);
	}
}

TEST_CASE_TEMPLATE("BiCGStab reports PRECONDITIONER_FAILED when SGS meets a zero or missing diagonal", T, float, double) {
	using SGS = typename SMM::CSRMatrix<T>::SGSPreconditioner;
	std::vector<double> dense;
	const std::vector<std::vector<double>> matrices = {
		{0, 1, 1, 0},      // (0, 0) is not stored: the first row has no diagonal entry
		{4, 1, 1, 0},      // (1, 1) is not stored: the last row has no diagonal entry
	};
	DOCTEST_VALUE_PARAMETERIZED_DATA(dense, matrices);

	const SMM::CSRMatrix<T> a = fromDense<T>(2, dense);
	const SGS& M = a.template getPreconditioner<SMM::SolverPreconditioner::SYMMETRIC_GAUS_SEIDEL>();
	SMM::Vector<T> b({T(1), T(1)});
	SMM::Vector<T> x(2, T(0));
	CHECK_EQ(SMM::BiCGStab<SGS, T>(a, b, x, -1, l2Eps<T>(), M), SMM::SolverStatus::PRECONDITIONER_FAILED);
}

TEST_CASE_TEMPLATE("SGS preconditioner rejects an explicitly stored zero on the diagonal", T, float, double) {
	// A diagonal entry stored with the value 0 makes M singular, a tiny but non zero one does not
	SMM::TripletMatrix<T> triplet(2, 2);
	triplet.addEntry(0, 0, T(1));
	triplet.addEntry(1, 1, T(0));
	triplet.addEntry(0, 1, T(1));
	triplet.addEntry(1, 0, T(1));
	const SMM::CSRMatrix<T> a(triplet);
	const auto& M = a.template getPreconditioner<SMM::SolverPreconditioner::SYMMETRIC_GAUS_SEIDEL>();
	T rhs[2] = {T(1), T(1)};
	T out[2] = {};
	CHECK_NE(M.apply(rhs, out), 0);
}

TEST_CASE_TEMPLATE("SGS preconditioned BiCGStab does not depend on the scale of the matrix", T, float, double) {
	// Diagonal entries of 4e-6 used to be rejected by an absolute 1e-5 pivot threshold and the solver
	// returned SUCCESS with a wrong (or NaN) solution
	double scale = 1;
	const std::vector<double> scales = {1.0, 1e-6, 1e6};
	DOCTEST_VALUE_PARAMETERIZED_DATA(scale, scales);
	CAPTURE(scale);

	const SMM::CSRMatrix<T> a = fromDense<T>(3, {4, 1, 0, 1, 4, 1, 0, 1, 4}, scale);
	SMM::Vector<T> b = rhsForOnes(a);
	SMM::Vector<T> x(3, T(0));
	using SGS = typename SMM::CSRMatrix<T>::SGSPreconditioner;
	const SGS& M = a.template getPreconditioner<SMM::SolverPreconditioner::SYMMETRIC_GAUS_SEIDEL>();
	REQUIRE_EQ(SMM::BiCGStab<SGS, T>(a, b, x, -1, l2Eps<T>(), M), SMM::SolverStatus::SUCCESS);
	CHECK_LE(maxErrorFromOnes(x), double(infEps<T>()));
}

TEST_CASE_TEMPLATE("IC0 factorization reports a matrix which is not positive definite", T, float, double) {
	std::vector<double> dense;
	const std::vector<std::vector<double>> matrices = {
		{1, 2, 2, 1},   // indefinite: the second pivot is 1 - 4 < 0
		{0, 1, 1, 0},   // zero pivot
		{1, 1, 1, 1},   // singular: the second pivot is exactly 0
	};
	DOCTEST_VALUE_PARAMETERIZED_DATA(dense, matrices);
	const SMM::CSRMatrix<T> a = fromDense<T>(2, dense);
	typename SMM::CSRMatrix<T>::IC0Preconditioner M(a);
	CHECK_NE(M.init(), 0);
}

TEST_CASE("Solvers on sherman1 (symmetric negative definite, condition number 1.6e4)") {
	// The solution is a vector of ones. With ||b - Ax|| <= eps the error is bounded by eps / |lambda_min|,
	// where |lambda_min| = 3.2e-4, so eps = 1e-8 gives an error below 3.1e-5.
	const std::string matrixPath = getMatrixPath("sherman1_1000_1000_2375.mtx");
	SMM::CSRMatrix<double> m;
	REQUIRE_EQ(SMM::loadMatrix(matrixPath.c_str(), m), SMM::MatrixLoadStatus::SUCCESS);
	REQUIRE_EQ(m.getDenseRowCount(), 1000);
	const double eps = 1e-8;
	for(const Solver solver : {Solver::CG, Solver::BICG_SYMMETRIC, Solver::CGS, Solver::BICGSTAB, Solver::BICGSTAB_SGS}) {
		const std::string name = solverName(solver);
		CAPTURE(name);
		SMM::Vector<double> rhs = sumColumsPerRow(m);
		SMM::Vector<double> x(m.getDenseRowCount(), 0);
		REQUIRE_EQ(solve<double>(solver, m, rhs, x, -1, eps), SMM::SolverStatus::SUCCESS);
		CHECK_LE(maxErrorFromOnes(x), 1e-4);
	}
}
