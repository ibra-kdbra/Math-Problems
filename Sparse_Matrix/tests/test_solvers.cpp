// Every solver with every applicable preconditioner, on symmetric positive definite, negative definite,
// symmetric indefinite and non-symmetric systems, in float and double. Each result is checked twice:
// the residual b - A x recomputed in long double must meet the tolerance, and x must agree with the
// solution of a dense Gaussian elimination in long double.
#include "harness.h"
#include "problems.h"

#include <string>
#include <vector>

namespace {

enum class Method { CG, BICG_SYMMETRIC, BICG, CGS, BICGSTAB };
enum class Kind { NONE, JACOBI, SGS, IC0, ILU0 };

const char* name(Method method) {
	switch (method) {
	case Method::CG: return "ConjugateGradient";
	case Method::BICG_SYMMETRIC: return "BiCGSymmetric";
	case Method::BICG: return "BiCG";
	case Method::CGS: return "ConjugateGradientSquared";
	case Method::BICGSTAB: return "BiCGStab";
	}
	return "";
}

const char* name(Kind kind) {
	switch (kind) {
	case Kind::NONE: return "none";
	case Kind::JACOBI: return "Jacobi";
	case Kind::SGS: return "SGS";
	case Kind::IC0: return "IC0";
	case Kind::ILU0: return "ILU0";
	}
	return "";
}

template<typename T, typename P>
SMM::SolverStatus call(Method method, const SMM::CSRMatrix<T>& a, const T* b, T* x, int maxIterations, T eps,
	const P& preconditioner, SMM::SolverInfo* info) {
	switch (method) {
	case Method::CG: return SMM::ConjugateGradient(a, b, x, x, maxIterations, eps, preconditioner, info);
	case Method::BICG_SYMMETRIC: return SMM::BiCGSymmetric(a, b, x, maxIterations, eps, preconditioner, info);
	case Method::BICG: return SMM::BiCG(a, b, x, maxIterations, eps, preconditioner, info);
	case Method::CGS: return SMM::ConjugateGradientSquared(a, b, x, maxIterations, eps, preconditioner, info);
	case Method::BICGSTAB: return SMM::BiCGStab(a, b, x, maxIterations, eps, preconditioner, info);
	}
	return SMM::SolverStatus::INVALID_ARGUMENT;
}

/// Runs one solve from x = 0 and returns the status; x receives the result.
template<typename T>
SMM::SolverStatus solve(Method method, Kind kind, const SMM::CSRMatrix<T>& a, const T* b, T* x, int maxIterations, T eps,
	SMM::SolverInfo* info = nullptr) {
	switch (kind) {
	case Kind::NONE: return call(method, a, b, x, maxIterations, eps, SMM::NoPreconditioner{}, info);
	case Kind::JACOBI: {
		SMM::JacobiPreconditioner<T> m(a);
		m.init();
		return call(method, a, b, x, maxIterations, eps, m, info);
	}
	case Kind::SGS: return call(method, a, b, x, maxIterations, eps, a.template getPreconditioner<SMM::SolverPreconditioner::SYMMETRIC_GAUSS_SEIDEL>(), info);
	case Kind::IC0: return call(method, a, b, x, maxIterations, eps, a.template getPreconditioner<SMM::SolverPreconditioner::IC0>(), info);
	case Kind::ILU0: return call(method, a, b, x, maxIterations, eps, a.template getPreconditioner<SMM::SolverPreconditioner::ILU0>(), info);
	}
	return SMM::SolverStatus::INVALID_ARGUMENT;
}

template<typename T>
constexpr double relativeTolerance() {
	return sizeof(T) == sizeof(float) ? 1e-5 : 1e-10;
}

template<typename T>
constexpr double solutionTolerance() {
	return sizeof(T) == sizeof(float) ? 2e-3 : 1e-7;
}

/// Solves a x = b for a random b with every method/preconditioner pair and checks the results.
template<typename T>
void checkAll(const std::string& label, const SMM::CSRMatrix<T>& a, const std::vector<Method>& methods,
	const std::vector<Kind>& kinds, std::uint64_t seed) {
	const int n = a.getDenseRowCount();
	const SMM::Vector<T> b = problems::randomVector<T>(n, seed);
	const std::vector<long double> reference = problems::denseSolve(a, b.data());
	const double bNorm = problems::norm(n, b.data());
	const T eps = static_cast<T>(relativeTolerance<T>() * bNorm);
	for (const Method method : methods) {
		for (const Kind kind : kinds) {
			CONTEXT(label + ", " + name(method) + " + " + name(kind));
			SMM::Vector<T> x(n);
			SMM::SolverInfo info;
			const SMM::SolverStatus status = solve(method, kind, a, b.data(), x.data(), 10 * n, eps, &info);
			CHECK_EQ(status, SMM::SolverStatus::SUCCESS);
			// The solver's own residual is evaluated in T, this one in long double: allow for the difference
			CHECK_LE(problems::residualNorm(a, b.data(), x.data()), 1.5 * static_cast<double>(eps));
			CHECK_LE(problems::relativeError(x.data(), reference), solutionTolerance<T>());
			CHECK_GT(info.iterations, 0);
			CHECK_LE(info.residualNorm, static_cast<double>(eps));
		}
	}
}

const std::vector<Method> allMethods = {Method::CG, Method::BICG_SYMMETRIC, Method::BICG, Method::CGS, Method::BICGSTAB};
const std::vector<Method> generalMethods = {Method::BICG, Method::CGS, Method::BICGSTAB};

} // namespace

