// Built only with SMM_MULTITHREADING: products and reductions are split over threads, yet the
// results must not depend on how the work was scheduled.
#include "harness.h"
#include "problems.h"

#ifndef SMM_MULTITHREADING
#error "test_parallel is meant for the multithreaded build"
#endif

TEST_CASE(parallel_solves_are_reproducible) {
	// 120 x 120 grid: n = 14400 rows, well above the size where loops are split
	const SMM::CSRMatrix<double> a = problems::convectionDiffusion2D<double>(120, 50.0, 25.0);
	const int n = a.getDenseRowCount();
	const SMM::Vector<double> b = problems::randomVector<double>(n, 12);
	const double eps = 1e-10 * problems::norm(n, b.data());
	const auto ilu0 = a.getPreconditioner<SMM::SolverPreconditioner::ILU0>();
	SMM::Vector<double> first(n);
	SMM::SolverInfo firstInfo;
	REQUIRE_EQ(SMM::BiCGStab(a, b, first, -1, eps, ilu0, &firstInfo), SMM::SolverStatus::SUCCESS);
	CHECK_LE(problems::residualNorm(a, b.data(), first.data()), 1.5 * eps);
	for (int run = 0; run < 3; ++run) {
		SMM::Vector<double> again(n);
		SMM::SolverInfo info;
		REQUIRE_EQ(SMM::BiCGStab(a, b, again, -1, eps, ilu0, &info), SMM::SolverStatus::SUCCESS);
		CHECK_EQ(info.iterations, firstInfo.iterations);
		CHECK_EQ(info.residualNorm, firstInfo.residualNorm);
		bool identical = true;
		for (int i = 0; i < n; ++i) {
			identical = identical && again[i] == first[i];
		}
		CHECK(identical);
	}
}

TEST_CASE(parallel_products_match_the_dense_reference) {
	const SMM::CSRMatrix<double> a = problems::poisson2D<double>(90);
	const int n = a.getDenseRowCount();
	const SMM::Vector<double> x = problems::randomVector<double>(n, 13);
	SMM::Vector<double> y(n);
	a.rMult(x, y);
	const int k = 90;
	for (int i = 0; i < n; ++i) {
		double expected = 4 * x[i];
		if (i % k > 0) expected -= x[i - 1];
		if (i % k + 1 < k) expected -= x[i + 1];
		if (i >= k) expected -= x[i - k];
		if (i + k < n) expected -= x[i + k];
		CHECK_NEAR(y[i], expected, 1e-14);
	}
	// A is symmetric, so the parallel dot products must satisfy 1^T (A x) = (A 1)^T x
	const SMM::Vector<double> ones(n, 1.0);
	SMM::Vector<double> rowSums(n);
	a.rMult(ones, rowSums);
	CHECK_NEAR(SMM::detail::dot(n, ones.data(), y.data()), SMM::detail::dot(n, rowSums.data(), x.data()), 1e-9);
}

TEST_CASE(cg_with_ic0_on_a_large_grid) {
	const SMM::CSRMatrix<double> a = problems::poisson2D<double>(100);
	const int n = a.getDenseRowCount();
	const SMM::Vector<double> b = problems::rhsForOnes(a);
	SMM::Vector<double> x(n);
	const auto ic0 = a.getPreconditioner<SMM::SolverPreconditioner::IC0>();
	REQUIRE_EQ(SMM::ConjugateGradient(a, b, x, x, -1, 1e-10 * problems::norm(n, b.data()), ic0), SMM::SolverStatus::SUCCESS);
	for (const double xi : x) {
		CHECK_NEAR(xi, 1.0, 1e-6);
	}
}

RUN_ALL_TESTS()
