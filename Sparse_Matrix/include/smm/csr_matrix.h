// Compressed sparse row (CSR) storage. Row i owns the half-open slice
//     [rowOffsets[i], rowOffsets[i + 1])
// of the arrays columnIndices and values, with the column indices of a row strictly increasing.
// A product with a vector then touches every stored value exactly once, in memory order.
#pragma once

#include "common.h"
#include "triplet_matrix.h"

#include <climits>
#include <iterator>
#include <stdexcept>
#include <string>
#include <utility>
#include <vector>

namespace SMM {

/// Preconditioner kinds for CSRMatrix::getPreconditioner<kind>().
enum class SolverPreconditioner {
	NONE,                   ///< NoPreconditioner: M = I
	JACOBI,                 ///< JacobiPreconditioner: M = D
	SYMMETRIC_GAUSS_SEIDEL, ///< SymmetricGaussSeidelPreconditioner: M = (D + L) D^-1 (D + U)
	IC0,                    ///< IC0Preconditioner: incomplete Cholesky, M = L L^T
	ILU0,                   ///< ILU0Preconditioner: incomplete LU, M = L U
	SYMMETRIC_GAUS_SEIDEL [[deprecated("use SYMMETRIC_GAUSS_SEIDEL")]] = SYMMETRIC_GAUSS_SEIDEL
};

struct NoPreconditioner;
template<typename T>
class JacobiPreconditioner;
template<typename T>
class SymmetricGaussSeidelPreconditioner;
template<typename T>
class IC0Preconditioner;
template<typename T>
class ILU0Preconditioner;

namespace detail {
template<SolverPreconditioner kind, typename T>
struct PreconditionerOf;
template<typename T>
struct PreconditionerOf<SolverPreconditioner::NONE, T> {
	using type = NoPreconditioner;
};
template<typename T>
struct PreconditionerOf<SolverPreconditioner::JACOBI, T> {
	using type = JacobiPreconditioner<T>;
};
template<typename T>
struct PreconditionerOf<SolverPreconditioner::SYMMETRIC_GAUSS_SEIDEL, T> {
	using type = SymmetricGaussSeidelPreconditioner<T>;
};
template<typename T>
struct PreconditionerOf<SolverPreconditioner::IC0, T> {
	using type = IC0Preconditioner<T>;
};
template<typename T>
struct PreconditionerOf<SolverPreconditioner::ILU0, T> {
	using type = ILU0Preconditioner<T>;
};
} // namespace detail

/// The class getPreconditioner<kind>() returns.
template<SolverPreconditioner kind, typename T>
using PreconditionerType = typename detail::PreconditionerOf<kind, T>::type;

template<typename T>
class CSRMatrix {
public:
	/// What an iterator points to: one stored entry. Mutable views (from a non-const matrix) can also
	/// change the stored value.
	template<bool IsConst>
	class ElementView {
	public:
		using ValuePointer = std::conditional_t<IsConst, const T*, T*>;

		ElementView() = default;
		ElementView(int r, const int* c, ValuePointer v) : row(r), column(c), value(v) {}

		int getRow() const { return row; }
		int getCol() const { return *column; }
		T getValue() const { return *value; }

		template<bool C = IsConst, typename = std::enable_if_t<!C>>
		void setValue(T newValue) const {
			*value = newValue;
		}

	private:
		int row = 0;
		const int* column = nullptr;
		ValuePointer value = nullptr;
	};

	/// Forward iterator over stored entries in row-major order (rows ascending, columns ascending).
	template<bool IsConst>
	class ElementIterator {
	public:
		using iterator_category = std::forward_iterator_tag;
		using value_type = ElementView<IsConst>;
		using difference_type = std::ptrdiff_t;
		using pointer = const value_type*;
		using reference = const value_type&;
		using ValuePointer = typename value_type::ValuePointer;

		ElementIterator() = default;
		ElementIterator(const int* rowStarts, const int* cols, ValuePointer vals, int rowTotal, int firstRow, int start) :
			offsets(rowStarts), columns(cols), values(vals), rows(rowTotal), row(firstRow), position(start) {
			settle();
		}

		/// A mutable iterator converts to a read-only one.
		template<bool OtherConst, typename = std::enable_if_t<IsConst && !OtherConst>>
		ElementIterator(const ElementIterator<OtherConst>& other) :
			ElementIterator(other.offsets, other.columns, other.values, other.rows, other.row, other.position) {}

