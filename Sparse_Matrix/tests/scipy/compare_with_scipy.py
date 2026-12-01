#!/usr/bin/env python3
"""Compares Sparse Matrix Math with numpy and SciPy.

Run by ctest as the test "scipy_comparison". By hand, after building with -DSMM_WITH_TESTS=ON:

    python3 tests/scipy/compare_with_scipy.py --probe build/tests/smm_probe \
        --solve-mtx build/examples/solve_mtx --data data --work /tmp/smm_scipy

What is checked:
  1. Matrix Market input: files written by scipy.io.mmwrite in every supported variant (general,
     symmetric, skew-symmetric, integer, pattern, array) are read by the library and written back;
     scipy.io.mmread must see exactly the same matrix.
  2. The products A x and A^T x.
  3. Preconditioners: Jacobi and symmetric Gauss-Seidel against sparse solves with the matrix M they stand
     for; IC0 and ILU0 against their defining property (L L^T, or L U, equals A on the sparsity pattern of
     A) and against triangular solves with the factors.
  4. Every solver with its applicable preconditioners on symmetric positive definite, negative definite,
     symmetric indefinite and non-symmetric systems, against scipy.sparse.linalg.spsolve.
  5. The Krylov iterations themselves: SciPy's cg, bicg, cgs and bicgstab with the same tolerance (and the
     same IC0/ILU0 preconditioners) must need about as many iterations as the library.
"""
from __future__ import annotations

import argparse
import re
import subprocess
import sys
from pathlib import Path

import numpy as np
import scipy.io
import scipy.sparse as sp
import scipy.sparse.linalg as spla

RNG = np.random.default_rng(20261201)


class Report:
    def __init__(self) -> None:
        self.checks = 0
        self.failures = 0

    def check(self, ok: bool, what: str, detail: str = "") -> bool:
        self.checks += 1
        self.failures += 0 if ok else 1
        print(f"[{'ok' if ok else 'FAIL'}] {what}" + (f": {detail}" if detail else ""), flush=True)
        return ok


def run(*args) -> subprocess.CompletedProcess:
    return subprocess.run([str(a) for a in args], capture_output=True, text=True, check=False)


def mmread(path: Path):
    """scipy.io.mmread returning sparse arrays (the future default) where the installed SciPy supports it."""
    try:
        return scipy.io.mmread(path, spmatrix=False)
    except TypeError:
        return scipy.io.mmread(path)


def write_vector(path: Path, v: np.ndarray) -> None:
    scipy.io.mmwrite(path, np.asarray(v, dtype=float).reshape(-1, 1))


def read_vector(path: Path) -> np.ndarray:
    return np.asarray(mmread(path), dtype=float).ravel()


def read_matrix(path: Path) -> sp.csr_matrix:
    return sp.csr_matrix(mmread(path))


def relative(difference, reference) -> float:
    scale = np.linalg.norm(reference)
    return float(np.linalg.norm(difference) / (scale if scale > 0 else 1.0))


def pattern(a: sp.spmatrix) -> set[tuple[int, int]]:
    coo = sp.coo_matrix(a)
    return set(zip(coo.row.tolist(), coo.col.tolist()))


def on_pattern(a: sp.spmatrix, mask_source: sp.spmatrix) -> sp.csr_matrix:
    """The entries of a at the stored positions of mask_source."""
    mask = sp.csr_matrix(mask_source, copy=True)
    mask.data[:] = 1.0
    return sp.csr_matrix(a).multiply(mask).tocsr()


# ---------------------------------------------------------------- test matrices

def grid_laplacian(k: int, conductance=None) -> sp.csr_matrix:
    """Graph Laplacian of the k x k grid (5-point stencil) plus the Dirichlet boundary terms."""
    n = k * k
    rows, cols, vals = [], [], []
    diagonal = np.zeros(n)
    for i in range(k):
        for j in range(k):
            p = i * k + j
            for di, dj in ((0, 1), (1, 0), (0, -1), (-1, 0)):
                ii, jj = i + di, j + dj
                c = 1.0 if conductance is None else conductance(min(p, ii * k + jj), max(p, ii * k + jj))
                diagonal[p] += c  # missing neighbours are Dirichlet boundary nodes
                if 0 <= ii < k and 0 <= jj < k:
                    rows.append(p)
                    cols.append(ii * k + jj)
                    vals.append(-c)
    return (sp.csr_matrix((vals, (rows, cols)), shape=(n, n)) + sp.diags(diagonal)).tocsr()


