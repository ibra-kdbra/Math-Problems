// solve_mtx: loads a matrix from a Matrix Market (.mtx) or dense text (.smmdt) file, solves A x = b with a
// chosen Krylov method and preconditioner, and reports the status, iterations, residual and timing.
//
//   solve_mtx data/poisson2d_20.mtx --solver cg --precond ic0
//   solve_mtx A.mtx --rhs b.mtx --solver bicgstab --precond ilu0 --rtol 1e-12 --out x.mtx
//
// Without --rhs the right-hand side is b = A * (1, ..., 1), so the exact solution is known and the
// error is printed too. Exit status: 0 on SUCCESS, 1 for any other solver status, 2 for usage or file errors.
#include "sparse_matrix_math.h"

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <iterator>
#include <string>

namespace {

struct Options {
	std::string matrixPath;
	std::string rhsPath;
	std::string guessPath;
	std::string outPath;
	std::string solver = "cg";
	std::string preconditioner = "none";
	double rtol = -1.0; // default depends on the precision
	double atol = -1.0;
	int maxIterations = -1;
	bool singlePrecision = false;
};

void printUsage() {
	std::puts(
		"usage: solve_mtx MATRIX [options]\n"
		"Solves A x = b for a matrix in Matrix Market (.mtx) or dense text (.smmdt) format.\n"
		"  --solver NAME    cg, bicgsym, bicg, cgs or bicgstab (default cg)\n"
		"  --precond NAME   none, jacobi, sgs, ic0 or ilu0 (default none)\n"
		"  --rhs FILE       right-hand side, a one-column .mtx file (default b = A*1, so x = 1)\n"
		"  --x0 FILE        initial guess (default 0)\n"
		"  --rtol R         stop when ||b - Ax|| <= R ||b|| (default 1e-10, or 1e-5 with --float)\n"
		"  --atol EPS       stop when ||b - Ax|| <= EPS (replaces --rtol)\n"
		"  --max-iter N     iteration limit; -1 means the number of rows (default -1)\n"
		"  --out FILE       write x as a Matrix Market array file\n"
		"  --float          solve in single precision");
}

bool parseArguments(int argc, char** argv, Options& options) {
	for (int i = 1; i < argc; ++i) {
		const std::string argument = argv[i];
		const auto value = [&](std::string& target) {
			if (i + 1 >= argc) {
				std::fprintf(stderr, "solve_mtx: %s needs a value\n", argument.c_str());
				return false;
			}
			target = argv[++i];
			return true;
		};
		const auto number = [&](double& target) {
			std::string text;
			if (!value(text)) {
				return false;
			}
			char* end = nullptr;
			target = std::strtod(text.c_str(), &end);
			if (end == text.c_str() || *end != '\0') {
				std::fprintf(stderr, "solve_mtx: %s expects a number, got '%s'\n", argument.c_str(), text.c_str());
				return false;
			}
			return true;
		};
		bool ok = true;
		if (argument == "-h" || argument == "--help") {
			printUsage();
			std::exit(0);
		} else if (argument == "--solver") {
			ok = value(options.solver);
		} else if (argument == "--precond") {
			ok = value(options.preconditioner);
		} else if (argument == "--rhs") {
			ok = value(options.rhsPath);
		} else if (argument == "--x0") {
			ok = value(options.guessPath);
		} else if (argument == "--out") {
			ok = value(options.outPath);
		} else if (argument == "--rtol") {
			ok = number(options.rtol);
		} else if (argument == "--atol") {
			ok = number(options.atol);
		} else if (argument == "--max-iter") {
			double limit = 0;
			ok = number(limit);
			options.maxIterations = static_cast<int>(limit);
		} else if (argument == "--float") {
			options.singlePrecision = true;
		} else if (!argument.empty() && argument[0] == '-') {
			std::fprintf(stderr, "solve_mtx: unknown option %s\n", argument.c_str());
			ok = false;
		} else if (options.matrixPath.empty()) {
			options.matrixPath = argument;
		} else {
			std::fprintf(stderr, "solve_mtx: unexpected argument %s\n", argument.c_str());
			ok = false;
		}
		if (!ok) {
			return false;
		}
	}
	if (options.matrixPath.empty()) {
		printUsage();
		return false;
	}
	return true;
}

double millisecondsSince(std::chrono::steady_clock::time_point start) {
	return std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - start).count();
}

template<typename T, typename Preconditioner>
SMM::SolverStatus runSolver(const std::string& name, const SMM::CSRMatrix<T>& a, const SMM::Vector<T>& b,
	SMM::Vector<T>& x, int maxIterations, T eps, const Preconditioner& preconditioner, SMM::SolverInfo& info) {
	if (name == "cg") {
		return SMM::ConjugateGradient(a, b, x, x, maxIterations, eps, preconditioner, &info);
	}
	if (name == "bicgsym") {
		return SMM::BiCGSymmetric(a, b, x, maxIterations, eps, preconditioner, &info);
	}
	if (name == "bicg") {
		return SMM::BiCG(a, b, x, maxIterations, eps, preconditioner, &info);
	}
	if (name == "cgs") {
		return SMM::ConjugateGradientSquared(a, b, x, maxIterations, eps, preconditioner, &info);
	}
	return SMM::BiCGStab(a, b, x, maxIterations, eps, preconditioner, &info);
}

