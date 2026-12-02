// Matrix Market and dense text input/output.
#include "harness.h"
#include "problems.h"

#include <cstdio>
#include <sstream>
#include <string>

#ifndef SMM_TEST_OUTPUT_DIR
#error "SMM_TEST_OUTPUT_DIR must name a writable directory"
#endif
#ifndef SMM_DATA_DIR
#error "SMM_DATA_DIR must name the data directory"
#endif

namespace {

template<typename T = double>
SMM::MatrixLoadStatus parse(const std::string& text, SMM::CSRMatrix<T>& m) {
	std::istringstream in(text);
	return SMM::readMatrixMarket(in, m);
}

SMM::MatrixLoadStatus parseStatus(const std::string& text) {
	SMM::CSRMatrix<double> m;
	return parse(text, m);
}

std::string outputPath(const std::string& name) {
	return std::string(SMM_TEST_OUTPUT_DIR) + "/" + name;
}

/// Removes the file when the test ends.
struct TemporaryFile {
	explicit TemporaryFile(const std::string& name) : path(outputPath(name)) {}
	~TemporaryFile() { std::remove(path.c_str()); }
	TemporaryFile(const TemporaryFile&) = delete;
	TemporaryFile& operator=(const TemporaryFile&) = delete;
	std::string path;
};

} // namespace

TEST_CASE(matrix_market_general_real) {
	SMM::CSRMatrix<double> m;
	REQUIRE_EQ(parse("%%MatrixMarket matrix coordinate real general\n"
					 "% a comment\n"
					 "\n"
					 "3 4 5\n"
					 "1 1 1.5\n"
					 "3 4 -2e-3\n"
					 "2 2 7\n"
					 "  1 4 0.25  \n"
					 "3 4 1.0\n", // repeated: summed
				 m),
		SMM::MatrixLoadStatus::SUCCESS);
	CHECK_EQ(m.getDenseRowCount(), 3);
	CHECK_EQ(m.getDenseColCount(), 4);
	CHECK_EQ(m.getNonZeroCount(), 4);
	CHECK_EQ(m.getValue(0, 0), 1.5);
	CHECK_EQ(m.getValue(0, 3), 0.25);
	CHECK_EQ(m.getValue(1, 1), 7.0);
	CHECK_EQ(m.getValue(2, 3), -2e-3 + 1.0);
}

TEST_CASE(matrix_market_symmetric_and_skew_symmetric) {
	SMM::CSRMatrix<double> m;
	// Upper or lower triangle: the mirror image is added, the diagonal is not doubled
	REQUIRE_EQ(parse("%%MatrixMarket matrix coordinate real symmetric\n5 5 6\n1 1 3\n2 2 12\n5 2 34\n3 3 -0.3\n"
					 "4 4 0\n5 5 -4\n",
				 m),
		SMM::MatrixLoadStatus::SUCCESS);
	CHECK_EQ(m.getNonZeroCount(), 7); // the explicit zero at (4, 4) is kept
	CHECK_EQ(m.getValue(1, 4), 34.0);
	CHECK_EQ(m.getValue(4, 1), 34.0);
	CHECK_EQ(m.getValue(2, 2), -0.3);
	CHECK_EQ(m.getValue(3, 3), 0.0);
	CHECK_EQ(m.getValue(4, 4), -4.0);

	REQUIRE_EQ(parse("%%MatrixMarket matrix coordinate real skew-symmetric\n3 3 2\n2 1 5\n3 2 -1.5\n", m),
		SMM::MatrixLoadStatus::SUCCESS);
	CHECK_EQ(m.getNonZeroCount(), 4);
	CHECK_EQ(m.getValue(1, 0), 5.0);
	CHECK_EQ(m.getValue(0, 1), -5.0);
	CHECK_EQ(m.getValue(2, 1), -1.5);
	CHECK_EQ(m.getValue(1, 2), 1.5);
	CHECK_EQ(parseStatus("%%MatrixMarket matrix coordinate real skew-symmetric\n2 2 1\n1 1 2\n"),
		SMM::MatrixLoadStatus::PARSE_ERROR_MTX_ENTRY);
}

