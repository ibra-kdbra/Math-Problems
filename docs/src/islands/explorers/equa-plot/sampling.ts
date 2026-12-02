/**
 * Turning y = f(x) into polylines that look right on screen (src/sampling.cpp): a grid of one sample
 * per pixel, domain edges and jumps found by bisection, midpoint refinement until the polyline is
 * within 0.5 px of the curve, and exact clipping to a guard band around the view. Pieces are split at
 * NaN, infinities, poles and jumps instead of being joined by false vertical lines.
 */

export interface Viewport {
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
  widthPx: number;
  heightPx: number;
}

export interface SamplingOptions {
  samplesPerPixel: number;
  tolerancePx: number;
  maxRefinementDepth: number;
  refinementBudgetPerPoint: number;
  /** Width, relative to max(1, |x|), at which the jump search stops halving (0: neighbouring doubles). */
  jumpResolution: number;
}

export const DEFAULT_OPTIONS: SamplingOptions = {
  samplesPerPixel: 1,
  tolerancePx: 0.5,
  maxRefinementDepth: 10,
  refinementBudgetPerPoint: 32,
  jumpResolution: 0,
};

export interface Polyline {
  x: number[];
  y: number[];
}

export interface SampledCurve {
  pieces: Polyline[];
  gridPoints: number;
  evaluations: number;
}

const BISECTION_STEPS = 64;
const MAX_STRUCTURE_DEPTH = 48;
const ANALYSIS_BUDGET_PER_POINT = 128;
const PIXEL_CLAMP = 1e7;

const finite = Number.isFinite;
const midpoint = (a: number, b: number) => a + (b - a) * 0.5;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

interface Search {
  found: 'nothing' | 'hole' | 'jump';
  left: number;
  fLeft: number;
  right: number;
  fRight: number;
}

class Sampler {
  private pxPerX: number;
  private pxPerY: number;
  private yTolerance: number;
  private evaluations = 0;
  private refineBudget = 0;
  private analysisBudget = 0;
  private raw: Polyline[] = [];
  private open = false;

  constructor(
    private readonly f: (x: number) => number,
    private readonly view: Viewport,
    private readonly options: SamplingOptions,
  ) {
    this.pxPerX = view.widthPx / (view.xMax - view.xMin);
    this.pxPerY = view.heightPx / (view.yMax - view.yMin);
    this.yTolerance = options.tolerancePx / this.pxPerY;
  }

  run(): SampledCurve {
    const { view, options } = this;
    const columns = Math.max(1, Math.ceil(view.widthPx * options.samplesPerPixel));
    const n = columns + 1;
    const grid = n;
    this.refineBudget = Math.floor(grid * (1 + Math.max(0, options.refinementBudgetPerPoint)));
    this.analysisBudget = this.refineBudget + Math.floor(grid * ANALYSIS_BUDGET_PER_POINT);
    const xs = new Array<number>(n);
    const ys = new Array<number>(n);
    const span = view.xMax - view.xMin;
    for (let i = 0; i < n; i++) xs[i] = i + 1 === n ? view.xMax : view.xMin + span * (i / (grid - 1));
    for (let i = 0; i < n; i++) ys[i] = this.eval(xs[i]!);
    if (finite(ys[0]!)) this.startPiece(xs[0]!, ys[0]!);
    for (let i = 0; i + 1 < n; i++) this.traceEdge(xs[i]!, ys[i]!, xs[i + 1]!, ys[i + 1]!, 0);
    this.endPiece();
    const h = view.yMax - view.yMin;
    return { pieces: clipToBand(this.raw, view.yMin - h, view.yMax + h), gridPoints: n, evaluations: this.evaluations };
  }

  private eval(x: number): number {
    this.evaluations++;
    return this.f(x);
  }

  private refineAllowed() {
    return this.evaluations < this.refineBudget;
  }
  private analysisAllowed() {
    return this.evaluations < this.analysisBudget;
  }
  private pxX(x: number) {
    return (x - this.view.xMin) * this.pxPerX;
  }
  private pxY(y: number) {
    return clamp((y - this.view.yMin) * this.pxPerY, -PIXEL_CLAMP, PIXEL_CLAMP);
  }
  private side(y: number) {
    return y < this.view.yMin ? -1 : y > this.view.yMax ? 1 : 0;
  }
  private hiddenTogether(ya: number, yb: number) {
    const s = this.side(ya);
    return s !== 0 && s === this.side(yb);
  }

  private startPiece(x: number, y: number) {
    this.endPiece();
    this.raw.push({ x: [x], y: [y] });
    this.open = true;
  }

  private addPoint(x: number, y: number) {
    if (!this.open) {
      this.startPiece(x, y);
      return;
    }
    const p = this.raw[this.raw.length - 1]!;
    if (p.x[p.x.length - 1] === x) return;
    p.x.push(x);
    p.y.push(y);
  }