TEST_CASE_FLOATS(symmetric_positive_definite_systems) {
	const std::vector<Kind> kinds = {Kind::NONE, Kind::JACOBI, Kind::SGS, Kind::IC0, Kind::ILU0};
	checkAll<T>("2D Poisson 12x12", problems::poisson2D<T>(12), allMethods, kinds, 1);
	checkAll<T>("random SPD n=150", problems::randomSPD<T>(150, 4, 2), allMethods, kinds, 2);
	checkAll<T>("1D Laplacian n=60", problems::laplacian1D<T>(60), allMethods, kinds, 3);
	// The stopping test is relative to ||b|| here, so the scale of the matrix must not matter
	checkAll<T>("2D Poisson scaled by 1e-6", problems::poisson2D<T>(10, 1e-6), allMethods, kinds, 4);
	checkAll<T>("2D Poisson scaled by 1e6", problems::poisson2D<T>(10, 1e6), allMethods, kinds, 5);
}

TEST_CASE_FLOATS(non_symmetric_systems) {
	const std::vector<Kind> kinds = {Kind::NONE, Kind::JACOBI, Kind::SGS, Kind::ILU0};
	checkAll<T>("convection-diffusion 12x12", problems::convectionDiffusion2D<T>(12, 40.0, 20.0), generalMethods, kinds, 6);
	checkAll<T>("random non-symmetric n=150", problems::randomNonSymmetric<T>(150, 4, 7), generalMethods, kinds, 7);
	checkAll<T>("random non-symmetric, weak diagonal", problems::randomNonSymmetric<T>(120, 3, 8, 0.6), generalMethods,
		{Kind::NONE, Kind::ILU0}, 8);
}

TEST_CASE_FLOATS(negative_definite_systems) {
	SMM::CSRMatrix<T> a = problems::poisson2D<T>(10);
	a *= T(-1);
	// Jacobi with a negative diagonal is negative definite, which keeps CG's coefficients positive
	checkAll<T>("-(2D Poisson)", a, allMethods, {Kind::NONE, Kind::JACOBI}, 9);
}

TEST_CASE(symmetric_indefinite_systems) {
	// tridiag(-1, 1.06, -1): eigenvalues 1.06 - 2 cos(k pi / 51), k = 1..50, on both sides of zero; the
	// smallest in magnitude is -0.045 (k = 16), so the matrix is indefinite but well conditioned
	const SMM::CSRMatrix<double> a = problems::laplacian1D<double>(50, 0.94);
	checkAll<double>("shifted 1D Laplacian", a, {Method::BICG_SYMMETRIC, Method::BICG, Method::BICGSTAB}, {Kind::NONE}, 10);
}

TEST_CASE(known_solution_of_the_example_problems) {
	// b = A * 1 for the two example matrices generated in data/
	const SMM::CSRMatrix<double> poisson = problems::poisson2D<double>(20);
	const SMM::CSRMatrix<double> convection = problems::convectionDiffusion2D<double>(20, 20.0, 10.0);
	const struct {
		const SMM::CSRMatrix<double>* matrix;
		Method method;
		Kind kind;
	} runs[] = {{&poisson, Method::CG, Kind::IC0}, {&poisson, Method::CG, Kind::NONE},
		{&convection, Method::BICGSTAB, Kind::ILU0}, {&convection, Method::CGS, Kind::SGS},
		{&convection, Method::BICG, Kind::JACOBI}};
	for (const auto& run : runs) {
		CONTEXT(std::string(name(run.method)) + " + " + name(run.kind));
		const SMM::Vector<double> b = problems::rhsForOnes(*run.matrix);
		SMM::Vector<double> x(400);
		REQUIRE_EQ(solve(run.method, run.kind, *run.matrix, b.data(), x.data(), -1, 1e-12 * problems::norm(400, b.data())),
			SMM::SolverStatus::SUCCESS);
		for (const double xi : x) {
			CHECK_NEAR(xi, 1.0, 1e-9);
		}
	}
}

TEST_CASE(preconditioning_reduces_iterations) {
	// On the 2D Poisson matrix the condition number of M^-1 A drops from O(k^2) with every preconditioner,
	// so fewer CG iterations are needed: IC0 and SGS by a factor of about two or more.
	const SMM::CSRMatrix<double> a = problems::poisson2D<double>(30);
	const SMM::Vector<double> b = problems::randomVector<double>(900, 11);
	const double eps = 1e-10 * problems::norm(900, b.data());
	int iterations[3] = {};
	const Kind kinds[3] = {Kind::NONE, Kind::SGS, Kind::IC0};
	for (int k = 0; k < 3; ++k) {
		SMM::Vector<double> x(900);
		SMM::SolverInfo info;
		REQUIRE_EQ(solve(Method::CG, kinds[k], a, b.data(), x.data(), -1, eps, &info), SMM::SolverStatus::SUCCESS);
		iterations[k] = info.iterations;
	}
	CHECK_LT(2 * iterations[1], iterations[0]);
	CHECK_LT(2 * iterations[2], iterations[0]);
}

RUN_ALL_TESTS()