def variable_diffusion(k: int) -> sp.csr_matrix:
    """-div(c grad u) with random conductances spanning three decades: SPD, condition number ~1e5."""
    cache: dict[tuple[int, int], float] = {}

    def conductance(p: int, q: int) -> float:
        return cache.setdefault((p, q), float(10.0 ** RNG.uniform(-3, 0)))

    return grid_laplacian(k, conductance)


def random_spd(n: int) -> sp.csr_matrix:
    r = sp.random(n, n, density=4.0 / n, rng=RNG, data_rvs=lambda size: RNG.uniform(-1, 1, size))
    s = (r + r.T).tocsr()
    s.setdiag(0)
    s.eliminate_zeros()
    return (s + sp.diags(np.asarray(abs(s).sum(axis=1)).ravel() + 1.0)).tocsr()


def random_non_symmetric(n: int, dominance: float) -> sp.csr_matrix:
    r = sp.random(n, n, density=5.0 / n, rng=RNG, data_rvs=lambda size: RNG.uniform(-1, 1, size)).tocsr()
    r.setdiag(0)
    r.eliminate_zeros()
    return (r + sp.diags(dominance * np.asarray(abs(r).sum(axis=1)).ravel() + 1.0)).tocsr()


def convection_diffusion(k: int, bx: float, by: float) -> sp.csr_matrix:
    """-u_xx - u_yy + bx u_x + by u_y, upwind, scaled by h^2 (the same discretisation as data/)."""
    h = 1.0 / (k + 1)
    n = k * k
    rows, cols, vals = [], [], []
    for i in range(k):
        for j in range(k):
            p = i * k + j
            entries = [(p, 4 + (bx + by) * h)]
            if j > 0:
                entries.append((p - 1, -1 - bx * h))
            if j + 1 < k:
                entries.append((p + 1, -1.0))
            if i > 0:
                entries.append((p - k, -1 - by * h))
            if i + 1 < k:
                entries.append((p + k, -1.0))
            for q, v in entries:
                rows.append(p)
                cols.append(q)
                vals.append(v)
    return sp.csr_matrix((vals, (rows, cols)), shape=(n, n))


# ---------------------------------------------------------------- 1. Matrix Market input

def check_reading(report: Report, probe: Path, work: Path) -> None:
    general = sp.random(40, 30, density=0.1, rng=RNG, data_rvs=lambda size: RNG.standard_normal(size))
    lower = sp.tril(sp.random(25, 25, density=0.15, rng=RNG, data_rvs=lambda size: RNG.standard_normal(size)))
    symmetric = (lower + sp.tril(lower, -1).T).tocsr()
    skew = (sp.tril(lower, -1) - sp.tril(lower, -1).T).tocsr()
    integer = sp.random(20, 35, density=0.1, rng=RNG, data_rvs=lambda size: RNG.integers(-9, 10, size)).astype(np.int64)
    dense = RNG.standard_normal((6, 4))
    dense[dense < -0.5] = 0.0
    dense_symmetric = symmetric[:6, :6].toarray()
    cases = [
        ("coordinate real general", general, {}),
        ("coordinate real symmetric", symmetric, {"symmetry": "symmetric"}),
        ("coordinate real skew-symmetric", skew, {"symmetry": "skew-symmetric"}),
        ("coordinate integer general", integer, {"field": "integer"}),
        ("coordinate pattern general", general, {"field": "pattern"}),
        ("array real general", dense, {}),
        ("array real symmetric", dense_symmetric, {"symmetry": "symmetric"}),
    ]
    for index, (name, matrix, options) in enumerate(cases):
        source = work / f"read_{index}.mtx"
        scipy.io.mmwrite(source, matrix, **options)
        expected = sp.csr_matrix(mmread(source), dtype=float)
        for command in ("convert", "convert-triplet"):
            written = work / f"read_{index}_{command}.mtx"
            result = run(probe, command, source, written)
            if not report.check(result.returncode == 0, f"read {name} ({command})", result.stdout.strip()):
                continue
            got = read_matrix(written)
            difference = abs(got - expected).max() if got.nnz or expected.nnz else 0.0
            report.check(got.shape == expected.shape and difference == 0.0,
                         f"{name} ({command}) equals scipy.io.mmread", f"max difference {difference}")
    # A file the library must refuse
    complex_file = work / "complex.mtx"
    scipy.io.mmwrite(complex_file, sp.csr_matrix(np.array([[1 + 2j, 0], [0, 3]])))
    result = run(probe, "convert", complex_file, work / "complex_out.mtx")
    report.check(result.returncode != 0 and "UNSUPPORTED" in result.stdout, "complex file is rejected",
                 result.stdout.strip())