  private endPiece() {
    this.open = false;
  }

  /** Entry point for any interval, as in the C++ sampler. */
  private traceEdge(a: number, fa: number, b: number, fb: number, depth: number) {
    const finiteA = finite(fa);
    const finiteB = finite(fb);
    if (finiteA && finiteB) {
      this.traceFinite(a, fa, b, fb, depth);
      return;
    }
    if (!finiteA && !finiteB) return;
    if (depth >= MAX_STRUCTURE_DEPTH || !this.analysisAllowed()) {
      if (finiteA) this.endPiece();
      else this.startPiece(b, fb);
      return;
    }
    if (finiteA) {
      const [e, fe] = this.domainEdge(a, fa, b);
      if (e > a) this.traceFinite(a, fa, e, fe, depth + 1);
      this.endPiece();
    } else {
      const [e, fe] = this.domainEdge(b, fb, a);
      this.startPiece(e, fe);
      if (e < b) this.traceFinite(e, fe, b, fb, depth + 1);
    }
  }

  private traceFinite(a: number, fa: number, b: number, fb: number, depth: number) {
    if (depth < MAX_STRUCTURE_DEPTH && this.analysisAllowed() && this.mayJump(fa, fb)) {
      const s = this.findJump(a, fa, b, fb);
      if (s.found === 'hole') {
        this.traceEdge(a, fa, s.left, s.fLeft, depth + 1);
        this.traceEdge(s.left, s.fLeft, b, fb, depth + 1);
        return;
      }
      if (s.found === 'jump') {
        this.traceFinite(a, fa, s.left, s.fLeft, depth + 1);
        this.endPiece();
        this.startPiece(s.right, s.fRight);
        this.traceFinite(s.right, s.fRight, b, fb, depth + 1);
        return;
      }
    }
    this.traceSmooth(a, fa, b, fb, depth);
  }

  private traceSmooth(a: number, fa: number, b: number, fb: number, depth: number) {
    if (b > a && depth < this.options.maxRefinementDepth && this.refineAllowed()) {
      const m = midpoint(a, b);
      if (m > a && m < b) {
        const fm = this.eval(m);
        if (!finite(fm)) {
          this.traceEdge(a, fa, m, fm, depth + 1);
          this.traceEdge(m, fm, b, fb, depth + 1);
          return;
        }
        if (this.chordErrorPx(a, fa, m, fm, b, fb) > this.options.tolerancePx) {
          this.traceFinite(a, fa, m, fm, depth + 1);
          this.traceFinite(m, fm, b, fb, depth + 1);
          return;
        }
      }
    }
    this.addPoint(b, fb);
  }

  private mayJump(fa: number, fb: number) {
    return Math.abs(this.pxY(fb) - this.pxY(fa)) > 2 * this.options.tolerancePx && !this.hiddenTogether(fa, fb);
  }

  private findJump(a0: number, fa0: number, b0: number, fb0: number): Search {
    let a = a0;
    let fa = fa0;
    let b = b0;
    let fb = fb0;
    const lo = a0;
    const hi = b0;
    let coarse = false;
    const none: Search = { found: 'nothing', left: 0, fLeft: 0, right: 0, fRight: 0 };
    for (let step = 0; step < BISECTION_STEPS; step++) {
      if (Math.abs(fb - fa) <= this.yTolerance || this.hiddenTogether(fa, fb)) return none;
      if (b - a <= this.options.jumpResolution * Math.max(1, Math.abs(a))) {
        coarse = true;
        break;
      }
      const m = midpoint(a, b);
      if (!(m > a && m < b)) break;
      const fm = this.eval(m);
      if (!finite(fm)) return { found: 'hole', left: m, fLeft: fm, right: m, fRight: fm };
      if (Math.abs(fm - fa) >= Math.abs(fb - fm)) {
        b = m;
        fb = fm;
      } else {
        a = m;
        fa = fm;
      }
    }
    if (coarse) {
      const w = b - a;
      const left = this.widen(Math.max(lo, a - w), a, fa);
      const right = this.widen(Math.min(hi, b + w), b, fb);
      [a, fa] = left;
      [b, fb] = right;
    }
    return { found: 'jump', left: a, fLeft: fa, right: b, fRight: fb };
  }

  private widen(target: number, end: number, fEnd: number): [number, number] {
    if (target === end) return [end, fEnd];
    const fTarget = this.eval(target);
    return finite(fTarget) ? [target, fTarget] : [end, fEnd];
  }

  private domainEdge(insideIn: number, fInsideIn: number, outsideIn: number): [number, number] {
    let inside = insideIn;
    let fInside = fInsideIn;
    let outside = outsideIn;
    for (let step = 0; step < BISECTION_STEPS; step++) {
      const m = midpoint(inside, outside);
      if (m === inside || m === outside) break;
      const fm = this.eval(m);
      if (finite(fm)) {
        inside = m;
        fInside = fm;
      } else {
        outside = m;
      }
    }
    return [inside, fInside];
  }