		reference operator*() const { return view; }
		pointer operator->() const { return &view; }

		ElementIterator& operator++() {
			++position;
			settle();
			return *this;
		}
		ElementIterator operator++(int) {
			ElementIterator previous = *this;
			++*this;
			return previous;
		}

		friend bool operator==(const ElementIterator& a, const ElementIterator& b) { return a.position == b.position; }
		friend bool operator!=(const ElementIterator& a, const ElementIterator& b) { return a.position != b.position; }

	private:
		template<bool>
		friend class ElementIterator;

		/// Moves `row` forward to the row that owns `position` (skipping empty rows) and refreshes the view.
		void settle() {
			while (row < rows && position >= offsets[row + 1]) {
				++row;
			}
			view = value_type(row, columns + position, values + position);
		}

		const int* offsets = nullptr;
		const int* columns = nullptr;
		ValuePointer values = nullptr;
		int rows = 0;
		int row = 0;
		int position = 0;
		value_type view;
	};

	using Iterator = ElementIterator<false>;
	using ConstIterator = ElementIterator<true>;
	using RowIterator = Iterator;
	using ConstRowIterator = ConstIterator;

	// The preconditioner classes are also reachable through the matrix type, e.g.
	// SMM::CSRMatrix<double>::IC0Preconditioner.
	using JacobiPreconditioner = SMM::JacobiPreconditioner<T>;
	using SGSPreconditioner = SMM::SymmetricGaussSeidelPreconditioner<T>;
	using IC0Preconditioner = SMM::IC0Preconditioner<T>;
	using ILU0Preconditioner = SMM::ILU0Preconditioner<T>;

	/// An empty 0 x 0 matrix.
	CSRMatrix() = default;
	explicit CSRMatrix(const TripletMatrix<T>& triplet) { init(triplet); }

	/// Replaces the contents with the triplet matrix. Returns 0.
	int init(const TripletMatrix<T>& triplet) {
		std::vector<int> entryRows;
		std::vector<int> entryColumns;
		std::vector<T> entryValues;
		const auto count = static_cast<std::size_t>(triplet.getNonZeroCount());
		entryRows.reserve(count);
		entryColumns.reserve(count);
		entryValues.reserve(count);
		for (const auto& entry : triplet) {
			entryRows.push_back(entry.getRow());
			entryColumns.push_back(entry.getCol());
			entryValues.push_back(entry.getValue());
		}
		return initFromCoordinates(triplet.getDenseRowCount(), triplet.getDenseColCount(), entryRows, entryColumns,
			entryValues);
	}

	/// Builds the matrix from coordinate (COO) arrays: entry k is entryValues[k] at (entryRows[k], entryColumns[k]).
	/// Repeated positions are summed. Returns 0, or 1 (matrix unchanged) when the sizes or an index are invalid.
	int initFromCoordinates(int rows, int cols, const std::vector<int>& entryRows, const std::vector<int>& entryColumns,
		const std::vector<T>& entryValues) {
		const std::size_t count = entryValues.size();
		if (rows < 0 || cols < 0 || entryRows.size() != count || entryColumns.size() != count ||
			count > static_cast<std::size_t>(INT_MAX)) {
			return 1;
		}
		for (std::size_t k = 0; k < count; ++k) {
			if (entryRows[k] < 0 || entryRows[k] >= rows || entryColumns[k] < 0 || entryColumns[k] >= cols) {
				return 1;
			}
		}
		// Counting sort by row (stable), then a stable sort by column inside each row, so that repeated
		// positions are summed in the order they were given.
		std::vector<int> start(static_cast<std::size_t>(rows) + 1, 0);
		for (std::size_t k = 0; k < count; ++k) {
			++start[static_cast<std::size_t>(entryRows[k]) + 1];
		}
		for (int i = 0; i < rows; ++i) {
			start[i + 1] += start[i];
		}
		std::vector<int> next(start.begin(), start.end() - 1);
		std::vector<std::pair<int, T>> slots(count);
		for (std::size_t k = 0; k < count; ++k) {
			slots[static_cast<std::size_t>(next[entryRows[k]]++)] = {entryColumns[k], entryValues[k]};
		}
		std::vector<int> newOffsets(static_cast<std::size_t>(rows) + 1, 0);
		std::vector<int> newColumns;
		std::vector<T> newValues;
		newColumns.reserve(count);
		newValues.reserve(count);
		for (int i = 0; i < rows; ++i) {
			const auto first = slots.begin() + start[i];
			const auto last = slots.begin() + start[i + 1];
			std::stable_sort(first, last, [](const auto& a, const auto& b) { return a.first < b.first; });
			for (auto it = first; it != last; ++it) {
				if (static_cast<int>(newColumns.size()) > newOffsets[i] && newColumns.back() == it->first) {
					newValues.back() += it->second;
				} else {
					newColumns.push_back(it->first);
					newValues.push_back(it->second);
				}
			}
			newOffsets[i + 1] = static_cast<int>(newColumns.size());
		}
		assign(rows, cols, std::move(newOffsets), std::move(newColumns), std::move(newValues));
		return 0;
	}

