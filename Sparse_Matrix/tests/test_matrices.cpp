// TripletMatrix and CSRMatrix: construction, element access, iteration and the products, checked
// against dense reference computations.
#include "harness.h"
#include "problems.h"

#include <vector>

namespace {

// The 4 x 4 matrix used by several cases, as a dense array and as triplets with repeated positions
// (which must be summed).
const std::vector<double> denseReference = {
	4.5, 0.0, 3.2, 0.0,
	3.1, 2.9, 0.0, 0.9,
	0.0, 1.7, 3.0, 0.0,
	3.5, 0.4, 0.0, 1.0,
};

template<typename T>
SMM::TripletMatrix<T> assembled() {
	SMM::TripletMatrix<T> m(4, 4);
	m.addEntry(3, 3, T(1.0));
	m.addEntry(0, 2, T(3.2));
	m.addEntry(0, 0, T(4.0));
	m.addEntry(2, 1, T(1.0));
	m.addEntry(1, 0, T(3.1));
	m.addEntry(0, 0, T(0.5)); // summed with the first (0, 0)
	m.addEntry(1, 3, T(0.9));
	m.addEntry(2, 2, T(3.0));
	m.addEntry(1, 1, T(2.9));
	m.addEntry(2, 1, T(0.7)); // summed with the first (2, 1)
	m.addEntry(3, 0, T(3.5));
	m.addEntry(3, 1, T(0.4));
	return m;
}

template<typename T>
std::vector<long double> denseProduct(const SMM::CSRMatrix<T>& a, const std::vector<T>& x) {
	const std::vector<long double> dense = problems::toDense(a);
	const auto cols = static_cast<std::size_t>(a.getDenseColCount());
	std::vector<long double> y(static_cast<std::size_t>(a.getDenseRowCount()), 0.0L);
	for (std::size_t i = 0; i < y.size(); ++i) {
		for (std::size_t j = 0; j < cols; ++j) {
			y[i] += dense[i * cols + j] * x[j];
		}
	}
	return y;
}

template<typename T>
constexpr double tolerance() {
	return sizeof(T) == sizeof(float) ? 1e-5 : 1e-13;
}

} // namespace

TEST_CASE_FLOATS(triplet_matrix_sums_repeated_entries) {
	SMM::TripletMatrix<T> m = assembled<T>();
	CHECK_EQ(m.getDenseRowCount(), 4);
	CHECK_EQ(m.getDenseColCount(), 4);
	CHECK_EQ(m.getNonZeroCount(), 10); // 12 additions, 2 of them to existing positions
	for (int i = 0; i < 4; ++i) {
		for (int j = 0; j < 4; ++j) {
			CHECK_NEAR(m.getValue(i, j), denseReference[static_cast<std::size_t>(i * 4 + j)], tolerance<T>());
		}
	}
	T dense[16];
	SMM::toLinearDenseRowMajor(m, dense);
	for (int k = 0; k < 16; ++k) {
		CHECK_NEAR(dense[k], denseReference[static_cast<std::size_t>(k)], tolerance<T>());
	}
}

TEST_CASE(triplet_matrix_update_and_bounds) {
	SMM::TripletMatrix<double> m(3, 5, 4);
	CHECK_EQ(m.getNonZeroCount(), 0);
	m.addEntry(1, 4, 2.0);
	CHECK(m.updateEntry(1, 4, -7.0));
	CHECK_EQ(m.getValue(1, 4), -7.0);
	CHECK(!m.updateEntry(0, 0, 1.0)); // not stored: nothing changes
	CHECK_EQ(m.getValue(0, 0), 0.0);
	CHECK_EQ(m.getNonZeroCount(), 1);
	m.addEntry(2, 2, 0.0); // an explicit zero is still a stored entry
	CHECK_EQ(m.getNonZeroCount(), 2);
	CHECK_THROWS(m.addEntry(3, 0, 1.0));
	CHECK_THROWS(m.addEntry(0, 5, 1.0));
	CHECK_THROWS(m.addEntry(-1, 0, 1.0));
	CHECK_THROWS(SMM::TripletMatrix<double>(-1, 2));
	m.init(2, 2);
	CHECK_EQ(m.getNonZeroCount(), 0);
	CHECK_EQ(m.getDenseRowCount(), 2);
}

