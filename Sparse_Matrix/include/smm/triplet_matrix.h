// Coordinate (COO, "triplet") storage: a list of (row, column, value) entries. It is the convenient
// format for assembling a matrix entry by entry; convert it to CSRMatrix for computations.
#pragma once

#include "common.h"

#include <cstdint>
#include <stdexcept>
#include <string>
#include <unordered_map>
#include <vector>

namespace SMM {

template<typename T>
class TripletMatrix {
public:
	/// One stored entry.
	class Entry {
	public:
		Entry(int r, int c, T v) : row(r), col(c), value(v) {}
		int getRow() const { return row; }
		int getCol() const { return col; }
		T getValue() const { return value; }

	private:
		friend class TripletMatrix;
		int row;
		int col;
		T value;
	};
	using ConstIterator = typename std::vector<Entry>::const_iterator;

	TripletMatrix() = default;
	/// An empty rows x cols matrix with room for `reserve` entries.
	TripletMatrix(int rows, int cols, int reserve = 0) { init(rows, cols, reserve); }

	/// Discards all entries and sets the dimensions.
	void init(int rows, int cols, int reserve = 0) {
		if (rows < 0 || cols < 0 || reserve < 0) {
			throw std::invalid_argument("SMM::TripletMatrix: negative size");
		}
		rowCount = rows;
		colCount = cols;
		entries.clear();
		positions.clear();
		entries.reserve(static_cast<std::size_t>(reserve));
		positions.reserve(static_cast<std::size_t>(reserve));
	}

	/// Adds value to entry (row, col). An entry added twice holds the sum of both values, which is how
	/// finite element assembly works. A zero value still creates a stored (explicit) entry.
	void addEntry(int row, int col, T value) {
		const std::int64_t k = key(row, col);
		const auto found = positions.find(k);
		if (found != positions.end()) {
			entries[static_cast<std::size_t>(found->second)].value += value;
			return;
		}
		positions.emplace(k, static_cast<int>(entries.size()));
		entries.emplace_back(row, col, value);
	}

	/// Overwrites a stored entry. Returns false (and changes nothing) when (row, col) is not stored.
	bool updateEntry(int row, int col, T value) {
		const auto found = positions.find(key(row, col));
		if (found == positions.end()) {
			return false;
		}
		entries[static_cast<std::size_t>(found->second)].value = value;
		return true;
	}

	/// The value at (row, col); zero when the entry is not stored.
	T getValue(int row, int col) const {
		const auto found = positions.find(key(row, col));
		return found == positions.end() ? T(0) : entries[static_cast<std::size_t>(found->second)].value;
	}

	int getDenseRowCount() const { return rowCount; }
	int getDenseColCount() const { return colCount; }
	/// Number of distinct stored positions (an entry added twice counts once).
	int getNonZeroCount() const { return static_cast<int>(entries.size()); }

	/// Entries in the order in which their positions were first added.
	ConstIterator begin() const { return entries.cbegin(); }
	ConstIterator end() const { return entries.cend(); }

private:
	std::int64_t key(int row, int col) const {
		if (row < 0 || row >= rowCount || col < 0 || col >= colCount) {
			throw std::out_of_range("SMM::TripletMatrix: entry (" + std::to_string(row) + ", " +
				std::to_string(col) + ") is outside a " + std::to_string(rowCount) + " x " +
				std::to_string(colCount) + " matrix");
		}
		return static_cast<std::int64_t>(row) * colCount + col;
	}

	int rowCount = 0;
	int colCount = 0;
	std::vector<Entry> entries;
	std::unordered_map<std::int64_t, int> positions; ///< row * cols + col -> index in entries
};

/// Writes the matrix as a dense row-major array of rows * cols elements (zeros included).
template<typename T>
void toLinearDenseRowMajor(const TripletMatrix<T>& matrix, NonDeduced<T>* out) {
	const int cols = matrix.getDenseColCount();
	std::fill_n(out, static_cast<std::size_t>(matrix.getDenseRowCount()) * static_cast<std::size_t>(cols), T(0));
	for (const auto& entry : matrix) {
		out[static_cast<std::size_t>(entry.getRow()) * static_cast<std::size_t>(cols) + static_cast<std::size_t>(entry.getCol())] =
			entry.getValue();
	}
}

} // namespace SMM
