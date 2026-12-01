// Krylov subspace solvers for A x = b. Each one builds its iterate x_k in x_0 + K_k(A, r_0), where
// K_k(A, r_0) = span{r_0, A r_0, ..., A^(k-1) r_0}, but they pick x_k by different conditions:
//
//   ConjugateGradient  A symmetric definite: minimises ||x - x*||_A over the Krylov space
//   BiCGSymmetric      A symmetric: the same recurrences, without the definiteness checks
//   BiCG               general A: r_k orthogonal to K_k(A^T, r~_0); needs products with A^T
//   ConjugateGradientSquared  general A: BiCG's residual polynomial squared, no A^T
//   BiCGStab           general A: BiCG's polynomial times a local residual-minimising one, no A^T
//
// Shared conventions:
//   * eps bounds the Euclidean norm of the residual b - A x. A solver reports SUCCESS only after
//     recomputing b - A x explicitly; when the recursively updated residual claims convergence but
//     the explicit one does not agree, the method restarts from the current x.
//   * maxIterations < 0 means "as many iterations as the matrix has rows".
//   * A preconditioner never changes the residual the solvers monitor, which is always b - A x:
//     CGS and BiCGStab precondition from the right (A M^-1 y = b, x = M^-1 y), while the CG pair and
//     BiCG use z = M^-1 r (and M^-T for BiCG's shadow sequence) only to build search directions.
//   * An optional SolverInfo receives the iteration count and the last residual norm.
#pragma once

#include "common.h"
#include "csr_matrix.h"
#include "preconditioners.h"

#include <cmath>
#include <type_traits>
#include <vector>

