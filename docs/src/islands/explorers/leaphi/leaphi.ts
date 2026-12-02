/**
 * The mathematics of Math_Chaos/LeaPHI in plain TypeScript (no DOM): the golden angle, cubic Bezier
 * curves (de Casteljau), the leaf outline built from a vein and a margin, the growth model, and the
 * constrained Delaunay triangulation (ear clipping followed by Lawson flips) of src/triangulation.cpp.
 */

/** The golden angle pi (3 - sqrt 5): 2 pi (1 - 1/phi), in radians. */
export const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
export const GOLDEN_ANGLE_DEGREES = (GOLDEN_ANGLE * 180) / Math.PI;
export const PHI = (1 + Math.sqrt(5)) / 2;
/** The angle of an earlier version of the project, 0.618 pi. */
export const EARLIER_ANGLE_DEGREES = 0.618 * 180;

export type Pt = [number, number];

export const N_CURVE_SAMPLES = 16;

/** Point of the Bezier curve with the given control points at parameter u, by de Casteljau's algorithm. */
export function deCasteljau(points: readonly Pt[], u: number): Pt {
  let level = points.map((p) => [p[0], p[1]] as Pt);
  while (level.length > 1) {
    const next: Pt[] = [];
    for (let i = 0; i + 1 < level.length; i++) next.push([(1 - u) * level[i]![0] + u * level[i + 1]![0], (1 - u) * level[i]![1] + u * level[i + 1]![1]]);
    level = next;
  }
  return level[0]!;
}

/** `n` samples of the curve at u = pLimit * i / (n - 1). */
export function sampleCurve(points: readonly Pt[], pLimit = 1, n = N_CURVE_SAMPLES): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) out.push(deCasteljau(points, (pLimit * i) / (n - 1)));
  return out;
}

/** The shape constants of src/leaf_shape.cpp; the explorer lets the visitor change some of them. */
export interface LeafShape {
  /** Width of the grown leaf relative to its length. */
  aspect: number;
  /** Limiter of the random bend of the vein: the bend angle is f pi / variance. */
  variance: number;
  /** x of the second margin control point, relative to the leaf length. */
  c2Offset: number;
  /** Size of the fully grown leaf. */
  size: number;
}

export const DEFAULT_SHAPE: LeafShape = { aspect: 2 / 3, variance: 12, c2Offset: 0.6, size: 1 };

const D_MIN = 0.1;
const D_MAX = 0.5;
const E_MIN = 0.15;
const E_MAX = 1;

/** Control points of the vein: f in [-1, 1] bends it, `size` is the size of the fully grown leaf. */
export function veinControlPoints(f: number, size: number, shape: LeafShape = DEFAULT_SHAPE): Pt[] {
  const a = f * (Math.PI / shape.variance) + Math.PI / 2;
  const b = -a + Math.PI;
  const c1: Pt = [0.4 * size * Math.sin(a), 0.4 * size * Math.cos(a)];
  const c2: Pt = [0.4 * size * Math.sin(b), 0.4 * size * Math.cos(b)];
  const c3: Pt = [0.2 * size * Math.sin(a) + c2[0], 0.2 * size * Math.cos(a) + c2[1]];
  return [[0, 0], c1, c2, c3];
}

/** Control points of the upper margin at growth stage g in [0, 1]. */
export function marginControlPoints(g: number, xSize: number, ySize: number, shape: LeafShape = DEFAULT_SHAPE): Pt[] {
  const dMax = D_MAX * xSize;
  const dMin = D_MIN * xSize;
  const eMax = E_MAX * ySize;
  const eMin = E_MIN * ySize;
  return [
    [0, 0],
    [dMax - g * (dMax - dMin), ySize],
    [shape.c2Offset * xSize, eMax - g * (eMax - eMin)],
    [xSize, 0],
  ];
}

export interface SampledLeaf {
  stem: Pt[];
  vein: Pt[];
  upper: Pt[];
  lower: Pt[];
}

/**
 * Stem, vein and both margins of a leaf at growth stage g > 0. For g > 1 the leaf keeps the shape it has at
 * g = 1 and grows as if the size were size + g - 1.
 */