# ---------------------------------------------------------------- 2. products

def check_products(report: Report, probe: Path, work: Path) -> None:
    a = sp.random(300, 200, density=0.02, rng=RNG, data_rvs=lambda size: RNG.standard_normal(size)).tocsr()
    scipy.io.mmwrite(work / "product_a.mtx", a)
    for transpose in (False, True):
        x = RNG.standard_normal(300 if transpose else 200)
        write_vector(work / "product_x.mtx", x)
        args = [probe, "multiply", work / "product_a.mtx", work / "product_x.mtx", work / "product_y.mtx"]
        result = run(*(args + (["--transpose"] if transpose else [])))
        if report.check(result.returncode == 0, f"multiply{' transpose' if transpose else ''} runs", result.stdout):
            expected = (a.T @ x) if transpose else (a @ x)
            error = relative(read_vector(work / "product_y.mtx") - expected, expected)
            report.check(error < 1e-14, f"{'A^T x' if transpose else 'A x'} equals SciPy", f"relative error {error:.2e}")


# ---------------------------------------------------------------- 3. preconditioners

def factor_solves(probe: Path, path: Path, kind: str, work: Path):
    """Returns (apply, apply_transpose) built from the library's own factors, or None if setup fails."""
    out = work / f"factor_{kind}.mtx"
    if run(probe, "factor", path, kind, out).returncode != 0:
        return None
    f = read_matrix(out)
    n = f.shape[0]
    if kind == "ic0":
        lower, upper = f.tocsr(), f.T.tocsr()
    else:
        lower = (sp.tril(f, -1) + sp.identity(n)).tocsr()
        upper = sp.triu(f).tocsr()

    def solve(v):
        return spla.spsolve_triangular(upper, spla.spsolve_triangular(lower, v, lower=True), lower=False)

    def solve_transposed(v):
        return spla.spsolve_triangular(lower.T.tocsr(), spla.spsolve_triangular(upper.T.tocsr(), v, lower=True),
                                       lower=False)

    return f, solve, solve_transposed


def check_preconditioners(report: Report, probe: Path, work: Path) -> None:
    systems = [
        ("random SPD n=150", random_spd(150), True),
        ("variable diffusion 12x12", variable_diffusion(12), True),
        ("random non-symmetric n=150", random_non_symmetric(150, 1.0), False),
        ("convection-diffusion 12x12", convection_diffusion(12, 60.0, 10.0), False),
    ]
    for name, a, symmetric in systems:
        path = work / "precondition_a.mtx"
        scipy.io.mmwrite(path, a)
        n = a.shape[0]
        d = sp.diags(a.diagonal())
        sgs = ((d + sp.tril(a, -1)) @ sp.diags(1.0 / a.diagonal()) @ (d + sp.triu(a, 1))).tocsc()
        expected = {
            "jacobi": (lambda v: v / a.diagonal(), lambda v: v / a.diagonal()),
            "sgs": (lambda v: spla.spsolve(sgs, v), lambda v: spla.spsolve(sgs.T.tocsc(), v)),
        }
        for kind in (["ic0"] if symmetric else []) + ["ilu0"]:
            factors = factor_solves(probe, path, kind, work)
            if not report.check(factors is not None, f"{name}: {kind} factorisation succeeds"):
                continue
            f, solve, solve_transposed = factors
            expected[kind] = (solve, solve_transposed)
            if kind == "ic0":
                reproduced = on_pattern(f @ f.T - a, sp.tril(a))
                same_pattern = pattern(f) == pattern(sp.tril(a))
                ok_diagonal = bool(np.all(f.diagonal() > 0))
            else:
                lower = sp.tril(f, -1) + sp.identity(n)
                reproduced = on_pattern(lower @ sp.triu(f) - a, a)
                same_pattern = pattern(f) == pattern(a)
                ok_diagonal = True
            error = abs(reproduced).max() / abs(a).max()
            report.check(same_pattern and ok_diagonal and error < 1e-13,
                         f"{name}: {kind} factors keep the pattern of A and reproduce A on it",
                         f"max |(factors - A) on pattern| / max|A| = {error:.2e}")
        for kind, (apply, apply_transposed) in expected.items():
            for transpose in (False, True):
                x = RNG.standard_normal(n)
                write_vector(work / "precondition_x.mtx", x)
                args = [probe, "precondition", path, kind, work / "precondition_x.mtx", work / "precondition_y.mtx"]
                result = run(*(args + (["--transpose"] if transpose else [])))
                label = f"{name}: {kind} M^-{'T' if transpose else '1'} x"
                if report.check(result.returncode == 0, f"{label} runs", result.stdout.strip()):
                    reference = apply_transposed(x) if transpose else apply(x)
                    error = relative(read_vector(work / "precondition_y.mtx") - reference, reference)
                    report.check(error < 1e-11, f"{label} matches", f"relative error {error:.2e}")