  private chordErrorPx(a: number, fa: number, m: number, fm: number, b: number, fb: number) {
    if (this.hiddenTogether(fa, fb) && this.side(fm) === this.side(fa)) return 0;
    const ax = this.pxX(a);
    const ay = this.pxY(fa);
    const bx = this.pxX(b);
    const by = this.pxY(fb);
    const mx = this.pxX(m);
    const my = this.pxY(fm);
    const dx = bx - ax;
    const dy = by - ay;
    const length = Math.hypot(dx, dy);
    if (length === 0) return Math.hypot(mx - ax, my - ay);
    return Math.abs(dx * (my - ay) - dy * (mx - ax)) / length;
  }
}

/** Clips each piece to y in [lo, hi]: where it leaves the band it ends exactly at the edge. */
export function clipToBand(raw: Polyline[], lo: number, hi: number): Polyline[] {
  const out: Polyline[] = [];
  const inside = (y: number) => y >= lo && y <= hi;
  for (const piece of raw) {
    let current: Polyline = { x: [], y: [] };
    const flush = () => {
      if (current.x.length >= 2) out.push(current);
      current = { x: [], y: [] };
    };
    const push = (x: number, y: number) => {
      const n = current.x.length;
      if (n > 0 && current.x[n - 1] === x && current.y[n - 1] === y) return;
      current.x.push(x);
      current.y.push(y);
    };
    for (let i = 0; i + 1 < piece.x.length; i++) {
      const x0 = piece.x[i]!;
      const y0 = piece.y[i]!;
      const x1 = piece.x[i + 1]!;
      const y1 = piece.y[i + 1]!;
      const in0 = inside(y0);
      const in1 = inside(y1);
      if (!in0 && !in1 && ((y0 < lo && y1 < lo) || (y0 > hi && y1 > hi))) {
        flush();
        continue;
      }
      const cross = (edge: number) => {
        const t = clamp((edge - y0) / (y1 - y0), 0, 1);
        return x0 + t * (x1 - x0);
      };
      if (in0) {
        if (current.x.length === 0) push(x0, y0);
      } else {
        flush();
        const edge = y0 < lo ? lo : hi;
        push(cross(edge), edge);
      }
      if (in1) {
        push(x1, y1);
      } else {
        const edge = y1 < lo ? lo : hi;
        push(cross(edge), edge);
        flush();
      }
    }
    flush();
  }
  return out;
}

export function sampleFunction(f: (x: number) => number, view: Viewport, options: Partial<SamplingOptions> = {}): SampledCurve {
  const o = { ...DEFAULT_OPTIONS, ...options };
  const usable =
    finite(view.xMin) && finite(view.xMax) && finite(view.yMin) && finite(view.yMax) && view.xMax > view.xMin && view.yMax > view.yMin && view.widthPx > 0 && view.heightPx > 0;
  if (!usable || !(o.samplesPerPixel > 0) || !(o.tolerancePx > 0)) return { pieces: [], gridPoints: 0, evaluations: 0 };
  return new Sampler(f, view, o).run();
}

/** cbrt(machine epsilon) = cbrt(2^-52). */
export const DIFFERENCE_STEP = 6.0554544523933395e-6;
export const DERIVATIVE_JUMP_RESOLUTION = 4 * DIFFERENCE_STEP;

/** Central difference with h = DIFFERENCE_STEP * max(1, |x|), divided by the spacing actually represented. */
export function centralDifference(f: (x: number) => number, x: number): number {
  const h = DIFFERENCE_STEP * Math.max(1, Math.abs(x));
  const right = x + h;
  const left = x - h;
  return (f(right) - f(left)) / (right - left);
}

/** The y range showing the bulk of the curves: the lowest and highest `trim` do not count (src/view.cpp). */
export function robustYRange(curves: Polyline[][], xMin: number, xMax: number, trim = 0.02, margin = 0.08): [number, number] | null {
  const values: number[] = [];
  for (const pieces of curves) for (const piece of pieces) for (let i = 0; i < piece.x.length; i++) if (piece.x[i]! >= xMin && piece.x[i]! <= xMax && finite(piece.y[i]!)) values.push(piece.y[i]!);
  if (values.length === 0) return null;
  values.sort((a, b) => a - b);
  const t = clamp(trim, 0, 0.49);
  const last = values.length - 1;
  const lo = Math.floor(t * last);
  const hi = last - lo;
  const low = values[lo]!;
  const high = values[hi]!;
  if (!(high > low)) {
    const scale = Math.max(1, 0.1 * Math.abs(low));
    return [low - scale, low + scale];
  }
  const pad = margin * (high - low);
  return [low - pad, high + pad];
}
