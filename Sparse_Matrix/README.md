# Sparse Matrix Math

A header-only C++17 library for large sparse linear systems $A x = b$. It stores matrices in coordinate
(triplet) and compressed sparse row (CSR) form, reads and writes Matrix Market files, and solves with five
Krylov subspace methods (Conjugate Gradient, BiCG for symmetric matrices, BiCG, CGS and BiCGStab) combined
with four preconditioners (Jacobi, symmetric Gauss-Seidel, incomplete Cholesky IC(0) and incomplete LU
ILU(0)). Products and vector updates can run in parallel with oneTBB. Everything lives in namespace `SMM`
and is included with one header, [`include/sparse_matrix_math.h`](include/sparse_matrix_math.h).

- [Quick start](#quick-start)
- [Storage formats](#storage-formats)
- [Krylov solvers](#krylov-solvers)
- [Preconditioners](#preconditioners)
- [Matrix Market and dense text files](#matrix-market-and-dense-text-files)
- [The solve_mtx program](#the-solve_mtx-program)
- [Parallel execution](#parallel-execution)
- [Build, test and install](#build-test-and-install)
- [Notes and limits](#notes-and-limits)

## Quick start

The boundary value problem $-u'' = 1$ on $(0, 1)$ with $u(0) = u(1) = 0$, discretised with central
differences on $n$ interior points $x_i = i h$, $h = 1/(n+1)$, gives the tridiagonal system
$-u_{i-1} + 2u_i - u_{i+1} = h^2$. The exact solution $u(x) = x(1-x)/2$ is a quadratic, for which the
difference quotient is exact, so the discrete solution matches it at every node:

```cpp
#include "sparse_matrix_math.h"

#include <cmath>
#include <cstdio>

int main() {
	const int n = 9;
	const double h = 1.0 / (n + 1);
	// Assemble entry by entry in coordinate form, then convert to CSR for the computation
	SMM::TripletMatrix<double> triplet(n, n);
	for (int i = 0; i < n; ++i) {
		triplet.addEntry(i, i, 2.0);
		if (i > 0) {
			triplet.addEntry(i, i - 1, -1.0);
		}
		if (i + 1 < n) {
			triplet.addEntry(i, i + 1, -1.0);
		}
	}
	const SMM::CSRMatrix<double> a(triplet);
	const SMM::Vector<double> b(n, h * h);
	SMM::Vector<double> u(n); // the initial guess (zero) is overwritten with the solution

	// Arguments: matrix, right-hand side, initial guess, result, iteration limit (-1: n), tolerance on ||b - Au||
	const SMM::SolverStatus status = SMM::ConjugateGradient(a, b, u, u, -1, 1e-12);
	std::printf("%s\n", SMM::toString(status));
	double worst = 0;
	for (int i = 0; i < n; ++i) {
		const double x = (i + 1) * h;
		const double exact = x * (1 - x) / 2;
		std::printf("u(%.1f) = %.6f   exact %.6f\n", x, u[i], exact);
		worst = std::fmax(worst, std::fabs(u[i] - exact));
	}
	return status == SMM::SolverStatus::SUCCESS && worst < 1e-10 ? 0 : 1;
}
```

Build it with `g++ -std=c++17 -I include example.cpp`, or link the CMake target
`sparse_matrix_math` (see [Build, test and install](#build-test-and-install)). Without CMake, add
`-DSMM_MULTITHREADING -ltbb` for the [parallel version](#parallel-execution).

## Storage formats

**Coordinate form.** `TripletMatrix<T>` keeps a list of entries $(i, j, a_{ij})$ and a hash index of the
positions. `addEntry(i, j, v)` adds $v$ to the entry at $(i, j)$, creating it if needed, which is exactly the
assembly step of finite element and finite difference codes; `updateEntry` overwrites a stored entry and
`getValue` reads one (zero when it is not stored).

**Compressed sparse row form.** `CSRMatrix<T>` stores an $m \times n$ matrix with $\mathrm{nnz}$ stored entries
in three arrays: `values` and `columnIndices` with $\mathrm{nnz}$ elements, ordered row by row with
increasing columns inside a row, and `rowOffsets` with $m + 1$ elements, where row $i$ occupies positions
$\mathrm{rowOffsets}[i] \le k < \mathrm{rowOffsets}[i+1]$. For example

$$
\begin{pmatrix} 4.5 & 0 & 3.2 & 0 \\ 3.1 & 2.9 & 0 & 0.9 \\ 0 & 1.7 & 3 & 0 \\ 3.5 & 0.4 & 0 & 1 \end{pmatrix}
\quad\to\quad
\begin{aligned}
\mathrm{values} &= (4.5, 3.2, 3.1, 2.9, 0.9, 1.7, 3, 3.5, 0.4, 1) \\
\mathrm{columnIndices} &= (0, 2, 0, 1, 3, 1, 2, 0, 1, 3) \\
\mathrm{rowOffsets} &= (0, 2, 5, 7, 10)
\end{aligned}
$$

The product $y = A x$ is then $y_i = \sum_{k=\mathrm{rowOffsets}[i]}^{\mathrm{rowOffsets}[i+1]-1}
\mathrm{values}[k]\, x_{\mathrm{columnIndices}[k]}$: $O(\mathrm{nnz})$ work, each stored value read once in
memory order, and the rows are independent of each other, which is what makes the product easy to run in parallel.

| `CSRMatrix<T>` member | Meaning |
| --- | --- |
| `CSRMatrix(triplet)`, `init(triplet)` | convert from coordinate form (repeated positions were already summed) |
| `initFromCoordinates(m, n, rows, cols, values)` | build from COO arrays; repeated positions are summed; returns non zero on invalid input |
| `initFromCompressedRows(m, n, offsets, cols, values)` | build from CSR arrays (rows may be unsorted); returns non zero on invalid input |
| `getDenseRowCount()`, `getDenseColCount()`, `getNonZeroCount()` | dimensions and number of stored entries |
| `getValue(i, j)`, `updateEntry(i, j, v)` | binary search inside row $i$; `updateEntry` returns `false` if $(i, j)$ is not stored (the pattern is fixed) |
| `rMult(x, y)`, `rMultAdd(c, x, y)`, `rMultSub(c, x, y)` | $y = Ax$, $y = c + Ax$, $y = c - Ax$ ($y$ may be the same array as $c$) |
| `rMultTranspose(x, y)` | $y = A^T x$ |
| `transpose()`, `*= s`, `inplaceAdd(B)`, `inplaceSubtract(B)` | $A^T$, $sA$, $A \pm B$ (the result stores the union of both patterns) |
| `begin()`, `end()`, `rowBegin(i)`, `rowEnd(i)` | iterators over stored entries (`getRow()`, `getCol()`, `getValue()`, `setValue()`) |
| `getRowOffsets()`, `getColumnIndices()`, `getValues()` | the raw arrays |

`SMM::Vector<T>` is a small owning array that converts to `T*`; every function that takes an array accepts
either a `Vector` or a plain pointer. `toLinearDenseRowMajor(matrix, out)` writes a dense copy.

## Krylov solvers

All solvers build their iterates in the Krylov subspace of the initial residual $r_0 = b - A x_0$,

$$
x_k \in x_0 + \mathcal{K}_k(A, r_0), \qquad \mathcal{K}_k(A, r_0) = \operatorname{span}\{r_0, A r_0, \dots, A^{k-1} r_0\},
$$

so the residual is a polynomial in $A$ applied to $r_0$: $r_k = p_k(A)\, r_0$ with $\deg p_k \le k$ and $p_k(0) = 1$.
The methods differ in which condition fixes $x_k$.

**Conjugate Gradient** (symmetric positive definite $A$) picks the $x_k$ that minimises the energy norm of the
error, $\lVert x_k - x^\ast \rVert_A = \sqrt{(x_k - x^\ast)^T A (x_k - x^\ast)}$, which yields the short recurrences
(with a preconditioner $M$, $z_k = M^{-1} r_k$; without one, $z_k = r_k$)

$$
\alpha_k = \frac{(r_k, z_k)}{(p_k, A p_k)}, \quad x_{k+1} = x_k + \alpha_k p_k, \quad r_{k+1} = r_k - \alpha_k A p_k, \quad
\beta_k = \frac{(r_{k+1}, z_{k+1})}{(r_k, z_k)}, \quad p_{k+1} = z_{k+1} + \beta_k p_k .
$$

The error contracts at least as fast as $\lVert e_k \rVert_A \le 2 \left(\frac{\sqrt\kappa - 1}{\sqrt\kappa + 1}\right)^k \lVert e_0 \rVert_A$,
where $\kappa$ is the condition number of $M^{-1}A$, and in exact arithmetic CG terminates after at most as many
steps as $A$ has distinct eigenvalues (a test checks this on a matrix with three). For a negative definite
matrix the same recurrences work, because CG on $A$ and on $-A$ produce the same iterates.

**BiCG** (general $A$) replaces the minimisation by the Petrov-Galerkin condition $r_k \perp \mathcal{K}_k(A^T, \tilde r_0)$
with the shadow residual $\tilde r_0 = r_0$. It runs a second, coupled sequence with $A^T$, so each step costs a
product with $A$ and one with $A^T$. Nothing is minimised, so the residual can oscillate, and the method breaks
down if $(\tilde r_k, r_k)$ or $(\tilde p_k, A p_k)$ vanishes.

**BiCGSymmetric** is BiCG for $A = A^T$: with $\tilde r_0 = r_0$ the shadow sequence coincides with the primary one,
so it needs one product per step and generates exactly the CG recurrences above.

**Conjugate Gradient Squared** (Sonneveld) avoids $A^T$ by building $r_k = \varphi_k(A)^2 r_0$, where $\varphi_k$ is
the BiCG residual polynomial. When BiCG converges, CGS often converges about twice as fast, but squaring also
squares every bump of $\varphi_k$, so its residual can be erratic.

**BiCGStab** (van der Vorst) uses $r_k = \psi_k(A)\, \varphi_k(A)\, r_0$ with $\psi_k(t) = \prod_{j<k} (1 - \omega_j t)$.
After the BiCG half step $s = r_k - \alpha_k A \hat p_k$, the factor $\omega_k = (t, s) / (t, t)$ with $t = A M^{-1} s$
minimises $\lVert s - \omega t \rVert_2$, which smooths the convergence.

| Function | Matrix | Work per iteration | Signature |
| --- | --- | --- | --- |
| `ConjugateGradient` | symmetric definite | $1\times A$ | `(a, b, x0, x, maxIterations, eps, [M], [info])` |
| `BiCGSymmetric` | symmetric | $1\times A$ | `(a, b, x, maxIterations, eps, [M], [info])` |
| `BiCG` | general | $1\times A$, $1\times A^T$ | `(a, b, x, maxIterations, eps, [M], [info])` |
| `ConjugateGradientSquared` | general | $2\times A$ | `(a, b, x, maxIterations, eps, [M], [info])` |
| `BiCGStab` | general | $2\times A$ | `(a, b, x, maxIterations, eps, [M], [info])` |

- `x` holds the initial guess and receives the result. `ConjugateGradient` takes the initial guess `x0` and the
  result `x` separately; they may be the same array.
- `maxIterations < 0` means "as many iterations as the matrix has rows"; larger values are honoured.
- `eps` bounds the Euclidean norm of the residual, $\lVert b - A x \rVert_2 \le \varepsilon$. It is an absolute
  bound; for a relative one pass `rtol * norm(b)`. The recursively updated residual drifts away from $b - Ax$ in
  floating point, so before reporting success a solver recomputes $b - Ax$ explicitly; if that misses the
  tolerance, the method restarts from the current $x$.
- Preconditioners are applied so that the monitored residual is the true one: from the right in BiCGStab and CGS
  ($A M^{-1} y = b$, $x = M^{-1} y$), in the symmetric form $(r, M^{-1} r)$ in the CG pair, and with $M^{-T}$ for
  the shadow sequence of BiCG.
- `ConjugateGradient` checks the signs of $(p_k, A p_k)$ and $(r_k, z_k)$: they stay constant for a definite
  $A$ and $M$, so a sign change proves indefiniteness and the solve stops with `DIVERGED`. `BiCGSymmetric` runs
  the same recurrences without this check, and often still converges on symmetric indefinite systems.
- An optional `SolverInfo*` receives `iterations` and the last `residualNorm`.

Every solver returns an `SMM::SolverStatus` (`SMM::toString` gives its name):

| Status | Meaning |
| --- | --- |
| `SUCCESS` | $\lVert b - Ax \rVert_2 \le \varepsilon$, confirmed with an explicitly computed residual |
| `MAX_ITERATIONS_REACHED` | the iteration limit was reached while the residual was still above $\varepsilon$ |
| `DIVERGED` | breakdown (a zero denominator), a sign change in `ConjugateGradient`, or a NaN or infinite residual |
| `PRECONDITIONER_FAILED` | the preconditioner is not set up: its `init()` failed or was never called |
| `INVALID_ARGUMENT` | the matrix is not square, or `eps` is negative or NaN |

Only `SUCCESS` means that `x` holds a solution. The example runs the three general-purpose methods on a
convection-diffusion problem, whose matrix is not symmetric:

```cpp
#include "sparse_matrix_math.h"

#include <cstdio>

int main() {
	// -u'' + c u' = 1 on (0, 1), u(0) = u(1) = 0, with upwind differences for the convection term
	const int n = 50;
	const double h = 1.0 / (n + 1);
	const double c = 40.0;
	SMM::TripletMatrix<double> triplet(n, n);
	for (int i = 0; i < n; ++i) {
		triplet.addEntry(i, i, 2.0 + c * h);
		if (i > 0) {
			triplet.addEntry(i, i - 1, -1.0 - c * h);
		}
		if (i + 1 < n) {
			triplet.addEntry(i, i + 1, -1.0);
		}
	}
	const SMM::CSRMatrix<double> a(triplet);
	const SMM::Vector<double> b(n, h * h);
	const double eps = 1e-12;
	const int maxIterations = 10 * n; // non-symmetric problems often need more than n iterations

	SMM::Vector<double> x1(n), x2(n), x3(n);
	SMM::SolverInfo bicg, cgs, bicgstab;
	const SMM::NoPreconditioner none;
	const SMM::SolverStatus s1 = SMM::BiCG(a, b, x1, maxIterations, eps, none, &bicg);
	const SMM::SolverStatus s2 = SMM::ConjugateGradientSquared(a, b, x2, maxIterations, eps, none, &cgs);
	const SMM::SolverStatus s3 = SMM::BiCGStab(a, b, x3, maxIterations, eps, none, &bicgstab);
	std::printf("BiCG      %s after %d iterations\n", SMM::toString(s1), bicg.iterations);
	std::printf("CGS       %s after %d iterations\n", SMM::toString(s2), cgs.iterations);
	std::printf("BiCGStab  %s after %d iterations\n", SMM::toString(s3), bicgstab.iterations);
	std::printf("u(0.5) = %.6f\n", x3[n / 2]);
	const bool ok = s1 == SMM::SolverStatus::SUCCESS && s2 == SMM::SolverStatus::SUCCESS &&
		s3 == SMM::SolverStatus::SUCCESS;
	return ok ? 0 : 1;
}
```

## Preconditioners

A preconditioner $M \approx A$ for which $M z = r$ is cheap to solve turns the system into one with the same
solution and a better clustered spectrum, $M^{-1} A$ or $A M^{-1}$. Write $A = L + D + U$ with $D$ the
diagonal and $L$, $U$ the strictly lower and upper triangles.

| Class | `SolverPreconditioner` | $M$ | Requirements |
| --- | --- | --- | --- |
| `NoPreconditioner` | `NONE` | $I$ | none (the default of every solver) |
| `JacobiPreconditioner<T>` | `JACOBI` | $D$ | stored, finite, non zero diagonal |
| `SymmetricGaussSeidelPreconditioner<T>` | `SYMMETRIC_GAUSS_SEIDEL` | $(D + L)\, D^{-1} (D + U)$ | stored, finite, non zero diagonal |
| `IC0Preconditioner<T>` | `IC0` | $\hat L \hat L^T$ | symmetric, positive pivots (e.g. SPD M-matrices and diagonally dominant SPD matrices) |
| `ILU0Preconditioner<T>` | `ILU0` | $\hat L \hat U$ | non zero pivots (e.g. diagonally dominant matrices and M-matrices) |

- **Jacobi** scales each equation by its diagonal entry. It does not change the iteration count when the
  diagonal is constant (as for the Poisson matrix), but helps badly scaled problems.
- **Symmetric Gauss-Seidel** is one forward Gauss-Seidel sweep followed by one backward sweep. Applying
  $M^{-1}$ means solving $(D + L) y = r$ by forward substitution, then $(D + U) z = D y$ by backward substitution.
  It needs no factorisation. For symmetric $A$ with a positive diagonal, $U = L^T$ and $M$ is symmetric positive
  definite, so it can be used with `ConjugateGradient`.
- **IC(0)**, the incomplete Cholesky factorisation with zero fill-in, keeps $\hat L$ on the sparsity pattern of
  the lower triangle of $A$ and requires $(\hat L \hat L^T)_{ij} = a_{ij}$ on that pattern:
  $$\hat l_{ik} = \frac{a_{ik} - \sum_{j<k} \hat l_{ij} \hat l_{kj}}{\hat l_{kk}}, \qquad
  \hat l_{ii} = \sqrt{a_{ii} - \sum_{j<i} \hat l_{ij}^2},$$
  where the sums only run over stored positions. `init()` returns 2 when a pivot under the square root is not
  positive: $A$ is not positive definite, or the incomplete factorisation broke down.
- **ILU(0)** keeps $\hat L$ (unit lower triangular) and $\hat U$ (upper triangular) on the pattern of $A$ with
  $(\hat L \hat U)_{ij} = a_{ij}$ there. It is Gaussian elimination in row order that drops every update falling
  outside the pattern. For a symmetric matrix it defines the same $M$ as IC(0).

For a tridiagonal matrix no fill-in occurs, so IC(0) and ILU(0) are the complete factorisations and every method
converges in one step; the tests check this. Each class has `init()` (returns 0 on success; 1 for a non square
matrix or a missing diagonal entry, 2 for an unusable pivot), `apply(in, out)` for $M^{-1}$ and
`applyTranspose(in, out)` for $M^{-T}$. `matrix.getPreconditioner<kind>()` returns one with `init()` already
called; when that failed, a solver given it returns `PRECONDITIONER_FAILED`. The factorisations copy what they
need, so the matrix may be destroyed after `init()`; the Jacobi and Gauss-Seidel classes keep a pointer to the
matrix (Gauss-Seidel reads it on every application). The classes are also reachable as
`CSRMatrix<T>::IC0Preconditioner`, `CSRMatrix<T>::SGSPreconditioner` and so on.

```cpp
#include "sparse_matrix_math.h"

#include <cstdio>

int main() {
	// 5-point Laplacian on a k x k grid: symmetric positive definite, condition number ~ 4k^2 / pi^2
	const int k = 30;
	const int n = k * k;
	SMM::TripletMatrix<double> triplet(n, n);
	for (int i = 0; i < k; ++i) {
		for (int j = 0; j < k; ++j) {
			const int row = i * k + j;
			triplet.addEntry(row, row, 4.0);
			if (j > 0) triplet.addEntry(row, row - 1, -1.0);
			if (j + 1 < k) triplet.addEntry(row, row + 1, -1.0);
			if (i > 0) triplet.addEntry(row, row - k, -1.0);
			if (i + 1 < k) triplet.addEntry(row, row + k, -1.0);
		}
	}
	const SMM::CSRMatrix<double> a(triplet);
	const SMM::Vector<double> b(n, 1.0);
	const double eps = 1e-8;

	// From the matrix, already set up ...
	const auto sgs = a.getPreconditioner<SMM::SolverPreconditioner::SYMMETRIC_GAUSS_SEIDEL>();
	// ... or constructed directly, where init() reports whether the factorisation exists
	SMM::IC0Preconditioner<double> ic0(a);
	if (ic0.init() != 0) {
		std::puts("the matrix is not positive definite");
		return 1;
	}

	SMM::SolverInfo plain, withSgs, withIc0;
	SMM::Vector<double> x1(n), x2(n), x3(n);
	const SMM::SolverStatus s1 = SMM::ConjugateGradient(a, b, x1, x1, -1, eps, SMM::NoPreconditioner{}, &plain);
	const SMM::SolverStatus s2 = SMM::ConjugateGradient(a, b, x2, x2, -1, eps, sgs, &withSgs);
	const SMM::SolverStatus s3 = SMM::ConjugateGradient(a, b, x3, x3, -1, eps, ic0, &withIc0);
	std::printf("CG         %d iterations\n", plain.iterations);
	std::printf("CG + SGS   %d iterations\n", withSgs.iterations);
	std::printf("CG + IC0   %d iterations\n", withIc0.iterations);
	const bool ok = s1 == SMM::SolverStatus::SUCCESS && s2 == SMM::SolverStatus::SUCCESS &&
		s3 == SMM::SolverStatus::SUCCESS && withIc0.iterations < plain.iterations;
	return ok ? 0 : 1;
}
```

## Matrix Market and dense text files

`SMM::loadMatrix(path, matrix)` fills a `CSRMatrix<T>` or `TripletMatrix<T>` and returns an
`SMM::MatrixLoadStatus`; the file type is chosen by the extension.

- **`.mtx`, [Matrix Market](https://math.nist.gov/MatrixMarket/formats.html).** The banner
  `%%MatrixMarket matrix <format> <field> <symmetry>` is followed by `%` comment lines, a size line and the data.
  Supported: `coordinate` (entries `row column value`, 1-based) and `array` (all values column by column); fields
  `real`, `double`, `integer` and `pattern` (every listed entry is 1); symmetries `general`, `symmetric` (one
  triangle is stored, the mirror image is added) and `skew-symmetric` ($a_{ji} = -a_{ij}$). Repeated coordinate
  entries are summed. `complex` and `hermitian` files return `PARSE_ERROR_MTX_UNSUPPORTED`; malformed files return
  `PARSE_ERROR_MTX_HEADER`, `PARSE_ERROR_MTX_SIZE` or `PARSE_ERROR_MTX_ENTRY`.
- **`.smmdt`, dense text.** `rows cols` followed by the rows in braces, `{{a, b}, {c, d}}`; written by
  `saveDenseText`.

`saveMatrixMarket(path, matrix)` writes `coordinate real general` with enough digits to read back the same
values bit for bit. `loadVector` and `saveVector` read and write a vector as a one-column matrix (Matrix Market
`array` format). `readMatrixMarket(stream, matrix)` and `writeMatrixMarket(stream, matrix)` work on streams.
A failed load leaves the matrix unchanged.

The directory [`data/`](data) has two example matrices, written by [`data/make_matrices.py`](data/make_matrices.py):
`poisson2d_20.mtx`, the 5-point Laplacian on a $20 \times 20$ grid (symmetric storage), and `convdiff2d_20.mtx`,
the upwind discretisation of $-\Delta u + 20 u_x + 10 u_y$ on the same grid (general storage, not symmetric).

```cpp
#include "sparse_matrix_math.h"

#include <cmath>
#include <cstdio>

int main() {
	// Run from the Sparse_Matrix directory
	SMM::CSRMatrix<double> a;
	const SMM::MatrixLoadStatus loaded = SMM::loadMatrix("data/convdiff2d_20.mtx", a);
	if (loaded != SMM::MatrixLoadStatus::SUCCESS) {
		std::printf("cannot load the matrix: %s\n", SMM::toString(loaded));
		return 1;
	}
	const int n = a.getDenseRowCount();
	std::printf("%d x %d, %d stored entries\n", n, a.getDenseColCount(), a.getNonZeroCount());

	// b = A * (1, ..., 1), so the exact solution is known
	const SMM::Vector<double> ones(n, 1.0);
	SMM::Vector<double> b(n);
	a.rMult(ones, b);

	SMM::ILU0Preconditioner<double> ilu0(a);
	if (ilu0.init() != 0) {
		std::puts("ILU(0) does not exist for this matrix");
		return 1;
	}
	SMM::Vector<double> x(n);
	SMM::SolverInfo info;
	const SMM::SolverStatus status = SMM::BiCGStab(a, b, x, -1, 1e-10, ilu0, &info);
	double error = 0;
	for (const double xi : x) {
		error = std::fmax(error, std::fabs(xi - 1.0));
	}
	std::printf("%s after %d iterations, max |x_i - 1| = %.1e\n", SMM::toString(status), info.iterations, error);
	return status == SMM::SolverStatus::SUCCESS ? 0 : 1;
}
```

## The solve_mtx program

[`examples/solve_mtx.cpp`](examples/solve_mtx.cpp) solves a system from the command line and reports the status,
iterations, residual and timing. It is built with `-DSMM_WITH_EXAMPLES=ON` (or with the tests).

```text
usage: solve_mtx MATRIX [options]
  --solver NAME    cg, bicgsym, bicg, cgs or bicgstab (default cg)
  --precond NAME   none, jacobi, sgs, ic0 or ilu0 (default none)
  --rhs FILE       right-hand side, a one-column .mtx file (default b = A*1, so x = 1)
  --x0 FILE        initial guess (default 0)
  --rtol R         stop when ||b - Ax|| <= R ||b|| (default 1e-10, or 1e-5 with --float)
  --atol EPS       stop when ||b - Ax|| <= EPS (replaces --rtol)
  --max-iter N     iteration limit; -1 means the number of rows (default -1)
  --out FILE       write x as a Matrix Market array file
  --float          solve in single precision
```

```text
$ build/examples/solve_mtx data/poisson2d_20.mtx --solver cg --precond ic0
matrix      data/poisson2d_20.mtx: 400 x 400, 1920 stored entries
solver      cg, preconditioner ic0 (setup 0.0164 ms)
tolerance   ||b - A x|| <= 9.38e-10 (rtol 1e-10)
status      SUCCESS after 23 iterations in 0.165 ms
residual    ||b - A x|| = 5.98e-10, relative 6.37e-11
error       max |x_i - 1| = 6.07e-11
```

The exit status is 0 for `SUCCESS`, 1 for any other solver status and 2 for usage or file errors. On this
matrix CG needs 41 iterations without a preconditioner (and with Jacobi, since the diagonal is constant), 27
with symmetric Gauss-Seidel and 23 with IC(0).

## Parallel execution

With `SMM_MULTITHREADING` defined (the CMake option `SMM_WITH_MULTITHREADING`, on by default), the matrix-vector
products, the dot products, the vector updates inside the solvers and the Jacobi preconditioner run on oneTBB
threads. Loops are split into chunks of 4096 rows; shorter loops stay on the calling thread. Dot products use
`tbb::parallel_deterministic_reduce`, whose split and combination order do not depend on scheduling, so a solve
gives bit-identical results from run to run (a test checks this). The triangular solves of the Gauss-Seidel,
IC(0) and ILU(0) preconditioners, the factorisations and $A^T x$ are sequential. No benchmarks are included; for
small matrices the threading overhead can outweigh the gain.

## Build, test and install

```sh
python3 -m venv .venv && .venv/bin/pip install -r tests/scipy/requirements.txt   # optional, for the SciPy comparison
cmake -S . -B build -DCMAKE_BUILD_TYPE=Release -DSMM_WITH_TESTS=ON -DPython3_EXECUTABLE=$PWD/.venv/bin/python3
cmake --build build -j
ctest --test-dir build --output-on-failure
```

| CMake option | Default | Effect |
| --- | --- | --- |
| `SMM_WITH_MULTITHREADING` | `ON` | define `SMM_MULTITHREADING` and link `TBB::tbb` |
| `SMM_WITH_TESTS` | `OFF` | build the tests and `solve_mtx` |
| `SMM_WITH_EXAMPLES` | `OFF` | build `solve_mtx` |
| `SMM_WITH_INSTALL` | `OFF` | generate the install target and the CMake package |
| `SMM_SCIPY_TESTS` | `AUTO` | `AUTO`: run the SciPy comparison when Python can import numpy and scipy; `ON`: require it; `OFF`: skip it |

Dependencies: a C++17 compiler and CMake 3.20 or newer; [oneTBB](https://github.com/uxlfoundation/oneTBB)
2021.5 or newer for the parallel build (`apt install libtbb-dev`; when it is missing, CMake fetches and builds
oneTBB v2023.2.0, except for an installable build); for the SciPy comparison, Python 3.12 or 3.13 with the pinned
packages in [`tests/scipy/requirements.txt`](tests/scipy/requirements.txt). The tests have no other dependency.

The tests (`ctest`):

- `test_matrices`, `test_matrix_io`: construction, iteration, products, arithmetic and file input/output against
  dense reference computations, every Matrix Market variant and error, exact round trips.
- `test_preconditioners`: $M^{-1}$ and $M^{-T}$ against dense solves with the explicit $M$; IC(0) and ILU(0)
  reproduce $A$ on its pattern and are exact without fill-in.
- `test_solvers` (and `test_solvers_sequential`, the same without TBB): every solver with every applicable
  preconditioner on SPD, negative definite, symmetric indefinite and non-symmetric systems in `float` and
  `double`, against Gaussian elimination in `long double`.
- `test_status`: every `SolverStatus`, iteration limits above $n$, finite termination after as many steps as
  distinct eigenvalues, one-step convergence with exact factorisations, breakdowns, NaN input.
- `test_parallel`: bit-identical results across repeated parallel solves.
- `solve_mtx_*`: the example program on the files in `data/`.
- `readme_examples`: every C++ block of this README compiles with `-Wall -Wextra -Wpedantic -Werror` and exits
  with 0.
- `installed_package_*`: install into a scratch prefix and build a separate project with `find_package`.
- `scipy_comparison` ([`tests/scipy/compare_with_scipy.py`](tests/scipy/compare_with_scipy.py)): Matrix Market
  files written by `scipy.io.mmwrite` read back exactly; $Ax$, $A^Tx$ and every preconditioner against SciPy; every
  solver and preconditioner pair against `scipy.sparse.linalg.spsolve` on eight systems; iteration counts against
  SciPy's own `cg`, `bicg`, `cgs` and `bicgstab` (identical for CG and BiCG).

To install the headers and the CMake package:

```sh
cmake -S . -B build-install -DCMAKE_BUILD_TYPE=Release -DSMM_WITH_INSTALL=ON
cmake --install build-install --prefix /usr/local
```

This installs `include/sparse_matrix_math.h`, `include/smm/*.h` and `sparse_matrix_mathConfig.cmake`,
`sparse_matrix_mathConfigVersion.cmake` and `sparse_matrix_mathTargets.cmake` into
`lib/cmake/sparse_matrix_math/`. Another project then uses

```cmake
find_package(sparse_matrix_math 2.0 CONFIG REQUIRED)
target_link_libraries(my_app PRIVATE sparse_matrix_math::sparse_matrix_math)
```

and gets C++17, the include path and, for a package installed with multithreading, `SMM_MULTITHREADING` and
oneTBB (found with `find_dependency`).

## Notes and limits

- Indices are `int`: up to $2^{31} - 1$ rows, columns and stored entries.
- IC(0) reads only the lower triangle and assumes $A$ is symmetric; it is not checked.
- Matrix Market numbers are parsed with `strtod`, which assumes the C locale's decimal point (the default unless
  the program calls `setlocale`).
- The enumerator `SolverPreconditioner::SYMMETRIC_GAUS_SEIDEL` is kept as a deprecated alias of
  `SYMMETRIC_GAUSS_SEIDEL` so that older code compiles.