namespace SMM {
namespace detail {

template<typename P>
constexpr bool isIdentity = std::is_same_v<P, NoPreconditioner>;

/// Records the outcome in the optional SolverInfo and returns the status.
struct Outcome {
	SolverInfo* info;
	SolverStatus operator()(SolverStatus status, int iterations, double residualNorm) const {
		if (info != nullptr) {
			info->iterations = iterations;
			info->residualNorm = residualNorm;
		}
		return status;
	}
};

template<typename T>
bool validArguments(const CSRMatrix<T>& a, T eps) {
	return a.getDenseRowCount() == a.getDenseColCount() && eps >= T(0); // also false for a NaN eps
}

inline int iterationLimit(int maxIterations, int n) {
	return maxIterations < 0 ? n : maxIterations;
}

/// out = M^-1 in. For the identity, the solvers pass out == in and nothing is done.
template<typename T, typename P>
bool precondition(const P& preconditioner, const T* in, T* out, int n) {
	if constexpr (isIdentity<P>) {
		if (in != out) {
			std::copy(in, in + n, out);
		}
		return true;
	} else {
		return preconditioner.apply(in, out) == 0;
	}
}

/// out = M^-T in.
template<typename T, typename P>
bool preconditionTransposed(const P& preconditioner, const T* in, T* out, int n) {
	if constexpr (isIdentity<P>) {
		if (in != out) {
			std::copy(in, in + n, out);
		}
		return true;
	} else {
		return preconditioner.applyTranspose(in, out) == 0;
	}
}

/// Calls f(i) for every i in [0, n), in parallel when multithreading is enabled.
template<typename F>
void each(int n, const F& f) {
	forRanges(n, [&f](int begin, int end) {
		for (int i = begin; i < end; ++i) {
			f(i);
		}
	});
}

inline int signOf(double value) {
	return value > 0 ? 1 : -1;
}

/// Preconditioned conjugate gradients. With checkDefinite, a change of sign of (p, A p) or (r, M^-1 r)
/// between iterations proves that A or M is indefinite, and the solve stops with DIVERGED.
template<typename T, typename P>
SolverStatus conjugateGradient(const CSRMatrix<T>& a, const T* b, T* x, int maxIterations, T eps, const P& preconditioner,
	SolverInfo* info, bool checkDefinite) {
	using Acc = Accumulator<T>;
	const Outcome done{info};
	const int n = a.getDenseRowCount();
	const int limit = iterationLimit(maxIterations, n);
	std::vector<T> r(static_cast<std::size_t>(n)), p(r.size()), q(r.size());
	std::vector<T> zStorage(isIdentity<P> ? 0 : r.size());
	T* z = isIdentity<P> ? r.data() : zStorage.data();

	a.rMultSub(b, x, r.data());
	double rNorm = norm2(n, r.data());
	bool trueResidual = true; // r holds b - A x computed explicitly (not by the recurrence)
	bool restart = true;      // the search direction must be rebuilt from r
	Acc rz(0);
	int curvatureSign = 0;
	int rzSign = 0;
	int iteration = 0;
	for (;;) {
		if (!std::isfinite(rNorm)) {
			return done(SolverStatus::DIVERGED, iteration, rNorm);
		}
		if (rNorm <= eps) {
			if (trueResidual) {
				return done(SolverStatus::SUCCESS, iteration, rNorm);
			}
			a.rMultSub(b, x, r.data());
			rNorm = norm2(n, r.data());
			trueResidual = true;
			restart = true;
			continue;
		}
		if (iteration >= limit) {
			return done(SolverStatus::MAX_ITERATIONS_REACHED, iteration, rNorm);
		}
		if (restart) {
			if (!precondition(preconditioner, r.data(), z, n)) {
				return done(SolverStatus::PRECONDITIONER_FAILED, iteration, rNorm);
			}
			rz = dot(n, r.data(), z);
			std::copy(z, z + n, p.begin());
			restart = false;
		}
		if (rz == Acc(0) || !std::isfinite(rz)) {
			return done(SolverStatus::DIVERGED, iteration, rNorm);
		}
		a.rMult(p.data(), q.data());
		const Acc curvature = dot(n, p.data(), q.data());
		if (curvature == Acc(0) || !std::isfinite(curvature)) {
			return done(SolverStatus::DIVERGED, iteration, rNorm);
		}
		if (checkDefinite) {
			if (curvatureSign == 0) {
				curvatureSign = signOf(curvature);
				rzSign = signOf(rz);
			} else if (signOf(curvature) != curvatureSign || signOf(rz) != rzSign) {
				return done(SolverStatus::DIVERGED, iteration, rNorm);
			}
		}
		const T alpha = static_cast<T>(rz / curvature);
		T* xs = x;
		T* rs = r.data();
		const T* ps = p.data();
		const T* qs = q.data();
		each(n, [=](int i) {
			xs[i] += alpha * ps[i];
			rs[i] -= alpha * qs[i];
		});
		++iteration;
		rNorm = norm2(n, r.data());
		trueResidual = false;
		if (!(rNorm > eps)) {
			continue; // converged or not finite: decided at the top of the loop
		}
		if (!precondition(preconditioner, r.data(), z, n)) {
			return done(SolverStatus::PRECONDITIONER_FAILED, iteration, rNorm);
		}
		const Acc rzNext = dot(n, r.data(), z);
		const T beta = static_cast<T>(rzNext / rz);
		rz = rzNext;
		T* pd = p.data();
		const T* zs = z;
		each(n, [=](int i) { pd[i] = zs[i] + beta * pd[i]; });
	}
}

/// BiCG with the shadow system A^T x~ = b~ started from r~_0 = r_0, preconditioned with M (and M^T for the
/// shadow sequence).
template<typename T, typename P>
SolverStatus biConjugateGradient(const CSRMatrix<T>& a, const T* b, T* x, int maxIterations, T eps, const P& preconditioner,
	SolverInfo* info) {
	using Acc = Accumulator<T>;
	const Outcome done{info};
	const int n = a.getDenseRowCount();
	const int limit = iterationLimit(maxIterations, n);
	const auto size = static_cast<std::size_t>(n);
	std::vector<T> r(size), shadow(size), p(size), shadowP(size), q(size), shadowQ(size);
	std::vector<T> zStorage(isIdentity<P> ? 0 : size), shadowZStorage(isIdentity<P> ? 0 : size);
	T* z = isIdentity<P> ? r.data() : zStorage.data();
	T* shadowZ = isIdentity<P> ? shadow.data() : shadowZStorage.data();

	a.rMultSub(b, x, r.data());
	double rNorm = norm2(n, r.data());
	bool trueResidual = true;
	bool restart = true;
	bool first = true;
	Acc rho(0);
	int iteration = 0;
	for (;;) {
		if (!std::isfinite(rNorm)) {
			return done(SolverStatus::DIVERGED, iteration, rNorm);
		}
		if (rNorm <= eps) {
			if (trueResidual) {
				return done(SolverStatus::SUCCESS, iteration, rNorm);
			}
			a.rMultSub(b, x, r.data());
			rNorm = norm2(n, r.data());
			trueResidual = true;
			restart = true;
			continue;
		}
		if (iteration >= limit) {
			return done(SolverStatus::MAX_ITERATIONS_REACHED, iteration, rNorm);
		}
		if (restart) {
			shadow = r;
			first = true;
			restart = false;
		}
		if (!precondition(preconditioner, r.data(), z, n) ||
			!preconditionTransposed(preconditioner, shadow.data(), shadowZ, n)) {
			return done(SolverStatus::PRECONDITIONER_FAILED, iteration, rNorm);
		}
		const Acc rhoNext = dot(n, z, shadow.data());
		if (rhoNext == Acc(0) || !std::isfinite(rhoNext)) {
			return done(SolverStatus::DIVERGED, iteration, rNorm);
		}
		if (first) {
			std::copy(z, z + n, p.begin());
			std::copy(shadowZ, shadowZ + n, shadowP.begin());
			first = false;
		} else {
			const T beta = static_cast<T>(rhoNext / rho);
			T* pd = p.data();
			T* spd = shadowP.data();
			const T* zs = z;
			const T* szs = shadowZ;
			each(n, [=](int i) {
				pd[i] = zs[i] + beta * pd[i];
				spd[i] = szs[i] + beta * spd[i];
			});
		}
		rho = rhoNext;
		a.rMult(p.data(), q.data());
		a.rMultTranspose(shadowP.data(), shadowQ.data());
		const Acc sigma = dot(n, shadowP.data(), q.data());
		if (sigma == Acc(0) || !std::isfinite(sigma)) {
			return done(SolverStatus::DIVERGED, iteration, rNorm);
		}
		const T alpha = static_cast<T>(rho / sigma);
		{
			T* xs = x;
			T* rs = r.data();
			T* ss = shadow.data();
			const T* ps = p.data();
			const T* qs = q.data();
			const T* sqs = shadowQ.data();
			each(n, [=](int i) {
				xs[i] += alpha * ps[i];
				rs[i] -= alpha * qs[i];
				ss[i] -= alpha * sqs[i];
			});
		}
		++iteration;
		rNorm = norm2(n, r.data());
		trueResidual = false;
	}
}

/// Conjugate Gradient Squared (Sonneveld): r_k = phi_k(A)^2 r_0 where phi_k is the BiCG residual polynomial.
template<typename T, typename P>
SolverStatus conjugateGradientSquared(const CSRMatrix<T>& a, const T* b, T* x, int maxIterations, T eps,
	const P& preconditioner, SolverInfo* info) {
	using Acc = Accumulator<T>;
	const Outcome done{info};
	const int n = a.getDenseRowCount();
	const int limit = iterationLimit(maxIterations, n);
	const auto size = static_cast<std::size_t>(n);
	std::vector<T> r(size), shadow(size), u(size), p(size), q(size), v(size), w(size), aw(size);
	std::vector<T> pHatStorage(isIdentity<P> ? 0 : size), wHatStorage(isIdentity<P> ? 0 : size);
	T* pHat = isIdentity<P> ? p.data() : pHatStorage.data();
	T* wHat = isIdentity<P> ? w.data() : wHatStorage.data();

	a.rMultSub(b, x, r.data());
	double rNorm = norm2(n, r.data());
	bool trueResidual = true;
	bool restart = true;
	bool first = true;
	Acc rho(0);
	int iteration = 0;
	for (;;) {
		if (!std::isfinite(rNorm)) {
			return done(SolverStatus::DIVERGED, iteration, rNorm);
		}
		if (rNorm <= eps) {
			if (trueResidual) {
				return done(SolverStatus::SUCCESS, iteration, rNorm);
			}
			a.rMultSub(b, x, r.data());
			rNorm = norm2(n, r.data());
			trueResidual = true;
			restart = true;
			continue;
		}
		if (iteration >= limit) {
			return done(SolverStatus::MAX_ITERATIONS_REACHED, iteration, rNorm);
		}
		if (restart) {
			shadow = r;
			first = true;
			restart = false;
		}
		const Acc rhoNext = dot(n, shadow.data(), r.data());
		if (rhoNext == Acc(0) || !std::isfinite(rhoNext)) {
			return done(SolverStatus::DIVERGED, iteration, rNorm);
		}
		if (first) {
			u = r;
			p = r;
			first = false;
		} else {
			const T beta = static_cast<T>(rhoNext / rho);
			T* us = u.data();
			T* ps = p.data();
			const T* rs = r.data();
			const T* qs = q.data();
			each(n, [=](int i) {
				us[i] = rs[i] + beta * qs[i];
				ps[i] = us[i] + beta * (qs[i] + beta * ps[i]);
			});
		}
		rho = rhoNext;
		if (!precondition(preconditioner, p.data(), pHat, n)) {
			return done(SolverStatus::PRECONDITIONER_FAILED, iteration, rNorm);
		}
		a.rMult(pHat, v.data());
		const Acc sigma = dot(n, shadow.data(), v.data());
		if (sigma == Acc(0) || !std::isfinite(sigma)) {
			return done(SolverStatus::DIVERGED, iteration, rNorm);
		}
		const T alpha = static_cast<T>(rho / sigma);
		{
			T* qs = q.data();
			T* ws = w.data();
			const T* us = u.data();
			const T* vs = v.data();
			each(n, [=](int i) {
				qs[i] = us[i] - alpha * vs[i];
				ws[i] = us[i] + qs[i];
			});
		}
		if (!precondition(preconditioner, w.data(), wHat, n)) {
			return done(SolverStatus::PRECONDITIONER_FAILED, iteration, rNorm);
		}
		a.rMult(wHat, aw.data());
		{
			T* xs = x;
			T* rs = r.data();
			const T* whs = wHat;
			const T* aws = aw.data();
			each(n, [=](int i) {
				xs[i] += alpha * whs[i];
				rs[i] -= alpha * aws[i];
			});
		}
		++iteration;
		rNorm = norm2(n, r.data());
		trueResidual = false;
	}
}

/// BiCGStab (van der Vorst): r_k = psi_k(A) phi_k(A) r_0 with psi_k(t) = prod (1 - omega_j t), each omega_j
/// minimising the residual norm of its half step.
template<typename T, typename P>
SolverStatus biCGStab(const CSRMatrix<T>& a, const T* b, T* x, int maxIterations, T eps, const P& preconditioner,
	SolverInfo* info) {
	using Acc = Accumulator<T>;
	const Outcome done{info};
	const int n = a.getDenseRowCount();
	const int limit = iterationLimit(maxIterations, n);
	const auto size = static_cast<std::size_t>(n);
	std::vector<T> r(size), shadow(size), p(size), v(size), s(size), t(size);
	std::vector<T> pHatStorage(isIdentity<P> ? 0 : size), sHatStorage(isIdentity<P> ? 0 : size);
	T* pHat = isIdentity<P> ? p.data() : pHatStorage.data();
	T* sHat = isIdentity<P> ? s.data() : sHatStorage.data();

	a.rMultSub(b, x, r.data());
	double rNorm = norm2(n, r.data());
	bool trueResidual = true;
	bool restart = true;
	bool first = true;
	Acc rho(0);
	Acc alpha(0);
	Acc omega(0);
	int iteration = 0;
	for (;;) {
		if (!std::isfinite(rNorm)) {
			return done(SolverStatus::DIVERGED, iteration, rNorm);
		}
		if (rNorm <= eps) {
			if (trueResidual) {
				return done(SolverStatus::SUCCESS, iteration, rNorm);
			}
			a.rMultSub(b, x, r.data());
			rNorm = norm2(n, r.data());
			trueResidual = true;
			restart = true;
			continue;
		}
		if (iteration >= limit) {
			return done(SolverStatus::MAX_ITERATIONS_REACHED, iteration, rNorm);
		}
		if (restart) {
			shadow = r;
			first = true;
			restart = false;
		}
		const Acc rhoNext = dot(n, shadow.data(), r.data());
		if (rhoNext == Acc(0) || !std::isfinite(rhoNext)) {
			return done(SolverStatus::DIVERGED, iteration, rNorm);
		}
		if (first) {
			p = r;
			first = false;
		} else {
			const T beta = static_cast<T>((rhoNext / rho) * (alpha / omega));
			const T omegaT = static_cast<T>(omega);
			T* ps = p.data();
			const T* rs = r.data();
			const T* vs = v.data();
			each(n, [=](int i) { ps[i] = rs[i] + beta * (ps[i] - omegaT * vs[i]); });
		}
		rho = rhoNext;
		if (!precondition(preconditioner, p.data(), pHat, n)) {
			return done(SolverStatus::PRECONDITIONER_FAILED, iteration, rNorm);
		}
		a.rMult(pHat, v.data());
		const Acc sigma = dot(n, shadow.data(), v.data());
		if (sigma == Acc(0) || !std::isfinite(sigma)) {
			return done(SolverStatus::DIVERGED, iteration, rNorm);
		}
		alpha = rho / sigma;
		const T alphaT = static_cast<T>(alpha);
		{
			T* ss = s.data();
			const T* rs = r.data();
			const T* vs = v.data();
			each(n, [=](int i) { ss[i] = rs[i] - alphaT * vs[i]; });
		}
		const double sNorm = norm2(n, s.data());
		if (!(sNorm > eps)) {
			// The half step already meets the tolerance (or the residual is not finite): stop here.
			T* xs = x;
			const T* phs = pHat;
			each(n, [=](int i) { xs[i] += alphaT * phs[i]; });
			r = s;
			++iteration;
			rNorm = sNorm;
			trueResidual = false;
			continue;
		}
		if (!precondition(preconditioner, s.data(), sHat, n)) {
			return done(SolverStatus::PRECONDITIONER_FAILED, iteration, rNorm);
		}
		a.rMult(sHat, t.data());
		const Acc tt = dot(n, t.data(), t.data());
		if (tt == Acc(0) || !std::isfinite(tt)) {
			return done(SolverStatus::DIVERGED, iteration, rNorm);
		}
		omega = dot(n, t.data(), s.data()) / tt;
		if (omega == Acc(0) || !std::isfinite(omega)) {
			return done(SolverStatus::DIVERGED, iteration, rNorm);
		}
		{
			const T omegaT = static_cast<T>(omega);
			T* xs = x;
			T* rs = r.data();
			const T* phs = pHat;
			const T* shs = sHat;
			const T* ss = s.data();
			const T* ts = t.data();
			each(n, [=](int i) {
				xs[i] += alphaT * phs[i] + omegaT * shs[i];
				rs[i] = ss[i] - omegaT * ts[i];
			});
		}
		++iteration;
		rNorm = norm2(n, r.data());
		trueResidual = false;
	}
}

} // namespace detail

/// Conjugate Gradient for symmetric positive (or negative) definite A, optionally with a symmetric definite
/// preconditioner (Jacobi with a positive diagonal, symmetric Gauss-Seidel, IC0). x0 is the initial guess and x
/// receives the result; they may be the same array.
template<typename T, typename Preconditioner = NoPreconditioner>
SolverStatus ConjugateGradient(const CSRMatrix<T>& a, const NonDeduced<T>* b, const NonDeduced<T>* x0, NonDeduced<T>* x,
	int maxIterations, NonDeduced<T> eps, const Preconditioner& preconditioner = Preconditioner(),
	SolverInfo* info = nullptr) {
	if (!detail::validArguments(a, eps)) {
		return detail::Outcome{info}(SolverStatus::INVALID_ARGUMENT, 0, 0.0);
	}
	if (x != x0) {
		std::copy(x0, x0 + a.getDenseRowCount(), x);
	}
	return detail::conjugateGradient(a, b, x, maxIterations, eps, preconditioner, info, true);
}

/// BiCG specialised to symmetric A: with A^T = A and r~_0 = r_0 the shadow sequences equal the primary ones, so
/// it needs one product per step and runs the CG recurrences, but it does not stop when the matrix turns out to
/// be indefinite. x holds the initial guess and receives the result.
template<typename T, typename Preconditioner = NoPreconditioner>
SolverStatus BiCGSymmetric(const CSRMatrix<T>& a, const NonDeduced<T>* b, NonDeduced<T>* x, int maxIterations,
	NonDeduced<T> eps, const Preconditioner& preconditioner = Preconditioner(), SolverInfo* info = nullptr) {
	if (!detail::validArguments(a, eps)) {
		return detail::Outcome{info}(SolverStatus::INVALID_ARGUMENT, 0, 0.0);
	}
	return detail::conjugateGradient(a, b, x, maxIterations, eps, preconditioner, info, false);
}

/// BiConjugate Gradient for general square A. Each step costs one product with A and one with A^T (and, with a
/// preconditioner, one apply and one applyTranspose). x holds the initial guess and receives the result.
template<typename T, typename Preconditioner = NoPreconditioner>
SolverStatus BiCG(const CSRMatrix<T>& a, const NonDeduced<T>* b, NonDeduced<T>* x, int maxIterations, NonDeduced<T> eps,
	const Preconditioner& preconditioner = Preconditioner(), SolverInfo* info = nullptr) {
	if (!detail::validArguments(a, eps)) {
		return detail::Outcome{info}(SolverStatus::INVALID_ARGUMENT, 0, 0.0);
	}
	return detail::biConjugateGradient(a, b, x, maxIterations, eps, preconditioner, info);
}

/// Conjugate Gradient Squared for general square A: two products with A per step, no A^T. Often converges in
/// about half as many steps as BiCG, but squaring the polynomial also squares its overshoots, so the residual
/// can be erratic. x holds the initial guess and receives the result.
template<typename T, typename Preconditioner = NoPreconditioner>
SolverStatus ConjugateGradientSquared(const CSRMatrix<T>& a, const NonDeduced<T>* b, NonDeduced<T>* x, int maxIterations,
	NonDeduced<T> eps, const Preconditioner& preconditioner = Preconditioner(), SolverInfo* info = nullptr) {
	if (!detail::validArguments(a, eps)) {
		return detail::Outcome{info}(SolverStatus::INVALID_ARGUMENT, 0, 0.0);
	}
	return detail::conjugateGradientSquared(a, b, x, maxIterations, eps, preconditioner, info);
}

/// BiCGStab for general square A: two products with A per step, no A^T, smoother convergence than CGS.
/// x holds the initial guess and receives the result.
template<typename T, typename Preconditioner = NoPreconditioner>
SolverStatus BiCGStab(const CSRMatrix<T>& a, const NonDeduced<T>* b, NonDeduced<T>* x, int maxIterations,
	NonDeduced<T> eps, const Preconditioner& preconditioner = Preconditioner(), SolverInfo* info = nullptr) {
	if (!detail::validArguments(a, eps)) {
		return detail::Outcome{info}(SolverStatus::INVALID_ARGUMENT, 0, 0.0);
	}
	return detail::biCGStab(a, b, x, maxIterations, eps, preconditioner, info);
}

} // namespace SMM
