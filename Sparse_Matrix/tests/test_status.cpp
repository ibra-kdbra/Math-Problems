// What the solvers report: every SolverStatus value, the iteration limit, breakdowns, non-finite input,
// failing preconditioners, and known iteration counts from Krylov theory.
#include "harness.h"
#include "problems.h"

#include <cmath>
#include <limits>
#include <string>
#include <vector>

namespace {

enum class Method { CG, CG_IC0, BICG_SYMMETRIC, BICG, CGS, BICGSTAB, BICGSTAB_SGS };

const std::vector<Method> everyMethod = {Method::CG, Method::CG_IC0, Method::BICG_SYMMETRIC, Method::BICG, Method::CGS,
	Method::BICGSTAB, Method::BICGSTAB_SGS};
const std::vector<Method> unpreconditioned = {Method::CG, Method::BICG_SYMMETRIC, Method::BICG, Method::CGS,
	Method::BICGSTAB};

std::string name(Method method) {
	switch (method) {
	case Method::CG: return "ConjugateGradient";
	case Method::CG_IC0: return "ConjugateGradient + IC0";
	case Method::BICG_SYMMETRIC: return "BiCGSymmetric";
	case Method::BICG: return "BiCG";
	case Method::CGS: return "ConjugateGradientSquared";
	case Method::BICGSTAB: return "BiCGStab";
	case Method::BICGSTAB_SGS: return "BiCGStab + SGS";
	}
	return "";
}

template<typename T>
SMM::SolverStatus solve(Method method, const SMM::CSRMatrix<T>& a, const T* b, T* x, int maxIterations, T eps,
	SMM::SolverInfo* info = nullptr) {
	switch (method) {
	case Method::CG: return SMM::ConjugateGradient(a, b, x, x, maxIterations, eps, SMM::NoPreconditioner{}, info);
	case Method::CG_IC0: {
		SMM::IC0Preconditioner<T> ic0(a);
		ic0.init(); // a failure shows up as PRECONDITIONER_FAILED
		return SMM::ConjugateGradient(a, b, x, x, maxIterations, eps, ic0, info);
	}
	case Method::BICG_SYMMETRIC: return SMM::BiCGSymmetric(a, b, x, maxIterations, eps, SMM::NoPreconditioner{}, info);
	case Method::BICG: return SMM::BiCG(a, b, x, maxIterations, eps, SMM::NoPreconditioner{}, info);
	case Method::CGS: return SMM::ConjugateGradientSquared(a, b, x, maxIterations, eps, SMM::NoPreconditioner{}, info);
	case Method::BICGSTAB: return SMM::BiCGStab(a, b, x, maxIterations, eps, SMM::NoPreconditioner{}, info);
	case Method::BICGSTAB_SGS:
		return SMM::BiCGStab(a, b, x, maxIterations, eps,
			a.template getPreconditioner<SMM::SolverPreconditioner::SYMMETRIC_GAUSS_SEIDEL>(), info);
	}
	return SMM::SolverStatus::INVALID_ARGUMENT;
}

template<typename T>
bool allFinite(const SMM::Vector<T>& x) {
	for (const T xi : x) {
		if (!std::isfinite(xi)) {
			return false;
		}
	}
	return true;
}

template<typename T>
constexpr T tolerance() {
	return sizeof(T) == sizeof(float) ? T(1e-4) : T(1e-10);
}

} // namespace