TEST_CASE(matrix_market_pattern_integer_and_case) {
	SMM::CSRMatrix<float> m;
	REQUIRE_EQ(parse<float>("%%MatrixMarket matrix coordinate pattern general\n2 3 3\n1 1\n1 3\n2 2\n", m),
		SMM::MatrixLoadStatus::SUCCESS);
	CHECK_EQ(m.getNonZeroCount(), 3);
	CHECK_EQ(m.getValue(0, 2), 1.0f);
	REQUIRE_EQ(parse<float>("%%MATRIXMARKET Matrix Coordinate Integer Symmetric\r\n2 2 2\r\n1 1 -3\r\n2 1 4\r\n", m),
		SMM::MatrixLoadStatus::SUCCESS);
	CHECK_EQ(m.getValue(0, 0), -3.0f);
	CHECK_EQ(m.getValue(0, 1), 4.0f);
	CHECK_EQ(parseStatus("%%MatrixMarket matrix coordinate integer general\n1 1 1\n1 1 2.5\n"),
		SMM::MatrixLoadStatus::PARSE_ERROR_MTX_ENTRY);
}

TEST_CASE(matrix_market_array_format) {
	SMM::CSRMatrix<double> m;
	// Column-major; zeros are not stored
	REQUIRE_EQ(parse("%%MatrixMarket matrix array real general\n2 3\n1\n0\n2 3\n0\n-4\n", m),
		SMM::MatrixLoadStatus::SUCCESS);
	CHECK_EQ(m.getNonZeroCount(), 4);
	CHECK_EQ(m.getValue(0, 0), 1.0);
	CHECK_EQ(m.getValue(0, 1), 2.0);
	CHECK_EQ(m.getValue(1, 1), 3.0);
	CHECK_EQ(m.getValue(1, 2), -4.0);
	// Symmetric: lower triangle column by column
	REQUIRE_EQ(parse("%%MatrixMarket matrix array real symmetric\n3 3\n1\n2\n3\n4\n5\n6\n", m),
		SMM::MatrixLoadStatus::SUCCESS);
	const double expected[3][3] = {{1, 2, 3}, {2, 4, 5}, {3, 5, 6}};
	for (int i = 0; i < 3; ++i) {
		for (int j = 0; j < 3; ++j) {
			CHECK_EQ(m.getValue(i, j), expected[i][j]);
		}
	}
	// Skew-symmetric: strictly lower triangle
	REQUIRE_EQ(parse("%%MatrixMarket matrix array real skew-symmetric\n3 3\n1\n2\n3\n", m),
		SMM::MatrixLoadStatus::SUCCESS);
	CHECK_EQ(m.getValue(1, 0), 1.0);
	CHECK_EQ(m.getValue(0, 1), -1.0);
	CHECK_EQ(m.getValue(2, 1), 3.0);
	CHECK_EQ(m.getValue(1, 2), -3.0);
	CHECK_EQ(parseStatus("%%MatrixMarket matrix array real general\n2 2\n1\n2\n3\n"),
		SMM::MatrixLoadStatus::PARSE_ERROR_MTX_ENTRY);
	CHECK_EQ(parseStatus("%%MatrixMarket matrix array real general\n1 1\n1\n2\n"),
		SMM::MatrixLoadStatus::PARSE_ERROR_MTX_ENTRY);
}