TEST_CASE_FLOATS(csr_layout_is_sorted_and_compressed) {
	const SMM::CSRMatrix<T> m(assembled<T>());
	CHECK_EQ(m.getNonZeroCount(), 10);
	CHECK(m.getRowOffsets() == std::vector<int>({0, 2, 5, 7, 10}));
	CHECK(m.getColumnIndices() == std::vector<int>({0, 2, 0, 1, 3, 1, 2, 0, 1, 3}));
	for (int i = 0; i < 4; ++i) {
		for (int j = 0; j < 4; ++j) {
			CHECK_NEAR(m.getValue(i, j), denseReference[static_cast<std::size_t>(i * 4 + j)], tolerance<T>());
		}
	}
	T dense[16];
	SMM::toLinearDenseRowMajor(m, dense);
	for (int k = 0; k < 16; ++k) {
		CHECK_NEAR(dense[k], denseReference[static_cast<std::size_t>(k)], tolerance<T>());
	}
	CHECK_THROWS(m.getValue(4, 0));
	CHECK_THROWS(m.getValue(0, -1));
}

TEST_CASE(csr_empty_matrices) {
	SMM::CSRMatrix<double> empty;
	CHECK_EQ(empty.getDenseRowCount(), 0);
	CHECK_EQ(empty.getDenseColCount(), 0);
	CHECK_EQ(empty.getNonZeroCount(), 0);
	CHECK(empty.begin() == empty.end());
	CHECK(empty.cbegin() == empty.cend());

	const SMM::CSRMatrix<double> noEntries(SMM::TripletMatrix<double>(6, 3));
	CHECK_EQ(noEntries.getDenseRowCount(), 6);
	CHECK_EQ(noEntries.getDenseColCount(), 3);
	CHECK(noEntries.begin() == noEntries.end());
	CHECK(noEntries.rowBegin(5) == noEntries.rowEnd(5));
	const double x[3] = {1, 2, 3};
	double y[6] = {9, 9, 9, 9, 9, 9};
	noEntries.rMult(x, y);
	for (const double yi : y) {
		CHECK_EQ(yi, 0.0);
	}
}

TEST_CASE(csr_update_entry_keeps_the_pattern) {
	SMM::CSRMatrix<double> m(assembled<double>());
	CHECK(m.updateEntry(1, 3, 200.0));
	CHECK_EQ(m.getValue(1, 3), 200.0);
	CHECK(!m.updateEntry(0, 1, 5.0));
	CHECK_EQ(m.getValue(0, 1), 0.0);
	CHECK_EQ(m.getNonZeroCount(), 10);
}

TEST_CASE(csr_iterators_visit_entries_in_row_major_order) {
	SMM::TripletMatrix<double> triplet(7, 5);
	triplet.addEntry(4, 4, 4.4);
	triplet.addEntry(1, 2, 2.2);
	triplet.addEntry(1, 0, 1.1);
	triplet.addEntry(6, 1, 6.1);
	SMM::CSRMatrix<double> m(triplet);

	const std::vector<std::vector<double>> expected = {{1, 0, 1.1}, {1, 2, 2.2}, {4, 4, 4.4}, {6, 1, 6.1}};
	std::size_t k = 0;
	for (const auto& entry : static_cast<const SMM::CSRMatrix<double>&>(m)) {
		REQUIRE(k < expected.size());
		CHECK_EQ(entry.getRow(), static_cast<int>(expected[k][0]));
		CHECK_EQ(entry.getCol(), static_cast<int>(expected[k][1]));
		CHECK_EQ(entry.getValue(), expected[k][2]);
		++k;
	}
	CHECK_EQ(k, expected.size());

	// A mutable iterator converts to a const one and compares equal to it
	SMM::CSRMatrix<double>::ConstIterator constBegin = m.begin();
	CHECK(constBegin == m.cbegin());
	auto it = m.begin();
	it++;
	CHECK_EQ(it->getCol(), 2);

	// Row iterators, including empty rows, and writing through a mutable one
	int rowEntries = 0;
	for (auto row = m.rowBegin(1); row != m.rowEnd(1); ++row) {
		CHECK_EQ(row->getRow(), 1);
		++rowEntries;
	}
	CHECK_EQ(rowEntries, 2);
	CHECK(m.rowBegin(0) == m.rowEnd(0));
	SMM::CSRMatrix<double>::RowIterator row = m.rowBegin(6);
	row->setValue(-3.0);
	CHECK_EQ(m.getValue(6, 1), -3.0);
	for (auto& entry : m) {
		entry.setValue(entry.getValue() * 2);
	}
	CHECK_EQ(m.getValue(4, 4), 8.8);
	CHECK_THROWS(m.rowBegin(7));
}