TEST_CASE_FLOATS(max_iterations_reached) {
	const SMM::CSRMatrix<T> a = problems::poisson2D<T>(10);
	for (const Method method : everyMethod) {
		CONTEXT(name(method));
		const SMM::Vector<T> b(100, T(1));
		SMM::Vector<T> x(100);
		SMM::SolverInfo info;
		CHECK_EQ(solve(method, a, b.data(), x.data(), 2, tolerance<T>(), &info), SMM::SolverStatus::MAX_ITERATIONS_REACHED);
		CHECK_EQ(info.iterations, 2);
		CHECK(allFinite(x));
		CHECK_GT(problems::residualNorm(a, b.data(), x.data()), static_cast<double>(tolerance<T>()));
		// No iterations allowed at all
		SMM::Vector<T> untouched(100);
		CHECK_EQ(solve(method, a, b.data(), untouched.data(), 0, tolerance<T>(), &info),
			SMM::SolverStatus::MAX_ITERATIONS_REACHED);
		CHECK_EQ(info.iterations, 0);
	}
}

TEST_CASE(iteration_limit_may_exceed_the_matrix_size) {
	// Eigenvalues spread over 8 decades: in floating point CG loses orthogonality and needs well over n
	// iterations, so -1 (= n iterations) is not enough while a larger explicit limit is honoured.
	const int n = 24;
	std::vector<double> spectrum(n);
	for (int i = 0; i < n; ++i) {
		spectrum[static_cast<std::size_t>(i)] = std::pow(10.0, 8.0 * i / (n - 1));
	}
	const SMM::CSRMatrix<double> a = problems::diagonal<double>(spectrum);
	const SMM::Vector<double> b(n, 1.0);
	const double eps = 1e-12 * problems::norm(n, b.data());
	for (const Method method : {Method::CG, Method::BICG_SYMMETRIC}) {
		CONTEXT(name(method));
		SMM::Vector<double> x(n);
		SMM::SolverInfo info;
		CHECK_EQ(solve(method, a, b.data(), x.data(), -1, eps, &info), SMM::SolverStatus::MAX_ITERATIONS_REACHED);
		CHECK_EQ(info.iterations, n);
		SMM::Vector<double> y(n);
		REQUIRE_EQ(solve(method, a, b.data(), y.data(), 20 * n, eps, &info), SMM::SolverStatus::SUCCESS);
		CHECK_GT(info.iterations, n);
		CHECK_LE(problems::residualNorm(a, b.data(), y.data()), eps);
	}
}

TEST_CASE_FLOATS(initial_guess_that_solves_the_system_needs_no_iteration) {
	const SMM::CSRMatrix<T> a = problems::laplacian1D<T>(10);
	const SMM::Vector<T> b = problems::rhsForOnes(a); // r_0 = b - A 1 is exactly zero
	for (const Method method : everyMethod) {
		CONTEXT(name(method));
		SMM::Vector<T> x(10, T(1));
		SMM::SolverInfo info;
		CHECK_EQ(solve(method, a, b.data(), x.data(), -1, tolerance<T>(), &info), SMM::SolverStatus::SUCCESS);
		CHECK_EQ(info.iterations, 0);
		CHECK_EQ(info.residualNorm, 0.0);
		for (const T xi : x) {
			CHECK_EQ(xi, T(1));
		}
	}
	// ConjugateGradient copies the initial guess into the output array
	const SMM::Vector<T> x0(10, T(1));
	SMM::Vector<T> x(10, T(-7));
	REQUIRE_EQ(SMM::ConjugateGradient(a, b, x0, x, -1, tolerance<T>()), SMM::SolverStatus::SUCCESS);
	for (const T xi : x) {
		CHECK_EQ(xi, T(1));
	}
	// A zero right-hand side is solved by x = 0 immediately
	const SMM::Vector<T> zero(10);
	SMM::Vector<T> y(10);
	CHECK_EQ(SMM::BiCGStab(a, zero, y, -1, T(0)), SMM::SolverStatus::SUCCESS);
}