# ---------------------------------------------------------------- 4. solvers against spsolve

SPD_COMBINATIONS = [("cg", p) for p in ("none", "jacobi", "sgs", "ic0", "ilu0")] + \
    [("bicgsym", p) for p in ("none", "jacobi", "sgs", "ic0")] + \
    [("bicg", p) for p in ("none", "jacobi", "ic0", "ilu0")] + \
    [("cgs", p) for p in ("none", "sgs", "ic0")] + \
    [("bicgstab", p) for p in ("none", "jacobi", "sgs", "ic0", "ilu0")]
GENERAL_COMBINATIONS = [(s, p) for s in ("bicg", "cgs", "bicgstab") for p in ("none", "jacobi", "sgs", "ilu0")]
NEGATIVE_COMBINATIONS = [("cg", "none"), ("cg", "jacobi"), ("bicgsym", "none"), ("bicg", "none"), ("cgs", "none"),
                         ("bicgstab", "none")]
INDEFINITE_COMBINATIONS = [("bicgsym", "none"), ("bicg", "none"), ("bicgstab", "none")]


def solve_with_library(solve_mtx: Path, matrix: Path, rhs: Path, out: Path, solver: str, preconditioner: str,
                       *extra) -> tuple[subprocess.CompletedProcess, int | None]:
    result = run(solve_mtx, matrix, "--rhs", rhs, "--solver", solver, "--precond", preconditioner,
                 "--max-iter", "20000", "--out", out, *extra)
    found = re.search(r"after (\d+) iterations", result.stdout)
    return result, int(found.group(1)) if found else None


def check_solvers(report: Report, solve_mtx: Path, data: Path, work: Path) -> None:
    negative = -grid_laplacian(15)
    k = 16
    indefinite = (grid_laplacian(k) - 0.5 * sp.identity(k * k)).tocsr()  # eigenvalues on both sides of 0
    systems = [
        ("data/poisson2d_20.mtx", read_matrix(data / "poisson2d_20.mtx"), data / "poisson2d_20.mtx", SPD_COMBINATIONS),
        ("data/convdiff2d_20.mtx", read_matrix(data / "convdiff2d_20.mtx"), data / "convdiff2d_20.mtx",
         GENERAL_COMBINATIONS),
        ("random SPD n=500", random_spd(500), None, SPD_COMBINATIONS),
        ("variable diffusion 25x25", variable_diffusion(25), None, SPD_COMBINATIONS),
        ("negative definite 15x15", negative, None, NEGATIVE_COMBINATIONS),
        ("symmetric indefinite 16x16", indefinite, None, INDEFINITE_COMBINATIONS),
        ("random non-symmetric n=500", random_non_symmetric(500, 0.7), None, GENERAL_COMBINATIONS),
        ("convection-dominated 25x25", convection_diffusion(25, 300.0, 50.0), None, GENERAL_COMBINATIONS),
    ]
    rtol = 1e-11
    for index, (name, a, path, combinations) in enumerate(systems):
        if path is None:
            path = work / f"system_{index}.mtx"
            scipy.io.mmwrite(path, a)
        b = RNG.standard_normal(a.shape[0])
        rhs = work / f"system_{index}_b.mtx"
        write_vector(rhs, b)
        reference = spla.spsolve(a.tocsc(), b)
        condition = np.linalg.cond(a.toarray())
        print(f"--- {name}: n = {a.shape[0]}, nnz = {a.nnz}, condition number {condition:.2e}")
        for solver, preconditioner in combinations:
            out = work / f"system_{index}_x.mtx"
            result, iterations = solve_with_library(solve_mtx, path, rhs, out, solver, preconditioner,
                                                    "--rtol", repr(rtol))
            label = f"{name}: {solver} + {preconditioner}"
            if not report.check(result.returncode == 0, f"{label} succeeds", result.stdout.strip().replace("\n", "; ")):
                continue
            x = read_vector(out)
            residual = relative(b - a @ x, b)
            error = relative(x - reference, reference)
            report.check(residual <= 2 * rtol and error <= max(1e-9, 10 * condition * rtol),
                         f"{label} matches spsolve",
                         f"{iterations} iterations, residual {residual:.1e}, error {error:.1e}")
        if name.startswith("data/"):
            # Single precision through the same program
            out = work / f"system_{index}_xf.mtx"
            solver, preconditioner = ("cg", "ic0") if "poisson" in name else ("bicgstab", "ilu0")
            result, iterations = solve_with_library(solve_mtx, path, rhs, out, solver, preconditioner, "--float",
                                                    "--rtol", "1e-5")
            if report.check(result.returncode == 0, f"{name}: {solver} + {preconditioner} in float succeeds"):
                error = relative(read_vector(out) - reference, reference)
                report.check(error < 1e-3, f"{name}: float solution matches spsolve", f"error {error:.1e}")