TEST_CASE(csr_from_coordinate_and_compressed_arrays) {
	SMM::CSRMatrix<double> m;
	// Coordinates in any order; repeated positions are summed
	CHECK_EQ(m.initFromCoordinates(3, 3, {2, 0, 2, 1, 0}, {1, 2, 1, 1, 0}, {1.0, 2.0, 3.0, 4.0, 5.0}), 0);
	CHECK_EQ(m.getNonZeroCount(), 4);
	CHECK_EQ(m.getValue(2, 1), 4.0);
	CHECK_EQ(m.getValue(0, 0), 5.0);
	CHECK(m.getColumnIndices() == std::vector<int>({0, 2, 1, 1}));

	// Invalid input is rejected and leaves the matrix unchanged
	CHECK_EQ(m.initFromCoordinates(3, 3, {3}, {0}, {1.0}), 1);
	CHECK_EQ(m.initFromCoordinates(3, 3, {0, 1}, {0}, {1.0, 2.0}), 1);
	CHECK_EQ(m.getNonZeroCount(), 4);

	// CSR arrays with an unsorted row and a repeated column
	CHECK_EQ(m.initFromCompressedRows(2, 4, {0, 3, 4}, {3, 0, 3, 2}, {1.0, 2.0, 3.0, 4.0}), 0);
	CHECK_EQ(m.getNonZeroCount(), 3);
	CHECK_EQ(m.getValue(0, 3), 4.0);
	CHECK_EQ(m.getValue(0, 0), 2.0);
	CHECK_EQ(m.getValue(1, 2), 4.0);
	CHECK(m.getRowOffsets() == std::vector<int>({0, 2, 3}));

	CHECK_EQ(m.initFromCompressedRows(2, 2, {0, 10, 2}, {0, 1}, {1.0, 1.0}), 1); // offsets not monotone
	CHECK_EQ(m.initFromCompressedRows(2, 2, {0, 1, 2}, {0, 2}, {1.0, 1.0}), 1);  // column out of range
	CHECK_EQ(m.initFromCompressedRows(2, 2, {1, 1, 2}, {0, 1}, {1.0, 1.0}), 1);  // does not start at 0
	CHECK_EQ(m.initFromCompressedRows(2, 2, {0, 1}, {0}, {1.0}), 1);             // too few offsets
	CHECK_EQ(m.getNonZeroCount(), 3);
}

TEST_CASE_FLOATS(products_match_dense_arithmetic) {
	const int rows = 37;
	const int cols = 23;
	const SMM::CSRMatrix<T> a = problems::randomRectangular<T>(rows, cols, 0.15, 11);
	problems::Random random(5);
	std::vector<T> x(static_cast<std::size_t>(cols));
	std::vector<T> add(static_cast<std::size_t>(rows));
	for (T& v : x) v = static_cast<T>(random.uniform(-1, 1));
	for (T& v : add) v = static_cast<T>(random.uniform(-1, 1));
	const std::vector<long double> ax = denseProduct(a, x);
	const double tol = tolerance<T>() * 10;

	std::vector<T> out(static_cast<std::size_t>(rows));
	a.rMult(x.data(), out.data());
	for (int i = 0; i < rows; ++i) {
		CHECK_NEAR(out[static_cast<std::size_t>(i)], ax[static_cast<std::size_t>(i)], tol);
	}
	a.rMultAdd(add.data(), x.data(), out.data());
	for (int i = 0; i < rows; ++i) {
		CHECK_NEAR(out[static_cast<std::size_t>(i)], add[static_cast<std::size_t>(i)] + ax[static_cast<std::size_t>(i)], tol);
	}
	a.rMultSub(add.data(), x.data(), out.data());
	for (int i = 0; i < rows; ++i) {
		CHECK_NEAR(out[static_cast<std::size_t>(i)], add[static_cast<std::size_t>(i)] - ax[static_cast<std::size_t>(i)], tol);
	}
	// In place: the result may overwrite the vector that is added or subtracted
	std::vector<T> inPlace = add;
	a.rMultAdd(inPlace.data(), x.data(), inPlace.data());
	for (int i = 0; i < rows; ++i) {
		CHECK_NEAR(inPlace[static_cast<std::size_t>(i)], add[static_cast<std::size_t>(i)] + ax[static_cast<std::size_t>(i)], tol);
	}
	inPlace = add;
	a.rMultSub(inPlace.data(), x.data(), inPlace.data());
	for (int i = 0; i < rows; ++i) {
		CHECK_NEAR(inPlace[static_cast<std::size_t>(i)], add[static_cast<std::size_t>(i)] - ax[static_cast<std::size_t>(i)], tol);
	}

	// A^T y, directly and through the explicit transpose
	const SMM::CSRMatrix<T> at = a.transpose();
	CHECK_EQ(at.getDenseRowCount(), cols);
	CHECK_EQ(at.getDenseColCount(), rows);
	CHECK_EQ(at.getNonZeroCount(), a.getNonZeroCount());
	const std::vector<long double> aty = denseProduct(at, add);
	std::vector<T> transposed(static_cast<std::size_t>(cols));
	a.rMultTranspose(add.data(), transposed.data());
	const std::vector<long double> dense = problems::toDense(a);
	for (int j = 0; j < cols; ++j) {
		long double expected = 0;
		for (int i = 0; i < rows; ++i) {
			expected += dense[static_cast<std::size_t>(i * cols + j)] * add[static_cast<std::size_t>(i)];
		}
		CHECK_NEAR(transposed[static_cast<std::size_t>(j)], expected, tol);
		CHECK_NEAR(aty[static_cast<std::size_t>(j)], expected, tol);
	}
	// (A^T)^T = A exactly
	const SMM::CSRMatrix<T> back = at.transpose();
	CHECK(back.getRowOffsets() == a.getRowOffsets());
	CHECK(back.getColumnIndices() == a.getColumnIndices());
	CHECK(back.getValues() == a.getValues());
}

