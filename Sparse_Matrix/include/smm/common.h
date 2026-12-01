// Shared pieces of the library: result codes, the dense Vector type and the (optionally parallel)
// loops every other header is built on.
#pragma once

#include <algorithm>
#include <cmath>
#include <cstddef>
#include <functional>
#include <initializer_list>
#include <type_traits>
#include <vector>

#ifdef SMM_MULTITHREADING
#include <tbb/blocked_range.h>
#include <tbb/parallel_for.h>
#include <tbb/parallel_reduce.h>
#endif

namespace SMM {

/// Outcome of an iterative solve. Only SUCCESS means that x holds a solution.
enum class SolverStatus {
	SUCCESS,                ///< ||b - A x||_2 <= eps, confirmed with an explicitly computed residual
	MAX_ITERATIONS_REACHED, ///< the iteration limit was reached while ||b - A x||_2 > eps
	DIVERGED,               ///< breakdown (a zero denominator), an indefinite matrix in CG, or a NaN/inf residual
	PRECONDITIONER_FAILED,  ///< the preconditioner is not set up (init() failed or was not called)
	INVALID_ARGUMENT        ///< the matrix is not square, or eps is negative or NaN
};

inline const char* toString(SolverStatus status) {
	switch (status) {
	case SolverStatus::SUCCESS: return "SUCCESS";
	case SolverStatus::MAX_ITERATIONS_REACHED: return "MAX_ITERATIONS_REACHED";
	case SolverStatus::DIVERGED: return "DIVERGED";
	case SolverStatus::PRECONDITIONER_FAILED: return "PRECONDITIONER_FAILED";
	case SolverStatus::INVALID_ARGUMENT: return "INVALID_ARGUMENT";
	}
	return "UNKNOWN";
}

/// Optional statistics a solver fills in when it is given a pointer to one.
struct SolverInfo {
	int iterations = 0;        ///< completed iterations (one or two products with A each, see README)
	double residualNorm = 0.0; ///< ||r||_2 of the last residual the solver looked at
};

/// Wrapping a parameter type in NonDeduced<T> stops template argument deduction through it, so the
/// scalar type of a solver call is taken from the matrix alone. That lets SMM::Vector<T> (which converts
/// to T*) and plain arrays be passed interchangeably, and eps be written as a double literal for float.
template<typename T>
struct NonDeducedHelper {
	using type = T;
};
template<typename T>
using NonDeduced = typename NonDeducedHelper<T>::type;

/// A minimal owning dense vector. It converts implicitly to T*, so it can be passed wherever the
/// library expects a raw array.
template<typename T>
class Vector {
public:
	Vector() = default;
	explicit Vector(int size, T value = T(0)) : elements(static_cast<std::size_t>(size), value) {}
	Vector(std::initializer_list<T> values) : elements(values) {}

	int size() const { return static_cast<int>(elements.size()); }
	void resize(int size, T value = T(0)) { elements.resize(static_cast<std::size_t>(size), value); }

	T* data() { return elements.data(); }
	const T* data() const { return elements.data(); }
	operator T*() { return elements.data(); }
	operator const T*() const { return elements.data(); }

	T& operator[](int i) { return elements[static_cast<std::size_t>(i)]; }
	const T& operator[](int i) const { return elements[static_cast<std::size_t>(i)]; }

	T* begin() { return elements.data(); }
	T* end() { return elements.data() + elements.size(); }
	const T* begin() const { return elements.data(); }
	const T* end() const { return elements.data() + elements.size(); }

private:
	std::vector<T> elements;
};

namespace detail {

/// Scalar type used for sums: float data is accumulated in double, wider types in themselves.
template<typename T>
using Accumulator = std::conditional_t<(sizeof(T) < sizeof(double)), double, T>;

/// Loops shorter than this run on the calling thread; longer ones are split into chunks of this size.
constexpr int parallelChunk = 4096;

/// Calls body(begin, end) on disjoint index ranges covering [0, count).
template<typename Body>
void forRanges(int count, const Body& body) {
#ifdef SMM_MULTITHREADING
	if (count > parallelChunk) {
		tbb::parallel_for(tbb::blocked_range<int>(0, count, parallelChunk),
			[&body](const tbb::blocked_range<int>& range) { body(range.begin(), range.end()); });
		return;
	}
#endif
	body(0, count);
}

/// Sum of term(i) for i in [0, count). With TBB the split into chunks and the order in which partial
/// sums are combined do not depend on scheduling, so the result is the same on every run.
template<typename T, typename Term>
Accumulator<T> sum(int count, const Term& term) {
	using Acc = Accumulator<T>;
#ifdef SMM_MULTITHREADING
	if (count > parallelChunk) {
		return tbb::parallel_deterministic_reduce(
			tbb::blocked_range<int>(0, count, parallelChunk), Acc(0),
			[&term](const tbb::blocked_range<int>& range, Acc partial) {
				for (int i = range.begin(); i != range.end(); ++i) {
					partial += term(i);
				}
				return partial;
			},
			std::plus<Acc>());
	}
#endif
	Acc total(0);
	for (int i = 0; i < count; ++i) {
		total += term(i);
	}
	return total;
}

template<typename T>
Accumulator<T> dot(int n, const T* a, const T* b) {
	return sum<T>(n, [a, b](int i) { return Accumulator<T>(a[i]) * Accumulator<T>(b[i]); });
}

template<typename T>
double norm2(int n, const T* a) {
	return std::sqrt(static_cast<double>(dot(n, a, a)));
}

} // namespace detail
} // namespace SMM