# ---------------------------------------------------------------- 5. iteration counts against SciPy's Krylov solvers

def check_iterations(report: Report, probe: Path, solve_mtx: Path, data: Path, work: Path) -> None:
    systems = [
        ("data/poisson2d_20.mtx", data / "poisson2d_20.mtx", True),
        ("random SPD n=500", None, True),
        ("data/convdiff2d_20.mtx", data / "convdiff2d_20.mtx", False),
        ("random non-symmetric n=500", None, False),
    ]
    for index, (name, path, symmetric) in enumerate(systems):
        if path is None:
            a = random_spd(500) if symmetric else random_non_symmetric(500, 0.7)
            path = work / f"iterations_{index}.mtx"
            scipy.io.mmwrite(path, a)
        a = read_matrix(path)
        n = a.shape[0]
        b = RNG.standard_normal(n)
        rhs = work / f"iterations_{index}_b.mtx"
        write_vector(rhs, b)
        eps = float(1e-10 * np.linalg.norm(b))
        kind = "ic0" if symmetric else "ilu0"
        factors = factor_solves(probe, path, kind, work)
        if not report.check(factors is not None, f"{name}: {kind} factorisation for SciPy's solvers"):
            continue
        _, solve, solve_transposed = factors
        m = spla.LinearOperator((n, n), matvec=solve, rmatvec=solve_transposed)
        methods = [("cg", spla.cg)] if symmetric else []
        methods += [("bicg", spla.bicg), ("cgs", spla.cgs), ("bicgstab", spla.bicgstab)]
        for solver, scipy_solver in methods:
            for preconditioner, operator in (("none", None), (kind, m)):
                count = [0]

                def callback(_x, count=count):
                    count[0] += 1

                _, info = scipy_solver(a, b, rtol=0.0, atol=eps, maxiter=10 * n, M=operator, callback=callback)
                result, ours = solve_with_library(solve_mtx, path, rhs, work / "iterations_x.mtx", solver,
                                                  preconditioner, "--atol", repr(eps))
                label = f"{name}: {solver} + {preconditioner}"
                ok = info == 0 and result.returncode == 0 and ours is not None and \
                    abs(ours - count[0]) <= max(2, 0.1 * count[0])
                report.check(ok, f"{label} iterations match SciPy", f"library {ours}, SciPy {count[0]}")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--probe", type=Path, required=True, help="the smm_probe executable")
    parser.add_argument("--solve-mtx", type=Path, required=True, help="the solve_mtx example executable")
    parser.add_argument("--data", type=Path, required=True, help="the data/ directory with example matrices")
    parser.add_argument("--work", type=Path, required=True, help="a scratch directory for the files exchanged")
    args = parser.parse_args()
    args.work.mkdir(parents=True, exist_ok=True)
    print(f"numpy {np.__version__}, scipy {scipy.__version__}")

    report = Report()
    check_reading(report, args.probe, args.work)
    check_products(report, args.probe, args.work)
    check_preconditioners(report, args.probe, args.work)
    check_solvers(report, args.solve_mtx, args.data, args.work)
    check_iterations(report, args.probe, args.solve_mtx, args.data, args.work)
    print(f"{report.checks} checks, {report.failures} failed")
    return 1 if report.failures else 0


if __name__ == "__main__":
    sys.exit(main())
