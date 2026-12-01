# Sparse Matrix

Header only, C++17 library for solving systems of linear equations with sparse matrices. Provides [iterative methods](#iterative-methods) for solving systems of linear equations. Matrices can be represented in [triplet/coordinate format](https://en.wikipedia.org/wiki/Sparse_matrix#Coordinate_list_(COO)) and [compressed sparse row format](https://en.wikipedia.org/wiki/Sparse_matrix#Compressed_sparse_row_(CSR,_CRS_or_Yale_format)).
There is support for [preconditioned iterations](#preconditioners) for some of the implemented methods. Methods can be [run in parallel](#parallel-implementation). Limited support for loading [Matrix Market](#matrix-market-files) files is provided.

> **Origin and licence.** This library is [vasil-pashov/sparse_matrix_math](https://github.com/vasil-pashov/sparse_matrix_math)
> by Vasil Pashov (commit `4961f95`, August 2022). It is licensed under the GNU Affero General Public License
> v3.0 ([`LICENSE`](LICENSE)), which applies to this directory and takes precedence over the repository's root
> licence.

## Quick start

Everything is in [`include/sparse_matrix_math.h`](include/sparse_matrix_math.h), namespace `SMM`. Build a matrix in
triplet form, convert it to CSR and call a solver:

```cpp
#include "sparse_matrix_math.h"
#include <cstdio>

int main() {
	// 3x3 symmetric positive definite matrix
	SMM::TripletMatrix<double> triplet(3, 3);
	triplet.addEntry(0, 0, 4.0); triplet.addEntry(0, 1, 1.0);
	triplet.addEntry(1, 0, 1.0); triplet.addEntry(1, 1, 4.0); triplet.addEntry(1, 2, 1.0);
	triplet.addEntry(2, 1, 1.0); triplet.addEntry(2, 2, 4.0);
	const SMM::CSRMatrix<double> m(triplet);

	SMM::Vector<double> b({5.0, 6.0, 5.0}); // right hand side; the solution is [1, 1, 1]
	SMM::Vector<double> x(3, 0.0);          // initial guess, overwritten with the result
	const int maxIterations = -1;           // -1: as many iterations as the matrix has rows
	const double eps = 1e-10;               // stop once the L2 norm of b - m.x is at most eps

	// The scalar type is given explicitly because it cannot be deduced through SMM::Vector's
	// conversion to a pointer. With plain arrays (double b[3]) it can be omitted.
	const SMM::SolverStatus status = SMM::ConjugateGradient<double>(m, b, x, x, maxIterations, eps);
	std::printf("status %d, x = [%g %g %g]\n", static_cast<int>(status), x[0], x[1], x[2]);
	return status == SMM::SolverStatus::SUCCESS ? 0 : 1;
}
```

Compile it with `g++ -std=c++17 -I include example.cpp`. Add `-DSMM_MULTITHREADING -ltbb` to use the
[parallel implementation](#parallel-implementation).

## Iterative Methods

The methods are Krylov iterative methods derived from the BiConjugate Gradient method. In exact arithmetic,
Conjugate Gradient converges for every symmetric positive (or negative) definite matrix in no more than `n` steps,
where `n` is the size of the matrix; in floating point it may need more, so `maxIterations` can be larger than `n`.
For indefinite and non-symmetric matrices the BiCG family can break down; there is no Krylov method which is proven
to converge for a general indefinite matrix. When a method breaks down, restart it with a different initial guess or
use a preconditioner.

| Function | Matrix | Signature |
| --- | --- | --- |
| `ConjugateGradient` | symmetric positive definite | `(a, b, x0, x, maxIterations, eps)`, optional IC0 preconditioner as the last argument |
| `BiCGSymmetric` | symmetric | `(a, b, x, maxIterations, eps)` |
| `ConjugateGradientSquared` | general | `(a, b, x, maxIterations, eps)` |
| `BiCGStab` | general | `(a, b, x, maxIterations, eps)`, optional preconditioner as the last argument |

`a` is a `CSRMatrix<T>`, `b` the right hand side and `x` the initial guess, which is overwritten with the result
(`ConjugateGradient` takes the initial guess `x0` and the output `x` separately; they may be the same array). All
arrays have `a.getDenseRowCount()` elements and are allocated by the caller. `maxIterations = -1` (or any negative
value) means "as many iterations as the matrix has rows". `eps` bounds the L2 norm of the residual `b - a.x`.

Every solver returns an `SMM::SolverStatus`:

| Status | Meaning |
| --- | --- |
| `SUCCESS` | the L2 norm of the residual dropped to `eps` or below |
| `DIVERGED` | the method broke down (a division by zero) or the residual became NaN or infinite |
| `MAX_ITERATIONS_REACHED` | `maxIterations` iterations were done and the residual is still above `eps` |
| `PRECONDITIONER_FAILED` | the preconditioner could not be applied (for example, a zero on the main diagonal for SGS) |

Only `SUCCESS` means that `x` holds a solution.

The example below solves the same system with each method:

```cpp
#include "sparse_matrix_math.h"
#include <algorithm>
#include <cstdio>

int main() {
	SMM::TripletMatrix<double> triplet(3, 3);
	triplet.addEntry(0, 0, 4.0); triplet.addEntry(0, 1, 1.0);
	triplet.addEntry(1, 0, 1.0); triplet.addEntry(1, 1, 4.0); triplet.addEntry(1, 2, 1.0);
	triplet.addEntry(2, 1, 1.0); triplet.addEntry(2, 2, 4.0);
	const SMM::CSRMatrix<double> m(triplet);
	double b[3] = {5.0, 6.0, 5.0};
	const double x0[3] = {0.0, 0.0, 0.0};
	double x[3];

	// Conjugate Gradient: symmetric positive definite matrices
	SMM::SolverStatus cg = SMM::ConjugateGradient(m, b, x0, x, -1, 1e-10);

	// BiConjugate Gradient for symmetric matrices. For a SPD matrix it gives the same result as CG.
	std::fill_n(x, 3, 0.0);
	SMM::SolverStatus bicg = SMM::BiCGSymmetric(m, b, x, -1, 1e-10);

	// Conjugate Gradient Squared: transpose free, for general matrices. Usually converges about twice as fast
	// as BiCG, but squaring the residual polynomial makes it more sensitive to rounding errors.
	std::fill_n(x, 3, 0.0);
	SMM::SolverStatus cgs = SMM::ConjugateGradientSquared(m, b, x, -1, 1e-10);

	// BiConjugate Gradient Stabilized: transpose free, for general matrices, with smoother convergence than CGS
	std::fill_n(x, 3, 0.0);
	SMM::SolverStatus bicgstab = SMM::BiCGStab(m, b, x, -1, 1e-10);

	std::printf("CG %d, BiCGSymmetric %d, CGS %d, BiCGStab %d\n", static_cast<int>(cg), static_cast<int>(bicg),
		static_cast<int>(cgs), static_cast<int>(bicgstab));
	const bool ok = cg == SMM::SolverStatus::SUCCESS && bicg == SMM::SolverStatus::SUCCESS &&
		cgs == SMM::SolverStatus::SUCCESS && bicgstab == SMM::SolverStatus::SUCCESS;
	return ok ? 0 : 1;
}
```

## Preconditioners

Two preconditioners are implemented:

* **Symmetric Gauss-Seidel** (`SolverPreconditioner::SYMMETRIC_GAUS_SEIDEL`, used with `BiCGStab`). It takes the form
  `M = (D + L)inv(D)(D + U)`, where `D`, `L` and `U` are the diagonal, strictly lower and strictly upper triangular
  parts of the matrix. Applying it is a forward solve with `D + L` followed by a backward solve with `I + inv(D)U`;
  it needs no setup and no extra memory. Every row must have a non zero diagonal entry, otherwise `BiCGStab`
  returns `PRECONDITIONER_FAILED`. `BiCGStab` applies the preconditioner from the left, so `eps` then bounds the
  norm of the preconditioned residual `inv(M)(b - a.x)`.
* **Incomplete Cholesky with zero fill-in** (`CSRMatrix<T>::IC0Preconditioner`, used with `ConjugateGradient`).
  Only for symmetric positive definite matrices: `init()` computes the factorisation and returns non zero when the
  matrix is not positive definite. `eps` bounds the unpreconditioned residual.

`CSRMatrix<T>::ILU0Preconditioner` is declared in the header but not finished (it has no `apply`); do not use it.

```cpp
#include "sparse_matrix_math.h"
#include <cstdio>

int main() {
	SMM::TripletMatrix<double> triplet(3, 3);
	triplet.addEntry(0, 0, 4.0); triplet.addEntry(0, 1, 1.0);
	triplet.addEntry(1, 0, 1.0); triplet.addEntry(1, 1, 4.0); triplet.addEntry(1, 2, 1.0);
	triplet.addEntry(2, 1, 1.0); triplet.addEntry(2, 2, 4.0);
	const SMM::CSRMatrix<double> m(triplet);
	double b[3] = {5.0, 6.0, 5.0};
	double x[3] = {0.0, 0.0, 0.0};

	// Symmetric Gauss-Seidel with BiCGStab. The preconditioner type is a template parameter.
	const auto sgs = m.getPreconditioner<SMM::SolverPreconditioner::SYMMETRIC_GAUS_SEIDEL>();
	const SMM::SolverStatus withSGS = SMM::BiCGStab(m, b, x, -1, 1e-10, sgs);

	// Incomplete Cholesky with Conjugate Gradient
	SMM::CSRMatrix<double>::IC0Preconditioner ic0(m);
	if (ic0.init() != 0) {
		std::puts("the matrix is not positive definite");
		return 1;
	}
	const double x0[3] = {0.0, 0.0, 0.0};
	const SMM::SolverStatus withIC0 = SMM::ConjugateGradient(m, b, x0, x, -1, 1e-10, ic0);

	std::printf("BiCGStab + SGS %d, CG + IC0 %d\n", static_cast<int>(withSGS), static_cast<int>(withIC0));
	return withSGS == SMM::SolverStatus::SUCCESS && withIC0 == SMM::SolverStatus::SUCCESS ? 0 : 1;
}
```

## Matrix Market files

`SMM::loadMatrix(path, matrix)` fills a `TripletMatrix<T>` or `CSRMatrix<T>` from a file and returns an
`SMM::MatrixLoadStatus`. Two formats are recognised by the file extension:

* `.mtx` [Matrix Market](https://math.nist.gov/MatrixMarket/formats.html) files with the header
  `%%MatrixMarket matrix coordinate real symmetric` (or `integer` instead of `real`). Only symmetric matrices are
  supported: each off-diagonal entry is stored in both triangles. `general`, `pattern`, `complex` and array files
  are rejected with a `PARSE_ERROR_MMX_FILE_*` status.
* `.smmdt`, a dense text format: `rows cols` followed by `{{a, b, ...}, {...}}`.

The test matrices in [`test/assets`](test/assets) come from the SuiteSparse Matrix Collection.

```cpp
#include "sparse_matrix_math.h"
#include <cstdio>

int main() {
	// Run from the Sparse_Matrix directory
	SMM::CSRMatrix<double> m;
	const SMM::MatrixLoadStatus status = SMM::loadMatrix("test/assets/mesh1e1_structural_48_48_177.mtx", m);
	if (status != SMM::MatrixLoadStatus::SUCCESS) {
		std::printf("could not load the matrix (status %d)\n", static_cast<int>(status));
		return 1;
	}
	std::printf("%d x %d, %d non zeros\n", m.getDenseRowCount(), m.getDenseColCount(), m.getNonZeroCount());
	return 0;
}
```

## Parallel Implementation

With `SMM_MULTITHREADING` defined, matrix-vector products, dot products and the vector updates of CG,
BiCGSymmetric and CGS run with [oneTBB](https://github.com/oneapi-src/oneTBB) `parallel_for` and
`parallel_deterministic_reduce`, so results are reproducible from run to run. The CMake target defines it and links
`TBB::tbb` when `SMM_WITH_MULTITHREADING` is `ON` (the default). Without CMake, compile with `-DSMM_MULTITHREADING`
and link `-ltbb`. No benchmarks are included; for small matrices the threading overhead can outweigh the gain.

## Dependencies

* [oneTBB](https://github.com/oneapi-src/oneTBB) 2021.5 or newer, only with `SMM_WITH_MULTITHREADING=ON`
  (`apt install libtbb-dev`).
* [doctest](https://github.com/doctest/doctest) 2.4.8 or newer, only for the tests (`apt install doctest-dev`).

CMake first looks for each dependency with `find_package`. If it is not found, the source is downloaded at configure
time with `FetchContent` and added as a subdirectory. Installing the dependencies and passing `CMAKE_PREFIX_PATH`
is recommended: TBB added as a subdirectory always generates its own install target
([oneTBB#800](https://github.com/oneapi-src/oneTBB/pull/800)), which interferes with this project's install step.

## Build and Run Tests

```sh
cmake -S . -B build -DCMAKE_BUILD_TYPE=Release -DSMM_WITH_TESTS=ON
cmake --build build
ctest --test-dir build
```

The tests cover the matrix classes, every solver on the SuiteSparse matrices in `test/assets`, every
`SolverStatus` value, installing the package and using it with `find_package`, and compiling and running each C++
example in this README.

## Install

From this directory (or from a clone of the upstream repository, `git clone https://github.com/vasil-pashov/sparse_matrix_math.git`):

```sh
cmake -S . -B build-install -DCMAKE_BUILD_TYPE=Release -DSMM_WITH_INSTALL=ON
sudo cmake --install build-install
```

This installs `sparse_matrix_math.h` into `include/` and `sparse_matrix_mathConfig.cmake`,
`sparse_matrix_mathConfigVersion.cmake` and `sparse_matrix_mathTargets.cmake` into `lib/cmake/sparse_matrix_math/`
under `CMAKE_INSTALL_PREFIX` (default `/usr/local`; pass `--prefix DIR` to `cmake --install` to change it, and
`CMAKE_INSTALL_INCLUDEDIR` / `CMAKE_INSTALL_LIBDIR` for a non-standard layout). Another CMake project then uses it
with:

```cmake
find_package(sparse_matrix_math CONFIG REQUIRED)
target_link_libraries(my_app PRIVATE sparse_matrix_math::sparse_matrix_math)
```

When the library was installed with `SMM_WITH_MULTITHREADING=ON`, the package finds TBB itself.

### CMake Options

* `SMM_WITH_MULTITHREADING` - Enables multithreading for the library. This will create dependency on the TBB library. Default `ON`.
* `SMM_WITH_TESTS` - If set this will build the tests project. Default `OFF`.
* `SMM_WITH_INSTALL` - If this is set to true an install target will be generated. Default `OFF`.