export function buildLeaf(f: number, g: number, shape: LeafShape = DEFAULT_SHAPE): SampledLeaf {
  let size = shape.size;
  if (g > 1) {
    size += g - 1;
    g = 1;
  }
  const xSize = g * size;
  const ySize = xSize * g * shape.aspect;
  const vein = sampleCurve(veinControlPoints(f, size, shape), g);
  const veinSize = vein[vein.length - 1]![0];
  for (const p of vein) p[0] = (p[0] / veinSize) * xSize;
  const offset = Math.ceil(vein.length * (1 / (N_CURVE_SAMPLES - 1)));
  const stem: Pt[] = vein.slice(0, offset).map((p) => [-p[0], -p[1]] as Pt);
  const upper = sampleCurve(marginControlPoints(g, xSize, ySize, shape));
  const lower = upper.map((p) => [p[0], -p[1]] as Pt);
  for (let i = 0; i < upper.length; i++) {
    upper[i]![1] += vein[i]![1];
    lower[i]![1] += vein[i]![1];
  }
  return { stem, vein, upper, lower };
}

/** Closed outline: the upper margin forwards, then the lower one backwards, without repeating the shared end points (2n - 2 points). */
export function mergeMargins(upper: Pt[], lower: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i + 1 < upper.length; i++) out.push(upper[i]!);
  for (let i = 0; i + 1 < lower.length; i++) out.push(lower[lower.length - 1 - i]!);
  return out;
}

/** Growth stage of leaf `index` at `time`: log10(rate age + 1) with age = time - index spawn; -1 before it sprouts. */
export function growthStage(time: number, index: number, growthRate: number, spawnRate: number): number {
  const age = growthRate * (time - index * spawnRate);
  if (age < 0) return -1;
  return Math.log10(age + 1);
}

/** The point of a leaf mesh in the plane of the plant: translated so the stem end is the origin, scaled and rotated. */
export function leafTransform(leaf: SampledLeaf, g: number, index: number, shape: LeafShape, angle: number): { scale: number; shift: Pt; rotation: number } {
  const scale = g >= 1 ? (shape.size + g - 1) / shape.size : 1;
  const v1 = leaf.vein[1]!;
  return { scale, shift: [v1[0], v1[1]], rotation: index * angle };
}

// ---- triangulation ---------------------------------------------------------------------------------

const cross = (o: Pt, a: Pt, b: Pt): number => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

/** > 0 when d lies strictly inside the circumcircle of the counter-clockwise triangle abc. */
function incircle(a: Pt, b: Pt, c: Pt, d: Pt): number {
  const adx = a[0] - d[0];
  const ady = a[1] - d[1];
  const bdx = b[0] - d[0];
  const bdy = b[1] - d[1];
  const cdx = c[0] - d[0];
  const cdy = c[1] - d[1];
  const ad = adx * adx + ady * ady;
  const bd = bdx * bdx + bdy * bdy;
  const cd = cdx * cdx + cdy * cdy;
  return adx * (bdy * cd - bd * cdy) - ady * (bdx * cd - bd * cdx) + ad * (bdx * cdy - bdy * cdx);
}

const inTriangle = (a: Pt, b: Pt, c: Pt, p: Pt): boolean => cross(a, b, p) >= 0 && cross(b, c, p) >= 0 && cross(c, a, p) >= 0;

type Tri = [number, number, number];
const edgeKey = (a: number, b: number): number => (a < b ? a * 65536 + b : b * 65536 + a);