	/// Builds the matrix from CSR arrays (rowOffsets has rows + 1 elements, starting at 0). Columns inside a row
	/// may come in any order; repeated columns are summed. Returns 0, or 1 (matrix unchanged) on invalid input.
	int initFromCompressedRows(int rows, int cols, const std::vector<int>& offsets, const std::vector<int>& columns,
		const std::vector<T>& entryValues) {
		if (rows < 0 || cols < 0 || offsets.size() != static_cast<std::size_t>(rows) + 1 || offsets[0] != 0 ||
			columns.size() != entryValues.size() || static_cast<std::size_t>(offsets.back()) != columns.size()) {
			return 1;
		}
		for (int i = 0; i < rows; ++i) {
			if (offsets[i + 1] < offsets[i]) {
				return 1;
			}
		}
		bool sorted = true;
		for (int i = 0; i < rows; ++i) {
			for (int k = offsets[i]; k < offsets[i + 1]; ++k) {
				if (columns[k] < 0 || columns[k] >= cols) {
					return 1;
				}
				if (k > offsets[i] && columns[k] <= columns[k - 1]) {
					sorted = false;
				}
			}
		}
		if (sorted) {
			assign(rows, cols, offsets, columns, entryValues);
			return 0;
		}
		std::vector<int> rowIndices(columns.size());
		for (int i = 0; i < rows; ++i) {
			std::fill(rowIndices.begin() + offsets[i], rowIndices.begin() + offsets[i + 1], i);
		}
		return initFromCoordinates(rows, cols, rowIndices, columns, entryValues);
	}

	int getDenseRowCount() const { return rowCount; }
	int getDenseColCount() const { return colCount; }
	int getNonZeroCount() const { return static_cast<int>(values.size()); }

	/// Raw CSR arrays (see the comment at the top of this file).
	const std::vector<int>& getRowOffsets() const { return rowOffsets; }
	const std::vector<int>& getColumnIndices() const { return columnIndices; }
	const std::vector<T>& getValues() const { return values; }

	/// The value at (row, col); zero when the entry is not stored. Binary search inside the row.
	T getValue(int row, int col) const {
		const int k = positionOf(row, col);
		return k < 0 ? T(0) : values[static_cast<std::size_t>(k)];
	}

	/// Overwrites a stored entry. Returns false (and changes nothing) when (row, col) is not stored:
	/// the sparsity pattern of a CSR matrix is fixed.
	bool updateEntry(int row, int col, T value) {
		const int k = positionOf(row, col);
		if (k < 0) {
			return false;
		}
		values[static_cast<std::size_t>(k)] = value;
		return true;
	}

	/// out = A x. x has getDenseColCount() elements, out getDenseRowCount(); they must not overlap.
	void rMult(const T* x, T* out) const {
		detail::forRanges(rowCount, [&](int begin, int end) {
			for (int i = begin; i < end; ++i) {
				out[i] = rowProduct(i, x);
			}
		});
	}

	/// out = add + A x. out may be the same array as add, but not x.
	void rMultAdd(const T* add, const T* x, T* out) const {
		detail::forRanges(rowCount, [&](int begin, int end) {
			for (int i = begin; i < end; ++i) {
				out[i] = add[i] + rowProduct(i, x);
			}
		});
	}

