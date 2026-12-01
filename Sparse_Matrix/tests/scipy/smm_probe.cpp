// smm_probe: a small command line front end to the library for compare_with_scipy.py. Every command reads
// and writes Matrix Market files, so the Python side can compare the results with SciPy.
//
//   smm_probe convert IN OUT                    read IN (any supported variant), write it as coordinate general
//   smm_probe convert-triplet IN OUT            the same through TripletMatrix
//   smm_probe multiply A X OUT [--transpose]    OUT = A X (or A^T X)
//   smm_probe precondition A KIND X OUT [--transpose]   OUT = M^-1 X (or M^-T X), KIND jacobi|sgs|ic0|ilu0
//   smm_probe factor A KIND OUT                 the IC0 factor L or the packed ILU0 factors
//
// Exit status: 0 on success, 1 when loading or writing fails, 3 when the preconditioner cannot be set up.
#include "sparse_matrix_math.h"

#include <cstdio>
#include <string>

namespace {

bool load(const std::string& path, SMM::CSRMatrix<double>& m) {
	const SMM::MatrixLoadStatus status = SMM::loadMatrix(path, m);
	if (status != SMM::MatrixLoadStatus::SUCCESS) {
		std::printf("%s\n", SMM::toString(status));
		return false;
	}
	return true;
}

bool loadVector(const std::string& path, SMM::Vector<double>& v) {
	const SMM::MatrixLoadStatus status = SMM::loadVector(path, v);
	if (status != SMM::MatrixLoadStatus::SUCCESS) {
		std::printf("%s\n", SMM::toString(status));
		return false;
	}
	return true;
}

template<typename P>
int precondition(P preconditioner, const SMM::Vector<double>& x, const std::string& out, bool transpose) {
	const int setup = preconditioner.init();
	if (setup != 0) {
		std::printf("init failed with %d\n", setup);
		return 3;
	}
	SMM::Vector<double> y(x.size());
	const int status = transpose ? preconditioner.applyTranspose(x, y) : preconditioner.apply(x, y);
	return status == 0 && SMM::saveVector(out, y) ? 0 : 1;
}

int usage() {
	std::fputs("usage: smm_probe convert|convert-triplet|multiply|precondition|factor ... (see the source)\n", stderr);
	return 2;
}

} // namespace

int main(int argc, char** argv) {
	if (argc < 2) {
		return usage();
	}
	const std::string command = argv[1];
	const bool transpose = std::string(argv[argc - 1]) == "--transpose";
	const int arguments = argc - 2 - (transpose ? 1 : 0);
	SMM::CSRMatrix<double> a;
	if (command == "convert" && arguments == 2) {
		return load(argv[2], a) && SMM::saveMatrixMarket(argv[3], a) ? 0 : 1;
	}
	if (command == "convert-triplet" && arguments == 2) {
		SMM::TripletMatrix<double> triplet;
		const SMM::MatrixLoadStatus status = SMM::loadMatrix(argv[2], triplet);
		if (status != SMM::MatrixLoadStatus::SUCCESS) {
			std::printf("%s\n", SMM::toString(status));
			return 1;
		}
		return SMM::saveMatrixMarket(argv[3], triplet) ? 0 : 1;
	}
	if (command == "multiply" && arguments == 3) {
		SMM::Vector<double> x;
		if (!load(argv[2], a) || !loadVector(argv[3], x)) {
			return 1;
		}
		SMM::Vector<double> y(transpose ? a.getDenseColCount() : a.getDenseRowCount());
		if (x.size() != (transpose ? a.getDenseRowCount() : a.getDenseColCount())) {
			std::puts("length mismatch");
			return 1;
		}
		if (transpose) {
			a.rMultTranspose(x, y);
		} else {
			a.rMult(x, y);
		}
		return SMM::saveVector(argv[4], y) ? 0 : 1;
	}
	if (command == "precondition" && arguments == 4) {
		SMM::Vector<double> x;
		if (!load(argv[2], a) || !loadVector(argv[4], x)) {
			return 1;
		}
		const std::string kind = argv[3];
		if (kind == "jacobi") {
			return precondition(SMM::JacobiPreconditioner<double>(a), x, argv[5], transpose);
		}
		if (kind == "sgs") {
			return precondition(SMM::SymmetricGaussSeidelPreconditioner<double>(a), x, argv[5], transpose);
		}
		if (kind == "ic0") {
			return precondition(SMM::IC0Preconditioner<double>(a), x, argv[5], transpose);
		}
		if (kind == "ilu0") {
			return precondition(SMM::ILU0Preconditioner<double>(a), x, argv[5], transpose);
		}
		return usage();
	}
	if (command == "factor" && arguments == 3) {
		if (!load(argv[2], a)) {
			return 1;
		}
		const std::string kind = argv[3];
		if (kind == "ic0") {
			SMM::IC0Preconditioner<double> ic0(a);
			if (ic0.init() != 0) {
				return 3;
			}
			return SMM::saveMatrixMarket(argv[4], ic0.getFactor()) ? 0 : 1;
		}
		if (kind == "ilu0") {
			SMM::ILU0Preconditioner<double> ilu0(a);
			if (ilu0.init() != 0) {
				return 3;
			}
			return SMM::saveMatrixMarket(argv[4], ilu0.getFactors()) ? 0 : 1;
		}
		return usage();
	}
	return usage();
}
