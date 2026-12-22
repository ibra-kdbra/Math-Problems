/**
 * Linear maps of the plane, as in Linear_Algebra/Linear_Maps/src/linear_map.hpp: the matrix [a b; c d] sends
 * i to (a, c) and j to (b, d). Eigenvalues, singular values, polar parts, power iteration and a sentence that
 * says what the map does. No DOM.
 */
export interface Vec {
  x: number;
  y: number;
}
export interface Mat {
  a: number;
  b: number;
  c: number;
  d: number;
}

export const IDENTITY: Mat = { a: 1, b: 0, c: 0, d: 1 };
export const apply = (m: Mat, v: Vec): Vec => ({ x: m.a * v.x + m.b * v.y, y: m.c * v.x + m.d * v.y });
export const multiply = (p: Mat, q: Mat): Mat => ({ a: p.a * q.a + p.b * q.c, b: p.a * q.b + p.b * q.d, c: p.c * q.a + p.d * q.c, d: p.c * q.b + p.d * q.d });
export const rotation = (t: number): Mat => ({ a: Math.cos(t), b: -Math.sin(t), c: Math.sin(t), d: Math.cos(t) });
export const determinant = (m: Mat): number => m.a * m.d - m.b * m.c;
export const trace = (m: Mat): number => m.a + m.d;
export const norm = (v: Vec): number => Math.hypot(v.x, v.y);
export const dot = (u: Vec, v: Vec): number => u.x * v.x + u.y * v.y;
export const degrees = (t: number): number => (t * 180) / Math.PI;
const largest = (m: Mat): number => Math.max(Math.abs(m.a), Math.abs(m.b), Math.abs(m.c), Math.abs(m.d));

export function normalised(v: Vec): Vec {
  const n = norm(v);
  return n > 0 ? { x: v.x / n, y: v.y / n } : { x: 0, y: 0 };
}

export interface Eigen {
  /** Two directions; every direction (a multiple of the identity); one direction only; or none (complex). */
  kind: 'real' | 'scalar' | 'defective' | 'complex';
  /** Real eigenvalues, the larger in magnitude first; both the real part when complex. */
  values: [number, number];
  imaginary: number;
  /** Unit eigenvectors, one per direction kept (none for scalar and complex). */
  vectors: Vec[];
}

function eigenvector(m: Mat, value: number): Vec {
  const p = { x: m.b, y: value - m.a };
  const q = { x: value - m.d, y: m.c };
  const v = normalised(norm(p) >= norm(q) ? p : q);
  return v.x < 0 || (v.x === 0 && v.y < 0) ? { x: -v.x, y: -v.y } : v;
}

export function eigen(m: Mat): Eigen {
  const scale = largest(m);
  const tolerance = 1e-12 * scale * scale;
  const half = (m.a + m.d) / 2;
  const gap = (m.a - m.d) / 2;
  const disc = gap * gap + m.b * m.c;
  if (disc < -tolerance) return { kind: 'complex', values: [half, half], imaginary: Math.sqrt(-disc), vectors: [] };
  if (disc <= tolerance) {
    const off = Math.max(Math.abs(m.b), Math.abs(m.c), Math.abs(gap));
    if (off <= 1e-12 * scale) return { kind: 'scalar', values: [half, half], imaginary: 0, vectors: [] };
    return { kind: 'defective', values: [half, half], imaginary: 0, vectors: [eigenvector(m, half)] };
  }
  const root = Math.sqrt(disc);
  const first = half >= 0 ? half + root : half - root;
  const second = determinant(m) / first;
  return { kind: 'real', values: [first, second], imaginary: 0, vectors: [eigenvector(m, first), eigenvector(m, second)] };
}

/** Singular values, larger first: half-axes of the ellipse that the unit circle becomes. */
export function singularValues(m: Mat): [number, number] {
  const q = Math.hypot((m.a + m.d) / 2, (m.c - m.b) / 2);
  const r = Math.hypot((m.a - m.d) / 2, (m.c + m.b) / 2);
  return [q + r, Math.abs(q - r)];
}