TEST_CASE_FLOATS(identity_is_solved_in_one_step) {
	// BiCGStab: the half step already leaves s = r - alpha A p = 0, so omega (0/0) is never computed
	const SMM::CSRMatrix<T> identity = problems::diagonal<T>({1, 1, 1, 1});
	const SMM::Vector<T> b{T(1), T(2), T(3), T(4)};
	for (const Method method : everyMethod) {
		CONTEXT(name(method));
		SMM::Vector<T> x(4);
		SMM::SolverInfo info;
		REQUIRE_EQ(solve(method, identity, b.data(), x.data(), -1, T(0), &info), SMM::SolverStatus::SUCCESS);
		CHECK_EQ(info.iterations, 1);
		for (int i = 0; i < 4; ++i) {
			CHECK_EQ(x[i], b[i]);
		}
	}
}

TEST_CASE(cg_terminates_after_as_many_steps_as_distinct_eigenvalues) {
	// The CG residual is p_k(A) r_0 with p_k(0) = 1 of degree k; once k equals the number m of distinct
	// eigenvalues, p_k can vanish on the whole spectrum, so CG stops after at most m steps (up to rounding).
	std::vector<double> spectrum;
	for (int i = 0; i < 30; ++i) {
		spectrum.push_back(1.0 + (i % 3)); // eigenvalues 1, 2, 3
	}
	const SMM::CSRMatrix<double> a = problems::diagonal<double>(spectrum);
	const SMM::Vector<double> b = problems::randomVector<double>(30, 1);
	for (const Method method : {Method::CG, Method::BICG_SYMMETRIC, Method::BICG}) {
		CONTEXT(name(method));
		SMM::Vector<double> x(30);
		SMM::SolverInfo info;
		REQUIRE_EQ(solve(method, a, b.data(), x.data(), -1, 1e-12, &info), SMM::SolverStatus::SUCCESS);
		CHECK_EQ(info.iterations, 3);
	}
}

TEST_CASE(exact_factorisations_converge_in_one_step) {
	// With M = A (no fill-in, so the incomplete factorisations are complete) the preconditioned system is the
	// identity and every method converges in a single step.
	const int n = 40;
	const SMM::CSRMatrix<double> spd = problems::laplacian1D<double>(n);
	SMM::TripletMatrix<double> triplet(n, n);
	for (int i = 0; i < n; ++i) {
		triplet.addEntry(i, i, 3.0);
		if (i > 0) triplet.addEntry(i, i - 1, -2.0);
		if (i + 1 < n) triplet.addEntry(i, i + 1, 0.5);
	}
	const SMM::CSRMatrix<double> general(triplet);
	const SMM::Vector<double> b = problems::randomVector<double>(n, 2);
	const double eps = 1e-12 * problems::norm(n, b.data());
	SMM::SolverInfo info;

	const auto ic0 = spd.getPreconditioner<SMM::SolverPreconditioner::IC0>();
	SMM::Vector<double> x(n);
	REQUIRE_EQ(SMM::ConjugateGradient(spd, b, x, x, -1, eps, ic0, &info), SMM::SolverStatus::SUCCESS);
	CHECK_EQ(info.iterations, 1);

	const auto ilu0 = general.getPreconditioner<SMM::SolverPreconditioner::ILU0>();
	for (int method = 0; method < 3; ++method) {
		CONTEXT(std::to_string(method));
		SMM::Vector<double> y(n);
		const SMM::SolverStatus status = method == 0 ? SMM::BiCGStab(general, b, y, -1, eps, ilu0, &info)
			: method == 1 ? SMM::ConjugateGradientSquared(general, b, y, -1, eps, ilu0, &info)
						  : SMM::BiCG(general, b, y, -1, eps, ilu0, &info);
		REQUIRE_EQ(status, SMM::SolverStatus::SUCCESS);
		CHECK_EQ(info.iterations, 1);
	}
}

TEST_CASE_FLOATS(breakdown_is_reported_as_diverged) {
	// A = [[0, 1], [1, 0]], b = (1, 0): (r_0, A r_0) = 0, so the very first step length is 1/0
	const SMM::CSRMatrix<T> a = problems::fromDense<T>(2, 2, {0, 1, 1, 0});
	for (const Method method : unpreconditioned) {
		CONTEXT(name(method));
		const SMM::Vector<T> b{T(1), T(0)};
		SMM::Vector<T> x(2);
		CHECK_EQ(solve(method, a, b.data(), x.data(), -1, tolerance<T>()), SMM::SolverStatus::DIVERGED);
		CHECK(allFinite(x));
	}
}

