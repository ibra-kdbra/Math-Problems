/**
 * The two-dimensional Poisson problem -Laplacian(u) = f on the unit square with u = 0 on the boundary,
 * discretised with the five-point stencil on an m x m grid of interior points (h = 1 / (m + 1)), and the
 * iterative solvers that Sparse_Matrix is about: Jacobi, Gauss-Seidel, Conjugate Gradient and
 * preconditioned CG with the library's Jacobi, symmetric Gauss-Seidel and IC(0) preconditioners.
 * The matrix A has 4 on the diagonal and -1 for each grid neighbour, so A u = h^2 f. No DOM access.
 */

export type ProblemKind = 'point' | 'uniform' | 'dipole' | 'smooth';

export interface Problem {
  m: number;
  n: number;
  h: number;
  /** Right-hand side h^2 f. */
  b: Float64Array;
  /** Exact continuous solution sampled at the nodes (known only for 'smooth'). */
  exact: Float64Array | null;
  normB: number;
}

export function makeProblem(m: number, kind: ProblemKind): Problem {
  const n = m * m;
  const h = 1 / (m + 1);
  const b = new Float64Array(n);
  let exact: Float64Array | null = null;
  const at = (x: number, y: number) => Math.min(m - 1, Math.max(0, Math.round(x / h) - 1)) * m + Math.min(m - 1, Math.max(0, Math.round(y / h) - 1));
  switch (kind) {
    case 'point':
      b[at(0.5, 0.5)] = 1;
      break;
    case 'uniform':
      b.fill(h * h);
      break;
    case 'dipole':
      b[at(0.3, 0.3)] = 1;
      b[at(0.7, 0.7)] = -1;
      break;
    case 'smooth': {
      exact = new Float64Array(n);
      for (let i = 0; i < m; i++)
        for (let j = 0; j < m; j++) {
          const x = (j + 1) * h;
          const y = (i + 1) * h;
          const u = Math.sin(Math.PI * x) * Math.sin(Math.PI * y);
          exact[i * m + j] = u;
          b[i * m + j] = h * h * 2 * Math.PI * Math.PI * u;
        }
      break;
    }
  }
  let s = 0;
  for (let i = 0; i < n; i++) s += b[i]! * b[i]!;
  return { m, n, h, b, exact, normB: Math.sqrt(s) };
}

/** y = A x for the five-point matrix (row-major grid, index = row * m + column). */
export function matvec(m: number, x: Float64Array, y: Float64Array): void {
  for (let i = 0; i < m; i++) {
    for (let j = 0; j < m; j++) {
      const k = i * m + j;
      let v = 4 * x[k]!;
      if (j > 0) v -= x[k - 1]!;
      if (j < m - 1) v -= x[k + 1]!;
      if (i > 0) v -= x[k - m]!;
      if (i < m - 1) v -= x[k + m]!;
      y[k] = v;
    }
  }
}

/** The stored entries of A in CSR order, for the sparsity pattern: calls `visit(row, column, value)`. */
export function forEachEntry(m: number, visit: (row: number, col: number, value: number) => void): void {
  for (let i = 0; i < m; i++)
    for (let j = 0; j < m; j++) {
      const k = i * m + j;
      if (i > 0) visit(k, k - m, -1);
      if (j > 0) visit(k, k - 1, -1);
      visit(k, k, 4);
      if (j < m - 1) visit(k, k + 1, -1);
      if (i < m - 1) visit(k, k + m, -1);
    }
}

export function nonZeroCount(m: number): number {
  return 5 * m * m - 4 * m;
}

/** CSR arrays of A (values, column indices, row offsets), as the library's CSRMatrix stores it. */
export function csr(m: number): { values: Float64Array; columns: Int32Array; offsets: Int32Array } {
  const nnz = nonZeroCount(m);
  const values = new Float64Array(nnz);
  const columns = new Int32Array(nnz);
  const offsets = new Int32Array(m * m + 1);
  let p = 0;
  let row = -1;
  forEachEntry(m, (r, c, v) => {
    while (row < r) offsets[++row] = p;
    values[p] = v;
    columns[p++] = c;
  });
  offsets[m * m] = p;
  return { values, columns, offsets };
}