	/// out = sub - A x. out may be the same array as sub, but not x. This is the residual b - A x.
	void rMultSub(const T* sub, const T* x, T* out) const {
		detail::forRanges(rowCount, [&](int begin, int end) {
			for (int i = begin; i < end; ++i) {
				out[i] = sub[i] - rowProduct(i, x);
			}
		});
	}

	/// out = A^T x. x has getDenseRowCount() elements, out getDenseColCount(). Row i of A scatters x[i] times its
	/// entries into out, so this product runs on one thread.
	void rMultTranspose(const T* x, T* out) const {
		std::vector<detail::Accumulator<T>> total(static_cast<std::size_t>(colCount), detail::Accumulator<T>(0));
		for (int i = 0; i < rowCount; ++i) {
			const detail::Accumulator<T> xi = x[i];
			for (int k = rowOffsets[i]; k < rowOffsets[i + 1]; ++k) {
				total[static_cast<std::size_t>(columnIndices[k])] += detail::Accumulator<T>(values[k]) * xi;
			}
		}
		for (int j = 0; j < colCount; ++j) {
			out[j] = static_cast<T>(total[static_cast<std::size_t>(j)]);
		}
	}

	/// Multiplies every stored value by scalar.
	CSRMatrix& operator*=(T scalar) {
		detail::forRanges(getNonZeroCount(), [&](int begin, int end) {
			for (int k = begin; k < end; ++k) {
				values[k] *= scalar;
			}
		});
		return *this;
	}

	/// this += other. The patterns may differ: the result stores the union of both patterns. Returns 0, or 1
	/// (nothing changed) when the dimensions differ.
	int inplaceAdd(const CSRMatrix& other) { return combine(other, T(1)); }
	/// this -= other, as inplaceAdd.
	int inplaceSubtract(const CSRMatrix& other) { return combine(other, T(-1)); }

	/// A^T as a new matrix (a counting sort of the entries by column).
	CSRMatrix transpose() const {
		std::vector<int> offsets(static_cast<std::size_t>(colCount) + 1, 0);
		for (const int column : columnIndices) {
			++offsets[static_cast<std::size_t>(column) + 1];
		}
		for (int j = 0; j < colCount; ++j) {
			offsets[j + 1] += offsets[j];
		}
		std::vector<int> next(offsets.begin(), offsets.end() - 1);
		std::vector<int> rows(values.size());
		std::vector<T> transposedValues(values.size());
		for (int i = 0; i < rowCount; ++i) {
			for (int k = rowOffsets[i]; k < rowOffsets[i + 1]; ++k) {
				const int slot = next[columnIndices[k]]++;
				rows[slot] = i; // rows are visited in increasing order, so each new row stays sorted
				transposedValues[slot] = values[k];
			}
		}
		CSRMatrix result;
		result.assign(colCount, rowCount, std::move(offsets), std::move(rows), std::move(transposedValues));
		return result;
	}

	Iterator begin() { return Iterator(rowOffsets.data(), columnIndices.data(), values.data(), rowCount, 0, 0); }
	Iterator end() { return Iterator(rowOffsets.data(), columnIndices.data(), values.data(), rowCount, rowCount, getNonZeroCount()); }
	ConstIterator begin() const { return cbegin(); }
	ConstIterator end() const { return cend(); }
	ConstIterator cbegin() const { return ConstIterator(rowOffsets.data(), columnIndices.data(), values.data(), rowCount, 0, 0); }
	ConstIterator cend() const {
		return ConstIterator(rowOffsets.data(), columnIndices.data(), values.data(), rowCount, rowCount, getNonZeroCount());
	}

	/// Iterators over the stored entries of one row.
	RowIterator rowBegin(int row) { return rowIterator<false>(row, rowOffsets[checkedRow(row)]); }
	RowIterator rowEnd(int row) { return rowIterator<false>(row, rowOffsets[checkedRow(row) + 1]); }
	ConstRowIterator rowBegin(int row) const { return rowIterator<true>(row, rowOffsets[checkedRow(row)]); }
	ConstRowIterator rowEnd(int row) const { return rowIterator<true>(row, rowOffsets[checkedRow(row) + 1]); }