TEST_CASE_FLOATS(non_finite_input_is_reported_as_diverged) {
	const SMM::CSRMatrix<T> a = problems::laplacian1D<T>(10);
	for (const Method method : everyMethod) {
		for (const T bad : {std::numeric_limits<T>::quiet_NaN(), std::numeric_limits<T>::infinity()}) {
			CONTEXT(name(method));
			SMM::Vector<T> b(10, T(1));
			b[3] = bad;
			SMM::Vector<T> x(10);
			CHECK_EQ(solve(method, a, b.data(), x.data(), -1, tolerance<T>()), SMM::SolverStatus::DIVERGED);
		}
	}
}

TEST_CASE(cg_detects_an_indefinite_matrix) {
	// (p, A p) changes sign on this symmetric indefinite matrix. CG stops; BiCGSymmetric runs the same
	// recurrences without that check and converges.
	const SMM::CSRMatrix<double> a = problems::laplacian1D<double>(50, 0.94);
	const SMM::Vector<double> b = problems::randomVector<double>(50, 4);
	const double eps = 1e-10 * problems::norm(50, b.data());
	SMM::Vector<double> x(50);
	CHECK_EQ(SMM::ConjugateGradient(a, b, x, x, 500, eps), SMM::SolverStatus::DIVERGED);
	SMM::Vector<double> y(50);
	CHECK_EQ(SMM::BiCGSymmetric(a, b, y, 500, eps), SMM::SolverStatus::SUCCESS);
	CHECK_LE(problems::residualNorm(a, b.data(), y.data()), eps);

	// An indefinite preconditioner (Jacobi with diagonal entries of both signs) is caught the same way
	const SMM::CSRMatrix<double> mixed = problems::diagonal<double>({1, -1, 2, -2, 3, -3});
	const auto jacobi = mixed.getPreconditioner<SMM::SolverPreconditioner::JACOBI>();
	const SMM::Vector<double> c{1, 2, 3, 4, 5, 6};
	SMM::Vector<double> z(6);
	// M^-1 A = I here, so this converges in one step without any sign change; the plain CG does not
	CHECK_EQ(SMM::ConjugateGradient(mixed, c, z, z, -1, 1e-12, jacobi), SMM::SolverStatus::SUCCESS);
	SMM::Vector<double> w(6);
	CHECK_EQ(SMM::ConjugateGradient(mixed, c, w, w, -1, 1e-12), SMM::SolverStatus::DIVERGED);
}

TEST_CASE_FLOATS(failing_preconditioners_are_reported) {
	const SMM::Vector<T> b{T(1), T(1)};
	// SGS without a usable diagonal
	const std::vector<std::vector<double>> noDiagonal = {{0, 1, 1, 0}, {4, 1, 1, 0}};
	for (const auto& dense : noDiagonal) {
		const SMM::CSRMatrix<T> a = problems::fromDense<T>(2, 2, dense);
		SMM::Vector<T> x(2);
		CHECK_EQ(solve(Method::BICGSTAB_SGS, a, b.data(), x.data(), -1, tolerance<T>()),
			SMM::SolverStatus::PRECONDITIONER_FAILED);
	}
	// IC0 of an indefinite matrix, and an IC0 whose init() was never called
	const SMM::CSRMatrix<T> indefinite = problems::fromDense<T>(2, 2, {1, 2, 2, 1});
	SMM::Vector<T> x(2);
	CHECK_EQ(solve(Method::CG_IC0, indefinite, b.data(), x.data(), -1, tolerance<T>()),
		SMM::SolverStatus::PRECONDITIONER_FAILED);
	const SMM::CSRMatrix<T> spd = problems::laplacian1D<T>(2);
	SMM::IC0Preconditioner<T> uninitialised(spd);
	CHECK_EQ(SMM::ConjugateGradient(spd, b, x, x, -1, tolerance<T>(), uninitialised), SMM::SolverStatus::PRECONDITIONER_FAILED);
	CHECK_EQ(SMM::BiCG(spd, b, x, -1, tolerance<T>(), uninitialised), SMM::SolverStatus::PRECONDITIONER_FAILED);
	CHECK_EQ(SMM::ConjugateGradientSquared(spd, b, x, -1, tolerance<T>(), uninitialised),
		SMM::SolverStatus::PRECONDITIONER_FAILED);
	CHECK_EQ(SMM::BiCGStab(spd, b, x, -1, tolerance<T>(), uninitialised), SMM::SolverStatus::PRECONDITIONER_FAILED);
	CHECK_EQ(SMM::BiCGSymmetric(spd, b, x, -1, tolerance<T>(), uninitialised), SMM::SolverStatus::PRECONDITIONER_FAILED);
}

