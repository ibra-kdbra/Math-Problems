// Solves a small system with the installed header to check that the package is usable
#include "sparse_matrix_math.h"
#include <cstdio>

int main() {
	SMM::TripletMatrix<double> triplet(3, 3);
	triplet.addEntry(0, 0, 4); triplet.addEntry(0, 1, 1);
	triplet.addEntry(1, 0, 1); triplet.addEntry(1, 1, 4); triplet.addEntry(1, 2, 1);
	triplet.addEntry(2, 1, 1); triplet.addEntry(2, 2, 4);
	const SMM::CSRMatrix<double> m(triplet);
	SMM::Vector<double> b({5.0, 6.0, 5.0});
	SMM::Vector<double> x(3, 0.0);
	const SMM::SolverStatus status = SMM::ConjugateGradient<double>(m, b, x, x, -1, 1e-12);
	std::printf("status=%d x=[%g %g %g]\n", static_cast<int>(status), x[0], x[1], x[2]);
	return status == SMM::SolverStatus::SUCCESS ? 0 : 1;
}
