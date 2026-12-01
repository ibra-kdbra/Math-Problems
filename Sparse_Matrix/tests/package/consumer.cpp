// Uses the installed headers through the CMake package and checks that the package carried the
// multithreading setting it was installed with.
#include "sparse_matrix_math.h"

#include <cstdio>

#if defined(EXPECT_MULTITHREADING) != defined(SMM_MULTITHREADING)
#error "the package does not carry the SMM_MULTITHREADING setting it was installed with"
#endif

int main() {
	// tridiag(-1, 2, -1) with b = A * (1, 2, 3, 4, 5)
	const int n = 5;
	SMM::TripletMatrix<double> triplet(n, n);
	for (int i = 0; i < n; ++i) {
		triplet.addEntry(i, i, 2.0);
		if (i > 0) {
			triplet.addEntry(i, i - 1, -1.0);
		}
		if (i + 1 < n) {
			triplet.addEntry(i, i + 1, -1.0);
		}
	}
	const SMM::CSRMatrix<double> a(triplet);
	const SMM::Vector<double> expected{1, 2, 3, 4, 5};
	SMM::Vector<double> b(n);
	a.rMult(expected, b);
	SMM::Vector<double> x(n);
	const SMM::SolverStatus status = SMM::ConjugateGradient(a, b, x, x, -1, 1e-12);
	std::printf("%s: x = [%g %g %g %g %g]\n", SMM::toString(status), x[0], x[1], x[2], x[3], x[4]);
	return status == SMM::SolverStatus::SUCCESS ? 0 : 1;
}