/** m = R(angle) stretch with a symmetric stretch, for a map that keeps orientation; null when it flips. */
export function polar(m: Mat): { angle: number; stretch: Mat } | null {
  if (determinant(m) < 0) return null;
  const angle = Math.atan2(m.c - m.b, m.a + m.d);
  return { angle, stretch: multiply(rotation(-angle), m) };
}

const mix = (m: Mat, t: number): Mat => ({ a: 1 - t + t * m.a, b: t * m.b, c: t * m.c, d: 1 - t + t * m.d });

/**
 * The map on its way from the identity (t = 0) to m (t = 1): turning and stretching at a steady rate. A map
 * that flips the plane has to pass through determinant 0 and takes the straight line between the matrices.
 */
export function between(m: Mat, t: number): Mat {
  if (t <= 0) return IDENTITY;
  if (t >= 1) return m;
  const p = polar(m);
  return p ? multiply(rotation(t * p.angle), mix(p.stretch, t)) : mix(m, t);
}

export interface PowerStep {
  v: Vec;
  /** v . (m v): the current estimate of the dominant eigenvalue. */
  rayleigh: number;
}

/** v <- m v / |m v|, `steps` times; stops early if m v vanishes. */
export function powerIteration(m: Mat, start: Vec, steps: number): PowerStep[] {
  let v = normalised(start);
  if (norm(v) === 0) return [];
  const out = [{ v, rayleigh: dot(v, apply(m, v)) }];
  for (let k = 0; k < steps; k++) {
    const next = apply(m, v);
    if (norm(next) <= 1e-300) break;
    v = normalised(next);
    out.push({ v, rayleigh: dot(v, apply(m, v)) });
  }
  return out;
}

/** Angle in degrees between the lines through u and v, 0 to 90. */
export function lineAngle(u: Vec, v: Vec): number {
  const cross = Math.abs(u.x * v.y - u.y * v.x);
  return degrees(Math.atan2(cross, Math.abs(dot(u, v))));
}

/** Up to four significant figures, without trailing zeros or a negative zero. */
export function short(value: number, digits = 4): string {
  if (!Number.isFinite(value)) return '∞';
  const rounded = Number((Math.abs(value) < 5e-13 ? 0 : value).toPrecision(digits));
  return String(rounded === 0 ? 0 : rounded).replace('-', '−');
}

/** One sentence that says what the map does. */
export function describe(m: Mat): string {
  const scale = largest(m);
  if (scale === 0) return 'Sends every point to the origin.';
  const tol = 1e-9 * Math.max(1, scale);
  const near = (x: number, y: number) => Math.abs(x - y) <= tol;
  const det = determinant(m);
  if (near(m.b, 0) && near(m.c, 0) && near(m.a, m.d)) {
    if (near(m.a, 1)) return 'The identity: nothing moves.';
    if (near(m.a, -1)) return 'A half turn about the origin.';
    return `Scales every direction by ${short(m.a)}.`;
  }
  if (near(m.a, m.d) && near(m.b, -m.c)) {
    const r = Math.hypot(m.a, m.c);
    const turn = `A rotation by ${short(degrees(Math.atan2(m.c, m.a)))}°`;
    return near(r, 1) ? `${turn}.` : `${turn}, scaled by ${short(r)}.`;
  }
  const symmetric = near(m.b, m.c);
  if (Math.abs(det) <= tol * scale) {
    const s = multiply(m, m);
    if (near(s.a, m.a) && near(s.b, m.b) && near(s.c, m.c) && near(s.d, m.d)) return symmetric ? 'An orthogonal projection onto a line.' : 'A slanted projection onto a line.';
    return 'Flattens the plane onto a line: it has no inverse.';
  }
  if (symmetric && near(m.a, -m.d) && near(Math.hypot(m.a, m.b), 1)) return `A reflection in the line at ${short(degrees(Math.atan2(m.b, m.a)) / 2)}°.`;
  const e = eigen(m);
  if (e.kind === 'defective') return near(e.values[0], 1) ? 'A shear: one line stays put and the rest slides along it.' : `A shear combined with scaling by ${short(e.values[0])}.`;
  if (e.kind === 'complex') return 'Turns every direction: no line through the origin is kept.';
  return `Stretches by ${short(e.values[0])} and ${short(e.values[1])} along two ${symmetric ? 'perpendicular' : 'slanted'} lines.`;
}