TEST_CASE_FLOATS(arithmetic_merges_sparsity_patterns) {
	const SMM::CSRMatrix<T> a = problems::randomRectangular<T>(12, 9, 0.3, 1);
	const SMM::CSRMatrix<T> b = problems::randomRectangular<T>(12, 9, 0.3, 2);
	const std::vector<long double> da = problems::toDense(a);
	const std::vector<long double> db = problems::toDense(b);

	SMM::CSRMatrix<T> sum = a;
	CHECK_EQ(sum.inplaceAdd(b), 0);
	SMM::CSRMatrix<T> difference = a;
	CHECK_EQ(difference.inplaceSubtract(b), 0);
	SMM::CSRMatrix<T> scaled = a;
	scaled *= T(-2.5);
	for (int i = 0; i < 12; ++i) {
		for (int j = 0; j < 9; ++j) {
			const auto k = static_cast<std::size_t>(i * 9 + j);
			CHECK_NEAR(sum.getValue(i, j), da[k] + db[k], tolerance<T>());
			CHECK_NEAR(difference.getValue(i, j), da[k] - db[k], tolerance<T>());
			CHECK_NEAR(scaled.getValue(i, j), -2.5L * da[k], tolerance<T>() * 10);
		}
	}
	// The union of both patterns is stored
	int unionSize = 0;
	for (std::size_t k = 0; k < da.size(); ++k) {
		unionSize += (da[k] != 0 || db[k] != 0) ? 1 : 0;
	}
	CHECK_EQ(sum.getNonZeroCount(), unionSize);

	SMM::CSRMatrix<T> other = problems::randomRectangular<T>(9, 12, 0.3, 3);
	CHECK_EQ(sum.inplaceAdd(other), 1);
	CHECK_EQ(sum.getNonZeroCount(), unionSize);
}

TEST_CASE(nested_type_names_are_available) {
	// The preconditioners are also reachable through the matrix type
	const SMM::CSRMatrix<double> m = problems::laplacian1D<double>(4);
	SMM::CSRMatrix<double>::IC0Preconditioner ic0(m);
	SMM::CSRMatrix<double>::ILU0Preconditioner ilu0(m);
	SMM::CSRMatrix<double>::SGSPreconditioner sgs(m);
	SMM::CSRMatrix<double>::JacobiPreconditioner jacobi(m);
	CHECK_EQ(ic0.init(), 0);
	CHECK_EQ(ilu0.init(), 0);
	CHECK_EQ(sgs.init(), 0);
	CHECK_EQ(jacobi.init(), 0);
	SMM::Vector<double> v{1.0, 2.0, 3.0};
	CHECK_EQ(v.size(), 3);
	double* raw = v;
	CHECK_EQ(raw[2], 3.0);
	v.resize(5, 7.0);
	CHECK_EQ(v[4], 7.0);
}

RUN_ALL_TESTS()
