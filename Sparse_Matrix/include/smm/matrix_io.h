// Reading and writing matrices and vectors.
//
// Matrix Market (.mtx, https://math.nist.gov/MatrixMarket/formats.html): the first line is the banner
//     %%MatrixMarket matrix <coordinate|array> <real|double|integer|pattern> <general|symmetric|skew-symmetric>
// followed by comment lines starting with '%', a size line and the data. Coordinate files list
// "row column [value]" with 1-based indices; array files list values column by column. A symmetric
// file stores only one triangle and the mirrored entries are added on reading; a skew-symmetric one
// stores the strictly lower triangle and a_ji = -a_ij. Pattern entries get the value 1. Complex and
// Hermitian files are rejected because the matrices hold real numbers. Repeated coordinate entries
// are summed. Zeros listed in an array file are not stored; zeros listed in a coordinate file are.
//
// Dense text (.smmdt): "rows cols" followed by the rows in braces, {{a, b}, {c, d}}.
//
// Numbers are parsed with strtod, so the C locale's decimal point is assumed (the default unless the
// program calls setlocale).
#pragma once

#include "common.h"
#include "csr_matrix.h"
#include "triplet_matrix.h"

#include <algorithm>
#include <cctype>
#include <cerrno>
#include <climits>
#include <cstdlib>
#include <fstream>
#include <iomanip>
#include <ios>
#include <istream>
#include <iterator>
#include <limits>
#include <locale>
#include <ostream>
#include <sstream>
#include <string>
#include <vector>

namespace SMM {

enum class MatrixLoadStatus {
	SUCCESS,
	FAILED_TO_OPEN_FILE,
	UNKNOWN_FILE_EXTENSION,      ///< loadMatrix/loadVector accept .mtx and .smmdt
	PARSE_ERROR_MTX_HEADER,      ///< missing or malformed %%MatrixMarket banner
	PARSE_ERROR_MTX_UNSUPPORTED, ///< a complex or Hermitian matrix, which real matrices cannot hold
	PARSE_ERROR_MTX_SIZE,        ///< malformed size line, or a (skew-)symmetric matrix that is not square
	PARSE_ERROR_MTX_ENTRY,       ///< malformed entry, index out of range, or not the announced number of entries
	PARSE_ERROR_DENSE_TEXT,      ///< malformed .smmdt file
	NOT_A_VECTOR                 ///< loadVector: the matrix has more than one row and more than one column
};

inline const char* toString(MatrixLoadStatus status) {
	switch (status) {
	case MatrixLoadStatus::SUCCESS: return "SUCCESS";
	case MatrixLoadStatus::FAILED_TO_OPEN_FILE: return "FAILED_TO_OPEN_FILE";
	case MatrixLoadStatus::UNKNOWN_FILE_EXTENSION: return "UNKNOWN_FILE_EXTENSION";
	case MatrixLoadStatus::PARSE_ERROR_MTX_HEADER: return "PARSE_ERROR_MTX_HEADER";
	case MatrixLoadStatus::PARSE_ERROR_MTX_UNSUPPORTED: return "PARSE_ERROR_MTX_UNSUPPORTED";
	case MatrixLoadStatus::PARSE_ERROR_MTX_SIZE: return "PARSE_ERROR_MTX_SIZE";
	case MatrixLoadStatus::PARSE_ERROR_MTX_ENTRY: return "PARSE_ERROR_MTX_ENTRY";
	case MatrixLoadStatus::PARSE_ERROR_DENSE_TEXT: return "PARSE_ERROR_DENSE_TEXT";
	case MatrixLoadStatus::NOT_A_VECTOR: return "NOT_A_VECTOR";
	}
	return "UNKNOWN";
}

namespace detail {

/// A parsed matrix as coordinate lists (0-based).
template<typename T>
struct Coordinates {
	int rows = 0;
	int cols = 0;
	std::vector<int> row;
	std::vector<int> col;
	std::vector<T> value;