TEST_CASE(matrix_market_errors) {
	using Status = SMM::MatrixLoadStatus;
	CHECK_EQ(parseStatus(""), Status::PARSE_ERROR_MTX_HEADER);
	CHECK_EQ(parseStatus("1 1 1\n1 1 1\n"), Status::PARSE_ERROR_MTX_HEADER);
	CHECK_EQ(parseStatus("%%MatrixMarket vector coordinate real general\n"), Status::PARSE_ERROR_MTX_HEADER);
	CHECK_EQ(parseStatus("%%MatrixMarket matrix coordinate real\n"), Status::PARSE_ERROR_MTX_HEADER);
	CHECK_EQ(parseStatus("%%MatrixMarket matrix coordinate quaternion general\n"), Status::PARSE_ERROR_MTX_HEADER);
	CHECK_EQ(parseStatus("%%MatrixMarket matrix array pattern general\n1 1\n"), Status::PARSE_ERROR_MTX_HEADER);
	CHECK_EQ(parseStatus("%%MatrixMarket matrix coordinate complex general\n1 1 1\n1 1 1 0\n"),
		Status::PARSE_ERROR_MTX_UNSUPPORTED);
	CHECK_EQ(parseStatus("%%MatrixMarket matrix coordinate real hermitian\n1 1 1\n1 1 1\n"),
		Status::PARSE_ERROR_MTX_UNSUPPORTED);
	CHECK_EQ(parseStatus("%%MatrixMarket matrix coordinate real general\n"), Status::PARSE_ERROR_MTX_SIZE);
	CHECK_EQ(parseStatus("%%MatrixMarket matrix coordinate real general\n2 2\n"), Status::PARSE_ERROR_MTX_SIZE);
	CHECK_EQ(parseStatus("%%MatrixMarket matrix coordinate real general\n2 -2 0\n"), Status::PARSE_ERROR_MTX_SIZE);
	CHECK_EQ(parseStatus("%%MatrixMarket matrix coordinate real symmetric\n2 3 0\n"), Status::PARSE_ERROR_MTX_SIZE);
	CHECK_EQ(parseStatus("%%MatrixMarket matrix coordinate real general\n2 2 2\n1 1 1\n"), Status::PARSE_ERROR_MTX_ENTRY);
	CHECK_EQ(parseStatus("%%MatrixMarket matrix coordinate real general\n2 2 1\n1 1 1\n2 2 2\n"),
		Status::PARSE_ERROR_MTX_ENTRY);
	CHECK_EQ(parseStatus("%%MatrixMarket matrix coordinate real general\n2 2 1\n3 1 1\n"), Status::PARSE_ERROR_MTX_ENTRY);
	CHECK_EQ(parseStatus("%%MatrixMarket matrix coordinate real general\n2 2 1\n0 1 1\n"), Status::PARSE_ERROR_MTX_ENTRY);
	CHECK_EQ(parseStatus("%%MatrixMarket matrix coordinate real general\n2 2 1\n1 1 abc\n"), Status::PARSE_ERROR_MTX_ENTRY);
	CHECK_EQ(parseStatus("%%MatrixMarket matrix coordinate real general\n2 2 1\n1 1 1 1\n"), Status::PARSE_ERROR_MTX_ENTRY);
	CHECK_EQ(parseStatus("%%MatrixMarket matrix coordinate pattern general\n2 2 1\n1 1 1\n"), Status::PARSE_ERROR_MTX_ENTRY);

	// A failed read leaves the matrix as it was
	SMM::CSRMatrix<double> m = problems::laplacian1D<double>(3);
	std::istringstream broken("%%MatrixMarket matrix coordinate real general\n2 2 2\n1 1 1\n");
	CHECK_EQ(SMM::readMatrixMarket(broken, m), Status::PARSE_ERROR_MTX_ENTRY);
	CHECK_EQ(m.getDenseRowCount(), 3);
	CHECK_EQ(m.getNonZeroCount(), 7);
}

TEST_CASE_FLOATS(matrix_market_files_round_trip_exactly) {
	const SMM::CSRMatrix<T> a = problems::randomRectangular<T>(31, 17, 0.2, 7);
	const TemporaryFile file(sizeof(T) == sizeof(float) ? "round_trip_float.mtx" : "round_trip_double.mtx");
	REQUIRE(SMM::saveMatrixMarket(file.path, a));
	SMM::CSRMatrix<T> csr;
	REQUIRE_EQ(SMM::loadMatrix(file.path, csr), SMM::MatrixLoadStatus::SUCCESS);
	CHECK(csr.getRowOffsets() == a.getRowOffsets());
	CHECK(csr.getColumnIndices() == a.getColumnIndices());
	CHECK(csr.getValues() == a.getValues()); // max_digits10 digits: bit for bit
	SMM::TripletMatrix<T> triplet;
	REQUIRE_EQ(SMM::loadMatrix(file.path, triplet), SMM::MatrixLoadStatus::SUCCESS);
	CHECK_EQ(triplet.getNonZeroCount(), a.getNonZeroCount());
	for (const auto& entry : a) {
		CHECK_EQ(triplet.getValue(entry.getRow(), entry.getCol()), entry.getValue());
	}
}

TEST_CASE_FLOATS(dense_text_round_trip) {
	SMM::TripletMatrix<T> triplet(6, 5);
	triplet.addEntry(0, 0, T(234.5324));
	triplet.addEntry(3, 2, T(2.4));
	triplet.addEntry(5, 4, T(-1e-7));
	for (int j = 0; j < 5; ++j) {
		triplet.addEntry(4, j, T(j + 1));
	}
	const TemporaryFile file(sizeof(T) == sizeof(float) ? "dense_float.smmdt" : "dense_double.smmdt");
	REQUIRE(SMM::saveDenseText(file.path, triplet));
	SMM::TripletMatrix<T> read;
	REQUIRE_EQ(SMM::loadMatrix(file.path, read), SMM::MatrixLoadStatus::SUCCESS);
	CHECK_EQ(read.getDenseRowCount(), 6);
	CHECK_EQ(read.getDenseColCount(), 5);
	CHECK_EQ(read.getNonZeroCount(), triplet.getNonZeroCount());
	for (int i = 0; i < 6; ++i) {
		for (int j = 0; j < 5; ++j) {
			CHECK_EQ(read.getValue(i, j), triplet.getValue(i, j));
		}
	}
	std::ostringstream text;
	SMM::writeDenseText(text, SMM::CSRMatrix<T>(SMM::TripletMatrix<T>(2, 2)));
	CHECK_EQ(text.str(), std::string("2 2\n{{0, 0},\n {0, 0}}\n"));
}