TEST_CASE_FLOATS(preconditioned_results_do_not_depend_on_the_matrix_scale) {
	// A tiny diagonal is fine as long as it is not zero: scaling A and b together does not change x
	for (const double scale : {1.0, 1e-6, 1e6}) {
		CONTEXT("scale " + std::to_string(scale));
		const SMM::CSRMatrix<T> a = problems::fromDense<T>(3, 3, {4, 1, 0, 1, 4, 1, 0, 1, 4}, scale);
		const SMM::Vector<T> b = problems::rhsForOnes(a);
		const T eps = static_cast<T>(static_cast<double>(tolerance<T>()) * problems::norm(3, b.data()));
		for (const Method method : {Method::BICGSTAB_SGS, Method::CG_IC0}) {
			SMM::Vector<T> x(3);
			REQUIRE_EQ(solve(method, a, b.data(), x.data(), -1, eps), SMM::SolverStatus::SUCCESS);
			for (const T xi : x) {
				CHECK_NEAR(xi, 1.0, 10 * static_cast<double>(tolerance<T>()));
			}
		}
	}
}

TEST_CASE(invalid_arguments) {
	const SMM::CSRMatrix<double> rectangular = problems::randomRectangular<double>(3, 4, 0.5, 1);
	const SMM::CSRMatrix<double> square = problems::laplacian1D<double>(3);
	const SMM::Vector<double> b(4, 1.0);
	SMM::Vector<double> x(4);
	SMM::SolverInfo info;
	info.iterations = 99;
	CHECK_EQ(SMM::ConjugateGradient(rectangular, b, x, x, -1, 1e-8, SMM::NoPreconditioner{}, &info),
		SMM::SolverStatus::INVALID_ARGUMENT);
	CHECK_EQ(info.iterations, 0);
	CHECK_EQ(SMM::BiCGStab(rectangular, b, x, -1, 1e-8), SMM::SolverStatus::INVALID_ARGUMENT);
	CHECK_EQ(SMM::BiCG(square, b, x, -1, -1.0), SMM::SolverStatus::INVALID_ARGUMENT);
	CHECK_EQ(SMM::ConjugateGradientSquared(square, b, x, -1, std::nan("")), SMM::SolverStatus::INVALID_ARGUMENT);
	CHECK_EQ(SMM::BiCGSymmetric(square, b, x, -1, -0.5), SMM::SolverStatus::INVALID_ARGUMENT);
	// An empty system is solved
	const SMM::CSRMatrix<double> empty;
	CHECK_EQ(SMM::BiCGStab(empty, b, x, -1, 0.0), SMM::SolverStatus::SUCCESS);
	CHECK_EQ(std::string(SMM::toString(SMM::SolverStatus::PRECONDITIONER_FAILED)), std::string("PRECONDITIONER_FAILED"));
}

RUN_ALL_TESTS()