/// Sets up the preconditioner, runs the solver and prints the report. Returns the exit status.
template<typename T, typename Preconditioner>
int solveWith(const Options& options, const SMM::CSRMatrix<T>& a, const SMM::Vector<T>& b, SMM::Vector<T>& x,
	Preconditioner preconditioner, bool knownSolution) {
	const auto setupStart = std::chrono::steady_clock::now();
	const int setup = preconditioner.init();
	const double setupTime = millisecondsSince(setupStart);
	std::printf("solver      %s, preconditioner %s (setup %.3g ms)\n", options.solver.c_str(),
		options.preconditioner.c_str(), setupTime);
	if (setup != 0) {
		std::printf("preconditioner setup failed (code %d): a diagonal entry is missing or zero, or a pivot "
					"is not usable for this matrix\n",
			setup);
		return 1;
	}

	const double bNorm = SMM::detail::norm2(b.size(), b.data());
	const double rtol = options.rtol >= 0 ? options.rtol : (options.singlePrecision ? 1e-5 : 1e-10);
	const double eps = options.atol >= 0 ? options.atol : rtol * bNorm;
	if (options.atol >= 0) {
		std::printf("tolerance   ||b - A x|| <= %.3g\n", eps);
	} else {
		std::printf("tolerance   ||b - A x|| <= %.3g (rtol %.3g)\n", eps, rtol);
	}

	SMM::SolverInfo info;
	const auto solveStart = std::chrono::steady_clock::now();
	const SMM::SolverStatus status =
		runSolver(options.solver, a, b, x, options.maxIterations, static_cast<T>(eps), preconditioner, info);
	const double solveTime = millisecondsSince(solveStart);
	std::printf("status      %s after %d iterations in %.3g ms\n", SMM::toString(status), info.iterations, solveTime);

	SMM::Vector<T> residual(a.getDenseRowCount());
	a.rMultSub(b, x, residual);
	const double rNorm = SMM::detail::norm2(residual.size(), residual.data());
	std::printf("residual    ||b - A x|| = %.3g, relative %.3g\n", rNorm, bNorm > 0 ? rNorm / bNorm : rNorm);
	if (knownSolution) {
		double error = 0;
		for (const T xi : x) {
			error = std::max(error, std::abs(static_cast<double>(xi) - 1.0));
		}
		std::printf("error       max |x_i - 1| = %.3g\n", error);
	}
	if (!options.outPath.empty() && !SMM::saveVector(options.outPath, x)) {
		std::fprintf(stderr, "solve_mtx: cannot write %s\n", options.outPath.c_str());
		return 2;
	}
	return status == SMM::SolverStatus::SUCCESS ? 0 : 1;
}

template<typename T>
int run(const Options& options) {
	SMM::CSRMatrix<T> a;
	const SMM::MatrixLoadStatus loaded = SMM::loadMatrix(options.matrixPath, a);
	if (loaded != SMM::MatrixLoadStatus::SUCCESS) {
		std::fprintf(stderr, "solve_mtx: cannot load %s: %s\n", options.matrixPath.c_str(), SMM::toString(loaded));
		return 2;
	}
	const int n = a.getDenseRowCount();
	std::printf("matrix      %s: %d x %d, %d stored entries\n", options.matrixPath.c_str(), n, a.getDenseColCount(),
		a.getNonZeroCount());
	if (n != a.getDenseColCount()) {
		std::fprintf(stderr, "solve_mtx: the matrix is not square\n");
		return 2;
	}

	SMM::Vector<T> b(n);
	const bool knownSolution = options.rhsPath.empty();
	if (knownSolution) {
		const SMM::Vector<T> ones(n, T(1));
		a.rMult(ones, b);
	} else {
		const SMM::MatrixLoadStatus status = SMM::loadVector(options.rhsPath, b);
		if (status != SMM::MatrixLoadStatus::SUCCESS || b.size() != n) {
			std::fprintf(stderr, "solve_mtx: cannot use %s as the right-hand side (%s)\n", options.rhsPath.c_str(),
				status == SMM::MatrixLoadStatus::SUCCESS ? "wrong length" : SMM::toString(status));
			return 2;
		}
	}
	SMM::Vector<T> x(n);
	if (!options.guessPath.empty()) {
		const SMM::MatrixLoadStatus status = SMM::loadVector(options.guessPath, x);
		if (status != SMM::MatrixLoadStatus::SUCCESS || x.size() != n) {
			std::fprintf(stderr, "solve_mtx: cannot use %s as the initial guess\n", options.guessPath.c_str());
			return 2;
		}
	}

	const std::string& kind = options.preconditioner;
	if (kind == "none") {
		return solveWith(options, a, b, x, SMM::NoPreconditioner{}, knownSolution);
	}
	if (kind == "jacobi") {
		return solveWith(options, a, b, x, SMM::JacobiPreconditioner<T>(a), knownSolution);
	}
	if (kind == "sgs") {
		return solveWith(options, a, b, x, SMM::SymmetricGaussSeidelPreconditioner<T>(a), knownSolution);
	}
	if (kind == "ic0") {
		return solveWith(options, a, b, x, SMM::IC0Preconditioner<T>(a), knownSolution);
	}
	return solveWith(options, a, b, x, SMM::ILU0Preconditioner<T>(a), knownSolution);
}

} // namespace

int main(int argc, char** argv) {
	Options options;
	if (!parseArguments(argc, argv, options)) {
		return 2;
	}
	const std::string solvers[] = {"cg", "bicgsym", "bicg", "cgs", "bicgstab"};
	const std::string preconditioners[] = {"none", "jacobi", "sgs", "ic0", "ilu0"};
	if (std::find(std::begin(solvers), std::end(solvers), options.solver) == std::end(solvers)) {
		std::fprintf(stderr, "solve_mtx: unknown solver '%s'\n", options.solver.c_str());
		return 2;
	}
	if (std::find(std::begin(preconditioners), std::end(preconditioners), options.preconditioner) ==
		std::end(preconditioners)) {
		std::fprintf(stderr, "solve_mtx: unknown preconditioner '%s'\n", options.preconditioner.c_str());
		return 2;
	}
	return options.singlePrecision ? run<float>(options) : run<double>(options);
}