/** Smallest and largest eigenvalue of A and the condition number: lambda = 4 - 2 cos(i pi h) - 2 cos(j pi h). */
export function spectrum(m: number): { min: number; max: number; kappa: number; jacobiRadius: number } {
  const h = 1 / (m + 1);
  const min = 4 - 4 * Math.cos(Math.PI * h);
  const max = 4 + 4 * Math.cos(Math.PI * h);
  return { min, max, kappa: max / min, jacobiRadius: Math.cos(Math.PI * h) };
}

export type SolverId = 'jacobi' | 'gauss-seidel' | 'cg' | 'pcg';
export type PreconditionerId = 'jacobi' | 'sgs' | 'ic0';

export const PRECONDITIONERS: readonly { id: PreconditionerId; label: string }[] = [
  { id: 'jacobi', label: 'Jacobi (diagonal)' },
  { id: 'sgs', label: 'Symmetric Gauss-Seidel' },
  { id: 'ic0', label: 'Incomplete Cholesky IC(0)' },
];

export abstract class IterativeSolver {
  readonly x: Float64Array;
  /** Relative residual ||b - A x|| / ||b|| after each iteration (index 0: before the first). */
  history: number[] = [];
  iteration = 0;
  converged = false;
  diverged = false;
  protected readonly scratch: Float64Array;

  constructor(
    readonly problem: Problem,
    readonly tolerance: number,
  ) {
    this.x = new Float64Array(problem.n);
    this.scratch = new Float64Array(problem.n);
    this.history.push(problem.normB > 0 ? 1 : 0);
    this.converged = problem.normB === 0;
  }

  /** The true relative residual of the current iterate. */
  residual(): number {
    const { m, b, normB } = this.problem;
    matvec(m, this.x, this.scratch);
    let s = 0;
    for (let i = 0; i < b.length; i++) {
      const d = b[i]! - this.scratch[i]!;
      s += d * d;
    }
    return normB > 0 ? Math.sqrt(s) / normB : 0;
  }

  protected abstract advance(): void;

  step(): void {
    if (this.converged || this.diverged) return;
    this.advance();
    this.iteration++;
    const r = this.residual();
    this.history.push(r);
    if (!Number.isFinite(r)) this.diverged = true;
    else if (r <= this.tolerance) this.converged = true;
  }

  /** Maximum error against the exact solution of the continuous problem, when it is known. */
  errorVsExact(): number | null {
    const e = this.problem.exact;
    if (!e) return null;
    let worst = 0;
    for (let i = 0; i < e.length; i++) worst = Math.max(worst, Math.abs(e[i]! - this.x[i]!));
    return worst;
  }
}

export class Jacobi extends IterativeSolver {
  private next = new Float64Array(this.problem.n);
  protected advance(): void {
    const { m, b } = this.problem;
    const x = this.x;
    const y = this.next;
    for (let i = 0; i < m; i++)
      for (let j = 0; j < m; j++) {
        const k = i * m + j;
        let v = b[k]!;
        if (j > 0) v += x[k - 1]!;
        if (j < m - 1) v += x[k + 1]!;
        if (i > 0) v += x[k - m]!;
        if (i < m - 1) v += x[k + m]!;
        y[k] = v / 4;
      }
    x.set(y);
  }
}

export class GaussSeidel extends IterativeSolver {
  protected advance(): void {
    const { m, b } = this.problem;
    const x = this.x;
    for (let i = 0; i < m; i++)
      for (let j = 0; j < m; j++) {
        const k = i * m + j;
        let v = b[k]!;
        if (j > 0) v += x[k - 1]!;
        if (j < m - 1) v += x[k + 1]!;
        if (i > 0) v += x[k - m]!;
        if (i < m - 1) v += x[k + m]!;
        x[k] = v / 4;
      }
  }
}

/**
 * Preconditioner M with z = M^-1 r. IC(0) and symmetric Gauss-Seidel are both
 * M = (D + E) D^-1 (D + E)^T with E the strictly lower triangle of A; they differ in D: SGS keeps the
 * diagonal of A, IC(0) uses d_k = a_kk - sum_{j<k} a_kj^2 / d_j, which keeps the pattern of A and
 * matches A exactly on its entries.
 */