function clipEars(pts: Pt[], ringIn: number[]): Tri[] {
  const ring = ringIn.slice();
  const triangles: Tri[] = [];
  const eps = 1e-12;
  while (ring.length > 3) {
    const n = ring.length;
    let ear = -1;
    for (let i = 0; i < n && ear < 0; i++) {
      const prev = ring[(i + n - 1) % n]!;
      const cur = ring[i]!;
      const next = ring[(i + 1) % n]!;
      if (cross(pts[prev]!, pts[cur]!, pts[next]!) <= eps) continue;
      let empty = true;
      for (let j = 0; j < n && empty; j++) {
        const v = ring[j]!;
        if (v === prev || v === cur || v === next) continue;
        empty = !inTriangle(pts[prev]!, pts[cur]!, pts[next]!, pts[v]!);
      }
      if (empty) ear = i;
    }
    if (ear < 0) {
      // Only collinear corners or degenerate input remain: drop the flattest vertex so that the loop ends.
      let flattest = 0;
      let best = Math.abs(cross(pts[ring[n - 1]!]!, pts[ring[0]!]!, pts[ring[1]!]!));
      for (let i = 1; i < n; i++) {
        const t = Math.abs(cross(pts[ring[i - 1]!]!, pts[ring[i]!]!, pts[ring[(i + 1) % n]!]!));
        if (t < best) {
          best = t;
          flattest = i;
        }
      }
      ring.splice(flattest, 1);
      continue;
    }
    triangles.push([ring[(ear + n - 1) % n]!, ring[ear]!, ring[(ear + 1) % n]!]);
    ring.splice(ear, 1);
  }
  if (cross(pts[ring[0]!]!, pts[ring[1]!]!, pts[ring[2]!]!) > 0) triangles.push([ring[0]!, ring[1]!, ring[2]!]);
  return triangles;
}

/** Lawson flips until every interior edge is locally Delaunay; polygon edges (the constraints) are never flipped. */
function makeDelaunay(pts: Pt[], tris: Tri[], constraints: Set<number>) {
  const maxPasses = (tris.length + 2) * (tris.length + 2) + 16;
  for (let pass = 0; pass < maxPasses; pass++) {
    const owners = new Map<number, number[]>();
    for (let t = 0; t < tris.length; t++)
      for (let k = 0; k < 3; k++) {
        const key = edgeKey(tris[t]![k]!, tris[t]![(k + 1) % 3]!);
        const list = owners.get(key);
        if (list) list.push(t);
        else owners.set(key, [t]);
      }
    let flipped = false;
    const touched = new Array<boolean>(tris.length).fill(false);
    for (const [key, ts] of owners) {
      if (ts.length !== 2 || constraints.has(key) || touched[ts[0]!] || touched[ts[1]!]) continue;
      const t1 = tris[ts[0]!]!;
      const t2 = tris[ts[1]!]!;
      const e0 = Math.floor(key / 65536);
      const e1 = key % 65536;
      let k = 0;
      while (!((t1[k] === e0 || t1[k] === e1) && (t1[(k + 1) % 3] === e0 || t1[(k + 1) % 3] === e1))) k++;
      const a = t1[k]!;
      const b = t1[(k + 1) % 3]!;
      const c = t1[(k + 2) % 3]!;
      let d = t2[0]!;
      for (const v of t2) if (v !== a && v !== b) d = v;
      if (incircle(pts[a]!, pts[b]!, pts[c]!, pts[d]!) <= 1e-12) continue;
      if (cross(pts[c]!, pts[d]!, pts[a]!) >= 0 || cross(pts[c]!, pts[d]!, pts[b]!) <= 0) continue;
      tris[ts[0]!] = [c, a, d];
      tris[ts[1]!] = [c, d, b];
      touched[ts[0]!] = touched[ts[1]!] = true;
      flipped = true;
    }
    if (!flipped) return;
  }
}

/**
 * Constrained Delaunay triangulation of a simple polygon (the vertices of the outline): ear clipping gives n - 2
 * triangles using only the polygon's vertices, Lawson flips then make every interior edge locally Delaunay.
 * Returns vertex indices, three per triangle, counter-clockwise.
 */
export function triangulate(outline: readonly Pt[]): number[] {
  const pts = outline.map((p) => [p[0], p[1]] as Pt);
  const ring: number[] = [];
  for (let i = 0; i < pts.length; i++) {
    const last = ring[ring.length - 1];
    if (last !== undefined && pts[last]![0] === pts[i]![0] && pts[last]![1] === pts[i]![1]) continue;
    ring.push(i);
  }
  while (ring.length > 1 && pts[ring[0]!]![0] === pts[ring[ring.length - 1]!]![0] && pts[ring[0]!]![1] === pts[ring[ring.length - 1]!]![1]) ring.pop();
  if (ring.length < 3) return [];
  let twiceArea = 0;
  for (let i = 0; i < ring.length; i++) {
    const p = pts[ring[i]!]!;
    const q = pts[ring[(i + 1) % ring.length]!]!;
    twiceArea += p[0] * q[1] - q[0] * p[1];
  }
  if (twiceArea < 0) ring.reverse();
  const constraints = new Set<number>();
  for (let i = 0; i < ring.length; i++) constraints.add(edgeKey(ring[i]!, ring[(i + 1) % ring.length]!));
  const tris = clipEars(pts, ring);
  makeDelaunay(pts, tris, constraints);
  return tris.flat();
}