TEST_CASE(dense_text_errors) {
	const TemporaryFile file("broken.smmdt");
	const char* broken[] = {"2 2\n{{1, 2}, {3, 4}\n", "2 2\n{{1, 2, 3}, {3, 4}}\n", "2 2\n{{1, 2}, {3}}\n", "2\n{{1}}\n",
		"1 1\n{{x}}\n", "1 1\n{{1}} trailing\n"};
	for (const char* text : broken) {
		CONTEXT(text);
		{
			std::FILE* out = std::fopen(file.path.c_str(), "w");
			REQUIRE(out != nullptr);
			std::fputs(text, out);
			std::fclose(out);
		}
		SMM::CSRMatrix<double> m;
		CHECK_EQ(SMM::loadMatrix(file.path, m), SMM::MatrixLoadStatus::PARSE_ERROR_DENSE_TEXT);
	}
}

TEST_CASE(load_dispatch_and_vectors) {
	SMM::CSRMatrix<double> m;
	CHECK_EQ(SMM::loadMatrix(outputPath("missing.mtx"), m), SMM::MatrixLoadStatus::FAILED_TO_OPEN_FILE);
	CHECK_EQ(SMM::loadMatrix(outputPath("matrix.txt"), m), SMM::MatrixLoadStatus::UNKNOWN_FILE_EXTENSION);
	CHECK_EQ(SMM::loadMatrix(outputPath("dir.mtx/matrix"), m), SMM::MatrixLoadStatus::UNKNOWN_FILE_EXTENSION);

	const TemporaryFile file("vector.mtx");
	const SMM::Vector<double> v{1.0, -2.5, 1.0 / 3.0, 0.0, 1e300};
	REQUIRE(SMM::saveVector(file.path, v));
	SMM::Vector<double> read;
	REQUIRE_EQ(SMM::loadVector(file.path, read), SMM::MatrixLoadStatus::SUCCESS);
	REQUIRE_EQ(read.size(), v.size());
	for (int i = 0; i < v.size(); ++i) {
		CHECK_EQ(read[i], v[i]);
	}
	const TemporaryFile square("square.mtx");
	REQUIRE(SMM::saveMatrixMarket(square.path, problems::laplacian1D<double>(3)));
	CHECK_EQ(SMM::loadVector(square.path, read), SMM::MatrixLoadStatus::NOT_A_VECTOR);
	CHECK_EQ(read.size(), v.size());
}

TEST_CASE(example_data_files_load) {
	SMM::CSRMatrix<double> poisson;
	REQUIRE_EQ(SMM::loadMatrix(std::string(SMM_DATA_DIR) + "/poisson2d_20.mtx", poisson), SMM::MatrixLoadStatus::SUCCESS);
	CHECK_EQ(poisson.getDenseRowCount(), 400);
	CHECK_EQ(poisson.getNonZeroCount(), 400 * 5 - 4 * 20);
	// The file stores one triangle; the loaded matrix equals the generated 5-point Laplacian
	const SMM::CSRMatrix<double> reference = problems::poisson2D<double>(20);
	CHECK(poisson.getRowOffsets() == reference.getRowOffsets());
	CHECK(poisson.getColumnIndices() == reference.getColumnIndices());
	CHECK(poisson.getValues() == reference.getValues());

	SMM::CSRMatrix<double> convection;
	REQUIRE_EQ(SMM::loadMatrix(std::string(SMM_DATA_DIR) + "/convdiff2d_20.mtx", convection),
		SMM::MatrixLoadStatus::SUCCESS);
	CHECK_EQ(convection.getNonZeroCount(), 400 * 5 - 4 * 20);
	const SMM::CSRMatrix<double> generated = problems::convectionDiffusion2D<double>(20, 20.0, 10.0);
	for (const auto& entry : generated) {
		CHECK_NEAR(convection.getValue(entry.getRow(), entry.getCol()), entry.getValue(), 1e-15);
	}
	CHECK_NE(convection.getValue(1, 0), convection.getValue(0, 1)); // not symmetric
}

RUN_ALL_TESTS()