export class Preconditioner {
  private readonly d: Float64Array;
  private readonly u: Float64Array;
  constructor(
    readonly kind: PreconditionerId,
    readonly m: number,
  ) {
    const n = m * m;
    this.d = new Float64Array(n).fill(4);
    this.u = new Float64Array(n);
    if (kind === 'ic0') {
      for (let i = 0; i < m; i++)
        for (let j = 0; j < m; j++) {
          const k = i * m + j;
          let v = 4;
          if (j > 0) v -= 1 / this.d[k - 1]!;
          if (i > 0) v -= 1 / this.d[k - m]!;
          this.d[k] = v;
        }
    }
  }

  apply(r: Float64Array, z: Float64Array): void {
    const { m, d, u } = this;
    if (this.kind === 'jacobi') {
      for (let k = 0; k < r.length; k++) z[k] = r[k]! / 4;
      return;
    }
    // (D + E) u = r, forward in natural order: u_k = (r_k + u_west + u_south) / d_k.
    for (let i = 0; i < m; i++)
      for (let j = 0; j < m; j++) {
        const k = i * m + j;
        let v = r[k]!;
        if (j > 0) v += u[k - 1]!;
        if (i > 0) v += u[k - m]!;
        u[k] = v / d[k]!;
      }
    // (D + E)^T z = D u, backward: z_k = u_k + (z_east + z_north) / d_k.
    for (let i = m - 1; i >= 0; i--)
      for (let j = m - 1; j >= 0; j--) {
        const k = i * m + j;
        let v = 0;
        if (j < m - 1) v += z[k + 1]!;
        if (i < m - 1) v += z[k + m]!;
        z[k] = u[k]! + v / d[k]!;
      }
  }
}

/** Conjugate gradients, plain (no preconditioner) or preconditioned. */
export class ConjugateGradient extends IterativeSolver {
  private readonly r: Float64Array;
  private readonly p: Float64Array;
  private readonly z: Float64Array;
  private readonly ap: Float64Array;
  private rz: number;
  private readonly pre: Preconditioner | null;

  constructor(problem: Problem, tolerance: number, preconditioner: PreconditionerId | null) {
    super(problem, tolerance);
    const n = problem.n;
    this.r = Float64Array.from(problem.b);
    this.z = new Float64Array(n);
    this.p = new Float64Array(n);
    this.ap = new Float64Array(n);
    this.pre = preconditioner ? new Preconditioner(preconditioner, problem.m) : null;
    if (this.pre) this.pre.apply(this.r, this.z);
    else this.z.set(this.r);
    this.p.set(this.z);
    this.rz = dot(this.r, this.z);
  }

  protected advance(): void {
    const { m } = this.problem;
    const { x, r, p, z, ap } = this;
    matvec(m, p, ap);
    const pap = dot(p, ap);
    if (!(pap > 0)) {
      this.diverged = true;
      return;
    }
    const alpha = this.rz / pap;
    for (let k = 0; k < x.length; k++) {
      x[k] = x[k]! + alpha * p[k]!;
      r[k] = r[k]! - alpha * ap[k]!;
    }
    if (this.pre) this.pre.apply(r, z);
    else z.set(r);
    const rzNew = dot(r, z);
    const beta = rzNew / this.rz;
    this.rz = rzNew;
    for (let k = 0; k < p.length; k++) p[k] = z[k]! + beta * p[k]!;
  }
}

function dot(a: Float64Array, b: Float64Array): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i]! * b[i]!;
  return s;
}

export function createSolver(id: SolverId, problem: Problem, tolerance: number, preconditioner: PreconditionerId): IterativeSolver {
  switch (id) {
    case 'jacobi':
      return new Jacobi(problem, tolerance);
    case 'gauss-seidel':
      return new GaussSeidel(problem, tolerance);
    case 'cg':
      return new ConjugateGradient(problem, tolerance, null);
    case 'pcg':
      return new ConjugateGradient(problem, tolerance, preconditioner);
  }
}

/** Runs a solver until it converges, diverges or reaches `maxIterations`. */
export function solve(solver: IterativeSolver, maxIterations: number): IterativeSolver {
  while (!solver.converged && !solver.diverged && solver.iteration < maxIterations) solver.step();
  return solver;
}