	void add(long long i, long long j, double v) {
		row.push_back(static_cast<int>(i));
		col.push_back(static_cast<int>(j));
		value.push_back(static_cast<T>(v));
	}
};

inline std::string lowercase(std::string text) {
	for (char& c : text) {
		c = static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
	}
	return text;
}

inline const char* skipSpace(const char* cursor) {
	while (*cursor != '\0' && std::isspace(static_cast<unsigned char>(*cursor))) {
		++cursor;
	}
	return cursor;
}

inline bool atEnd(const char* cursor) {
	return *skipSpace(cursor) == '\0';
}

/// Reads the next line that is neither blank nor a comment. Handles CRLF line ends.
inline bool nextDataLine(std::istream& in, std::string& line) {
	while (std::getline(in, line)) {
		if (!line.empty() && line.back() == '\r') {
			line.pop_back();
		}
		const char* first = skipSpace(line.c_str());
		if (*first != '\0' && *first != '%') {
			return true;
		}
	}
	return false;
}

/// Parses one whitespace-delimited integer token and advances the cursor past it.
inline bool parseInteger(const char*& cursor, long long& out) {
	char* end = nullptr;
	errno = 0;
	const long long value = std::strtoll(cursor, &end, 10);
	if (end == cursor || errno == ERANGE || (*end != '\0' && !std::isspace(static_cast<unsigned char>(*end)))) {
		return false;
	}
	cursor = end;
	out = value;
	return true;
}

/// Parses a real number; with `delimited`, it must be followed by whitespace or the end of the text.
inline bool parseReal(const char*& cursor, double& out, bool delimited = true) {
	char* end = nullptr;
	const double value = std::strtod(cursor, &end);
	if (end == cursor || (delimited && *end != '\0' && !std::isspace(static_cast<unsigned char>(*end)))) {
		return false;
	}
	cursor = end;
	out = value;
	return true;
}

template<typename T>
MatrixLoadStatus readMatrixMarketCoordinates(std::istream& in, Coordinates<T>& out) {
	enum class Field { REAL, INTEGER, PATTERN };
	enum class Symmetry { GENERAL, SYMMETRIC, SKEW_SYMMETRIC };

	std::string line;
	if (!std::getline(in, line)) {
		return MatrixLoadStatus::PARSE_ERROR_MTX_HEADER;
	}
	std::istringstream banner(lowercase(line));
	std::string tag, object, format, fieldName, symmetryName, extra;
	banner >> tag >> object >> format >> fieldName >> symmetryName;
	if (banner.fail() || (banner >> extra) || tag != "%%matrixmarket" || object != "matrix" ||
		(format != "coordinate" && format != "array")) {
		return MatrixLoadStatus::PARSE_ERROR_MTX_HEADER;
	}
	const bool coordinate = format == "coordinate";
	Field field;
	if (fieldName == "real" || fieldName == "double") {
		field = Field::REAL;
	} else if (fieldName == "integer") {
		field = Field::INTEGER;
	} else if (fieldName == "pattern" && coordinate) {
		field = Field::PATTERN;
	} else if (fieldName == "complex") {
		return MatrixLoadStatus::PARSE_ERROR_MTX_UNSUPPORTED;
	} else {
		return MatrixLoadStatus::PARSE_ERROR_MTX_HEADER;
	}
	Symmetry symmetry;
	if (symmetryName == "general") {
		symmetry = Symmetry::GENERAL;
	} else if (symmetryName == "symmetric") {
		symmetry = Symmetry::SYMMETRIC;
	} else if (symmetryName == "skew-symmetric") {
		symmetry = Symmetry::SKEW_SYMMETRIC;
	} else if (symmetryName == "hermitian") {
		return MatrixLoadStatus::PARSE_ERROR_MTX_UNSUPPORTED;
	} else {
		return MatrixLoadStatus::PARSE_ERROR_MTX_HEADER;
	}

	if (!nextDataLine(in, line)) {
		return MatrixLoadStatus::PARSE_ERROR_MTX_SIZE;
	}
	const char* cursor = line.c_str();
	long long rows = 0, cols = 0, entries = 0;
	if (!parseInteger(cursor, rows) || !parseInteger(cursor, cols) || (coordinate && !parseInteger(cursor, entries)) ||
		!atEnd(cursor) || rows < 0 || cols < 0 || entries < 0 || rows > INT_MAX || cols > INT_MAX ||
		(symmetry != Symmetry::GENERAL && rows != cols)) {
		return MatrixLoadStatus::PARSE_ERROR_MTX_SIZE;
	}
	out = Coordinates<T>();
	out.rows = static_cast<int>(rows);
	out.cols = static_cast<int>(cols);

	// Stores a_ij (0-based) together with the entry its symmetry implies.
	const auto place = [&](long long i, long long j, double v) {
		if (symmetry == Symmetry::SKEW_SYMMETRIC) {
			if (i == j) {
				return v == 0; // the diagonal of a skew-symmetric matrix is zero
			}
			out.add(i, j, v);
			out.add(j, i, -v);
		} else {
			out.add(i, j, v);
			if (symmetry == Symmetry::SYMMETRIC && i != j) {
				out.add(j, i, v);
			}
		}
		return true;
	};
	const auto parseValue = [&](const char*& at, double& v) {
		if (field == Field::INTEGER) {
			long long integer = 0;
			if (!parseInteger(at, integer)) {
				return false;
			}
			v = static_cast<double>(integer);
			return true;
		}
		return parseReal(at, v);
	};

	if (coordinate) {
		const long long reserve = std::min<long long>(entries * (symmetry == Symmetry::GENERAL ? 1 : 2), 1 << 24);
		out.row.reserve(static_cast<std::size_t>(reserve));
		out.col.reserve(static_cast<std::size_t>(reserve));
		out.value.reserve(static_cast<std::size_t>(reserve));
		for (long long k = 0; k < entries; ++k) {
			if (!nextDataLine(in, line)) {
				return MatrixLoadStatus::PARSE_ERROR_MTX_ENTRY;
			}
			cursor = line.c_str();
			long long i = 0, j = 0;
			double v = 1.0;
			if (!parseInteger(cursor, i) || !parseInteger(cursor, j) || (field != Field::PATTERN && !parseValue(cursor, v)) ||
				!atEnd(cursor) || i < 1 || i > rows || j < 1 || j > cols || !place(i - 1, j - 1, v)) {
				return MatrixLoadStatus::PARSE_ERROR_MTX_ENTRY;
			}
		}
		if (nextDataLine(in, line)) {
			return MatrixLoadStatus::PARSE_ERROR_MTX_ENTRY; // more entries than the size line announced
		}
	} else {
		// Column-major values; values may be split over lines in any way.
		cursor = "";
		const auto nextValue = [&](double& v) {
			while (atEnd(cursor)) {
				if (!nextDataLine(in, line)) {
					return false;
				}
				cursor = line.c_str();
			}
			return parseValue(cursor, v);
		};
		for (long long j = 0; j < cols; ++j) {
			const long long first = symmetry == Symmetry::GENERAL ? 0 : symmetry == Symmetry::SYMMETRIC ? j : j + 1;
			for (long long i = first; i < rows; ++i) {
				double v = 0.0;
				if (!nextValue(v)) {
					return MatrixLoadStatus::PARSE_ERROR_MTX_ENTRY;
				}
				if (v != 0.0) {
					place(i, j, v);
				}
			}
		}
		if (!atEnd(cursor) || nextDataLine(in, line)) {
			return MatrixLoadStatus::PARSE_ERROR_MTX_ENTRY;
		}
	}
	return MatrixLoadStatus::SUCCESS;
}

template<typename T>
MatrixLoadStatus readDenseTextCoordinates(std::istream& in, Coordinates<T>& out) {
	const std::string text((std::istreambuf_iterator<char>(in)), std::istreambuf_iterator<char>());
	const char* cursor = text.c_str();
	const auto expect = [&cursor](char c) {
		cursor = skipSpace(cursor);
		if (*cursor != c) {
			return false;
		}
		++cursor;
		return true;
	};
	long long rows = 0, cols = 0;
	if (!parseInteger(cursor, rows) || !parseInteger(cursor, cols) || rows < 0 || cols < 0 || rows > INT_MAX ||
		cols > INT_MAX || !expect('{')) {
		return MatrixLoadStatus::PARSE_ERROR_DENSE_TEXT;
	}
	out = Coordinates<T>();
	out.rows = static_cast<int>(rows);
	out.cols = static_cast<int>(cols);
	for (long long i = 0; i < rows; ++i) {
		if ((i > 0 && !expect(',')) || !expect('{')) {
			return MatrixLoadStatus::PARSE_ERROR_DENSE_TEXT;
		}
		for (long long j = 0; j < cols; ++j) {
			double v = 0.0;
			if ((j > 0 && !expect(',')) || !parseReal(cursor, v, false)) {
				return MatrixLoadStatus::PARSE_ERROR_DENSE_TEXT;
			}
			if (v != 0.0) {
				out.add(i, j, v);
			}
		}
		if (!expect('}')) {
			return MatrixLoadStatus::PARSE_ERROR_DENSE_TEXT;
		}
	}
	if (!expect('}') || !atEnd(cursor)) {
		return MatrixLoadStatus::PARSE_ERROR_DENSE_TEXT;
	}
	return MatrixLoadStatus::SUCCESS;
}

inline std::string extensionOf(const std::string& path) {
	const auto dot = path.find_last_of('.');
	const auto separator = path.find_last_of("/\\");
	if (dot == std::string::npos || (separator != std::string::npos && dot < separator)) {
		return std::string();
	}
	return lowercase(path.substr(dot));
}

template<typename T>
MatrixLoadStatus loadCoordinates(const std::string& path, Coordinates<T>& out) {
	const std::string extension = extensionOf(path);
	if (extension != ".mtx" && extension != ".smmdt") {
		return MatrixLoadStatus::UNKNOWN_FILE_EXTENSION;
	}
	std::ifstream file(path, std::ios::binary);
	if (!file) {
		return MatrixLoadStatus::FAILED_TO_OPEN_FILE;
	}
	return extension == ".mtx" ? readMatrixMarketCoordinates(file, out) : readDenseTextCoordinates(file, out);
}

template<typename T>
MatrixLoadStatus toMatrix(MatrixLoadStatus status, const Coordinates<T>& coordinates, CSRMatrix<T>& out) {
	if (status != MatrixLoadStatus::SUCCESS) {
		return status;
	}
	CSRMatrix<T> result;
	if (result.initFromCoordinates(coordinates.rows, coordinates.cols, coordinates.row, coordinates.col,
			coordinates.value) != 0) {
		return MatrixLoadStatus::PARSE_ERROR_MTX_SIZE; // more stored entries than an int can count
	}
	out = std::move(result);
	return MatrixLoadStatus::SUCCESS;
}

template<typename T>
MatrixLoadStatus toMatrix(MatrixLoadStatus status, const Coordinates<T>& coordinates, TripletMatrix<T>& out) {
	if (status != MatrixLoadStatus::SUCCESS) {
		return status;
	}
	TripletMatrix<T> result(coordinates.rows, coordinates.cols, static_cast<int>(coordinates.value.size()));
	for (std::size_t k = 0; k < coordinates.value.size(); ++k) {
		result.addEntry(coordinates.row[k], coordinates.col[k], coordinates.value[k]);
	}
	out = std::move(result);
	return MatrixLoadStatus::SUCCESS;
}

/// Sets classic locale and round-trip precision on a stream for the lifetime of the object.
class NumberFormat {
public:
	template<typename T>
	NumberFormat(std::ostream& stream, const T*) :
		out(stream), locale(stream.imbue(std::locale::classic())), precision(stream.precision()), flags(stream.flags()) {
		out.unsetf(std::ios::floatfield);
		out.precision(std::numeric_limits<T>::max_digits10);
	}
	~NumberFormat() {
		out.imbue(locale);
		out.precision(precision);
		out.flags(flags);
	}
	NumberFormat(const NumberFormat&) = delete;
	NumberFormat& operator=(const NumberFormat&) = delete;

private:
	std::ostream& out;
	std::locale locale;
	std::streamsize precision;
	std::ios::fmtflags flags;
};

} // namespace detail

/// Parses Matrix Market text. On failure the matrix is left unchanged.
template<typename T>
MatrixLoadStatus readMatrixMarket(std::istream& in, CSRMatrix<T>& out) {
	detail::Coordinates<T> coordinates;
	return detail::toMatrix(detail::readMatrixMarketCoordinates(in, coordinates), coordinates, out);
}
template<typename T>
MatrixLoadStatus readMatrixMarket(std::istream& in, TripletMatrix<T>& out) {
	detail::Coordinates<T> coordinates;
	return detail::toMatrix(detail::readMatrixMarketCoordinates(in, coordinates), coordinates, out);
}

/// Loads a .mtx (Matrix Market) or .smmdt (dense text) file, chosen by the extension. On failure the matrix is
/// left unchanged.
template<typename T>
MatrixLoadStatus loadMatrix(const std::string& path, CSRMatrix<T>& out) {
	detail::Coordinates<T> coordinates;
	return detail::toMatrix(detail::loadCoordinates(path, coordinates), coordinates, out);
}
template<typename T>
MatrixLoadStatus loadMatrix(const std::string& path, TripletMatrix<T>& out) {
	detail::Coordinates<T> coordinates;
	return detail::toMatrix(detail::loadCoordinates(path, coordinates), coordinates, out);
}

/// Loads a vector stored as a one-column (or one-row) matrix in either format, e.g. a Matrix Market
/// "array real general" file with size line "n 1".
template<typename T>
MatrixLoadStatus loadVector(const std::string& path, Vector<T>& out) {
	detail::Coordinates<T> coordinates;
	const MatrixLoadStatus status = detail::loadCoordinates(path, coordinates);
	if (status != MatrixLoadStatus::SUCCESS) {
		return status;
	}
	const bool column = coordinates.cols == 1;
	if (!column && coordinates.rows != 1) {
		return MatrixLoadStatus::NOT_A_VECTOR;
	}
	Vector<T> result(column ? coordinates.rows : coordinates.cols);
	for (std::size_t k = 0; k < coordinates.value.size(); ++k) {
		result[column ? coordinates.row[k] : coordinates.col[k]] += coordinates.value[k];
	}
	out = std::move(result);
	return MatrixLoadStatus::SUCCESS;
}

/// Writes "coordinate real general" Matrix Market text with enough digits to read back the exact values.
template<typename T>
bool writeMatrixMarket(std::ostream& out, const CSRMatrix<T>& matrix) {
	const detail::NumberFormat format(out, static_cast<const T*>(nullptr));
	out << "%%MatrixMarket matrix coordinate real general\n";
	out << matrix.getDenseRowCount() << ' ' << matrix.getDenseColCount() << ' ' << matrix.getNonZeroCount() << '\n';
	for (const auto& entry : matrix) {
		out << entry.getRow() + 1 << ' ' << entry.getCol() + 1 << ' ' << entry.getValue() << '\n';
	}
	return static_cast<bool>(out);
}

/// Writes a .mtx file; returns false when it cannot be written.
template<typename T>
bool saveMatrixMarket(const std::string& path, const CSRMatrix<T>& matrix) {
	std::ofstream file(path, std::ios::binary);
	return file && writeMatrixMarket(file, matrix) && file.flush();
}
template<typename T>
bool saveMatrixMarket(const std::string& path, const TripletMatrix<T>& matrix) {
	return saveMatrixMarket(path, CSRMatrix<T>(matrix));
}

/// Writes a vector as a Matrix Market "array real general" file with n rows and one column.
template<typename T>
bool saveVector(const std::string& path, const T* values, int size) {
	std::ofstream file(path, std::ios::binary);
	if (!file) {
		return false;
	}
	const detail::NumberFormat format(file, values);
	file << "%%MatrixMarket matrix array real general\n" << size << " 1\n";
	for (int i = 0; i < size; ++i) {
		file << values[i] << '\n';
	}
	return static_cast<bool>(file.flush());
}
template<typename T>
bool saveVector(const std::string& path, const Vector<T>& values) {
	return saveVector(path, values.data(), values.size());
}

/// Writes the dense text format: "rows cols" then {{a, b, ...}, {...}} with every element, zeros included.
template<typename T>
bool writeDenseText(std::ostream& out, const CSRMatrix<T>& matrix) {
	const detail::NumberFormat format(out, static_cast<const T*>(nullptr));
	const int rows = matrix.getDenseRowCount();
	const int cols = matrix.getDenseColCount();
	std::vector<T> row(static_cast<std::size_t>(cols));
	out << rows << ' ' << cols << "\n{";
	for (int i = 0; i < rows; ++i) {
		std::fill(row.begin(), row.end(), T(0));
		for (auto it = matrix.rowBegin(i); it != matrix.rowEnd(i); ++it) {
			row[static_cast<std::size_t>(it->getCol())] = it->getValue();
		}
		out << (i > 0 ? ",\n {" : "{");
		for (int j = 0; j < cols; ++j) {
			out << (j > 0 ? ", " : "") << row[static_cast<std::size_t>(j)];
		}
		out << '}';
	}
	out << "}\n";
	return static_cast<bool>(out);
}

template<typename T>
bool saveDenseText(const std::string& path, const CSRMatrix<T>& matrix) {
	std::ofstream file(path, std::ios::binary);
	return file && writeDenseText(file, matrix) && file.flush();
}
template<typename T>
bool saveDenseText(const std::string& path, const TripletMatrix<T>& matrix) {
	return saveDenseText(path, CSRMatrix<T>(matrix));
}

} // namespace SMM