	/// A preconditioner of the given kind for this matrix, with init() already called. If init() failed,
	/// a solver given the preconditioner returns SolverStatus::PRECONDITIONER_FAILED. The symmetric
	/// Gauss-Seidel preconditioner keeps a pointer to this matrix, so the matrix must outlive it.
	template<SolverPreconditioner kind>
	PreconditionerType<kind, T> getPreconditioner() const;

private:
	void assign(int rows, int cols, std::vector<int> offsets, std::vector<int> columns, std::vector<T> entryValues) {
		rowCount = rows;
		colCount = cols;
		rowOffsets = std::move(offsets);
		columnIndices = std::move(columns);
		values = std::move(entryValues);
	}

	T rowProduct(int row, const T* x) const {
		detail::Accumulator<T> total(0);
		for (int k = rowOffsets[row]; k < rowOffsets[row + 1]; ++k) {
			total += detail::Accumulator<T>(values[k]) * detail::Accumulator<T>(x[columnIndices[k]]);
		}
		return static_cast<T>(total);
	}

	int checkedRow(int row) const {
		if (row < 0 || row >= rowCount) {
			throw std::out_of_range("SMM::CSRMatrix: row " + std::to_string(row) + " is outside the matrix");
		}
		return row;
	}

	/// Index of (row, col) in columnIndices/values, or -1 when it is not stored.
	int positionOf(int row, int col) const {
		checkedRow(row);
		if (col < 0 || col >= colCount) {
			throw std::out_of_range("SMM::CSRMatrix: column " + std::to_string(col) + " is outside the matrix");
		}
		const auto first = columnIndices.begin() + rowOffsets[row];
		const auto last = columnIndices.begin() + rowOffsets[row + 1];
		const auto found = std::lower_bound(first, last, col);
		return found != last && *found == col ? static_cast<int>(found - columnIndices.begin()) : -1;
	}

	template<bool IsConst>
	ElementIterator<IsConst> rowIterator(int row, int position) const {
		using ValuePointer = typename ElementIterator<IsConst>::ValuePointer;
		// The const_cast only re-adds the constness this object had when a mutable iterator is requested
		// from a non-const member function.
		const auto valuePointer = const_cast<ValuePointer>(values.data());
		return ElementIterator<IsConst>(rowOffsets.data(), columnIndices.data(), valuePointer, rowCount, row, position);
	}

	int combine(const CSRMatrix& other, T sign) {
		if (other.rowCount != rowCount || other.colCount != colCount) {
			return 1;
		}
		std::vector<int> offsets(static_cast<std::size_t>(rowCount) + 1, 0);
		std::vector<int> columns;
		std::vector<T> merged;
		columns.reserve(values.size() + other.values.size());
		merged.reserve(values.size() + other.values.size());
		for (int i = 0; i < rowCount; ++i) {
			int a = rowOffsets[i];
			int b = other.rowOffsets[i];
			const int aEnd = rowOffsets[i + 1];
			const int bEnd = other.rowOffsets[i + 1];
			while (a < aEnd || b < bEnd) {
				const int ca = a < aEnd ? columnIndices[a] : INT_MAX;
				const int cb = b < bEnd ? other.columnIndices[b] : INT_MAX;
				if (ca == cb) {
					columns.push_back(ca);
					merged.push_back(values[a++] + sign * other.values[b++]);
				} else if (ca < cb) {
					columns.push_back(ca);
					merged.push_back(values[a++]);
				} else {
					columns.push_back(cb);
					merged.push_back(sign * other.values[b++]);
				}
			}
			offsets[i + 1] = static_cast<int>(columns.size());
		}
		assign(rowCount, colCount, std::move(offsets), std::move(columns), std::move(merged));
		return 0;
	}

	int rowCount = 0;
	int colCount = 0;
	std::vector<int> rowOffsets = std::vector<int>(1, 0);
	std::vector<int> columnIndices;
	std::vector<T> values;
};

/// Writes the matrix as a dense row-major array of rows * cols elements (zeros included).
template<typename T>
void toLinearDenseRowMajor(const CSRMatrix<T>& matrix, NonDeduced<T>* out) {
	const auto cols = static_cast<std::size_t>(matrix.getDenseColCount());
	std::fill_n(out, static_cast<std::size_t>(matrix.getDenseRowCount()) * cols, T(0));
	for (const auto& entry : matrix) {
		out[static_cast<std::size_t>(entry.getRow()) * cols + static_cast<std::size_t>(entry.getCol())] = entry.getValue();
	}
}

} // namespace SMM