/** Area of a polygon (shoelace formula, absolute value). */
export function polygonArea(poly: readonly Pt[]): number {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]!;
    const q = poly[(i + 1) % poly.length]!;
    s += p[0] * q[1] - q[0] * p[1];
  }
  return Math.abs(s) / 2;
}

/** Sum of the areas of the triangles of an index list. */
export function trianglesArea(pts: readonly Pt[], idx: readonly number[]): number {
  let s = 0;
  for (let i = 0; i < idx.length; i += 3) s += Math.abs(cross(pts[idx[i]!]!, pts[idx[i + 1]!]!, pts[idx[i + 2]!]!)) / 2;
  return s;
}

// ---- phyllotaxis -----------------------------------------------------------------------------------

/** Centre of leaf (seed) i at divergence angle `alpha` (radians): radius sqrt(i), angle i alpha. */
export function vogel(i: number, alpha: number): Pt {
  const r = Math.sqrt(i + 0.5);
  return [r * Math.cos(i * alpha), r * Math.sin(i * alpha)];
}

/** Smallest distance between two of the n points r = sqrt(i + 1/2), theta = i alpha (the first quarter, near the centre, is ignored), over sqrt(pi) . */
function minSpacing(alpha: number, n: number): number {
  const xs = new Float64Array(n);
  const ys = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const p = vogel(i, alpha);
    xs[i] = p[0];
    ys[i] = p[1];
  }
  let worst = Infinity;
  for (let i = n >> 2; i < n; i++)
    for (let j = 0; j < n; j++) {
      if (j === i) continue;
      const d = (xs[i]! - xs[j]!) ** 2 + (ys[i]! - ys[j]!) ** 2;
      if (d < worst) worst = d;
    }
  return Math.sqrt(worst) / Math.sqrt(Math.PI);
}

/** The leaf counts a packing is judged at: an angle must keep the leaves apart for every one of them, as a growing plant needs. */
export const PACKING_COUNTS: readonly number[] = [50, 90, 150, 240];

/**
 * How evenly leaves fill the disc at divergence angle `alphaDegrees`: the smallest spacing between two leaf centres
 * (relative to the ideal sqrt(pi / n) of n points in a disc of that area), taken as the worst over several leaf counts.
 * Points on a few spokes (a turn fraction near a simple rational) crowd together and score low at some count; a rational
 * with a huge denominator can look good at one count but not at the others. The golden angle, whose turn fraction is the
 * hardest to approximate by fractions, stays good at all of them.
 */
export function packingQuality(alphaDegrees: number, counts: readonly number[] = PACKING_COUNTS): number {
  const alpha = (alphaDegrees * Math.PI) / 180;
  let worst = Infinity;
  for (const n of counts) worst = Math.min(worst, minSpacing(alpha, n));
  return worst;
}

/** Continued fraction convergents p/q of the turn fraction alpha / 360 with q <= maxDenominator. */
export function convergents(alphaDegrees: number, maxDenominator = 144): { p: number; q: number }[] {
  let x = alphaDegrees / 360;
  const out: { p: number; q: number }[] = [];
  let p0 = 0;
  let q0 = 1;
  let p1 = 1;
  let q1 = 0;
  for (let k = 0; k < 20; k++) {
    const a = Math.floor(x);
    const p2 = a * p1 + p0;
    const q2 = a * q1 + q0;
    if (q2 > maxDenominator) break;
    if (q2 > 0) out.push({ p: p2, q: q2 });
    p0 = p1;
    q0 = q1;
    p1 = p2;
    q1 = q2;
    const frac = x - a;
    if (frac < 1e-9) break;
    x = 1 / frac;
  }
  return out;
}
