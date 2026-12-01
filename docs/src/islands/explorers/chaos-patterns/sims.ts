/**
 * The four simulations behind the Chaos Patterns explorer. Each owns its state and a raster; the
 * component calls `advance` every frame and `toImage` to paint. No DOM access.
 */
import {
  FERN_BOX,
  FERN_MAPS,
  Raster,
  cumulative,
  fernProbabilities,
  fitView,
  makeRng,
  polygonVertices,
  shipColour,
  shipSmooth,
  tinkerStep,
  TINKER_START,
  type Box,
  type ProbabilityRule,
  type TinkerParams,
  type ViewRect,
} from './chaos';

export type RGB = [number, number, number];

// ---- Fern -------------------------------------------------------------------------------------------------

export class FernSim {
  readonly raster: Raster;
  x = 0;
  y = 0;
  steps = 0;
  usage = [0, 0, 0, 0];
  private rng: () => number;
  private thresholds: number[];
  private scale: number;
  private ox: number;
  private oy: number;

  constructor(
    w: number,
    h: number,
    readonly rule: ProbabilityRule,
    readonly byMap: boolean,
    seed = 1,
  ) {
    this.raster = new Raster(w, h);
    this.rng = makeRng(seed);
    this.thresholds = cumulative(fernProbabilities(rule));
    const mx = 0.05;
    const bw = FERN_BOX.maxX - FERN_BOX.minX;
    const bh = FERN_BOX.maxY - FERN_BOX.minY;
    this.scale = Math.min(w / (bw * (1 + 2 * mx)), h / (bh * (1 + 2 * mx)));
    this.ox = w / 2 - ((FERN_BOX.minX + FERN_BOX.maxX) / 2) * this.scale;
    this.oy = h / 2 + ((FERN_BOX.minY + FERN_BOX.maxY) / 2) * this.scale;
  }

  advance(n: number) {
    const { rng, thresholds, raster, scale, ox, oy } = this;
    let x = this.x;
    let y = this.y;
    for (let i = 0; i < n; i++) {
      const r = rng();
      const k = r < thresholds[0]! ? 0 : r < thresholds[1]! ? 1 : r < thresholds[2]! ? 2 : 3;
      const m = FERN_MAPS[k]!;
      const nx = m.a * x + m.b * y + m.e;
      y = m.c * x + m.d * y + m.f;
      x = nx;
      this.usage[k]!++;
      raster.plot(ox + x * scale, oy - y * scale, this.byMap ? k : 1);
    }
    this.x = x;
    this.y = y;
    this.steps += n;
  }
}

// ---- Chaos game on a polygon -------------------------------------------------------------------------------

export class GasketSim {
  readonly raster: Raster;
  readonly vertices: { x: number; y: number }[];
  x: number;
  y: number;
  steps = 0;
  /** Every point drawn so far was inside the polygon's hull (tolerance of a pixel). */
  private rng: () => number;
  private last = 0;
  readonly lastCounts: number[];

  constructor(
    w: number,
    h: number,
    readonly n: number,
    readonly jump: number,
    readonly colourBy: 'position' | 'vertex',
    seed = 1,
  ) {
    this.raster = new Raster(w, h, colourBy === 'position');
    this.vertices = polygonVertices(n);
    this.rng = makeRng(seed);
    this.lastCounts = new Array(n).fill(0);
    const v0 = this.vertices[Math.floor(this.rng() * n)]!;
    this.x = v0.x;
    this.y = v0.y;
  }

  /** Pixel of a unit-square point, a square canvas fitted into w x h. */
  private px(x: number, side: number, offX: number) {
    return offX + x * side;
  }

  advance(count: number) {
    const { rng, vertices, raster, n, jump } = this;
    const side = Math.min(raster.w, raster.h);
    const offX = (raster.w - side) / 2;
    const offY = (raster.h - side) / 2;
    let x = this.x;
    let y = this.y;
    for (let i = 0; i < count; i++) {
      const k = Math.floor(rng() * n);
      const v = vertices[k]!;
      x += (v.x - x) * jump;
      y += (v.y - y) * jump;
      this.last = k;
      this.lastCounts[k]!++;
      const sx = this.px(x, side, offX);
      const sy = offY + (1 - y) * side;
      if (this.colourBy === 'vertex') raster.plot(sx, sy, k % 8);
      else {
        // The project's gradient: red grows with the column, green with the row, blue with their product.
        const fx = Math.min(1, Math.max(0, (sx - offX) / side));
        const fy = Math.min(1, Math.max(0, (sy - offY) / side));
        raster.plotRgb(sx, sy, Math.floor(fx * 255), Math.floor(fy * 255), Math.floor(fx * fy * 255));
      }
    }
    this.x = x;
    this.y = y;
    this.steps += count;
  }

  get lastVertex() {
    return this.last;
  }
}

// ---- Tinkerbell map -----------------------------------------------------------------------------------------------

export class TinkerSim {
  readonly raster: Raster;
  readonly xs: Float32Array;
  readonly ys: Float32Array;
  count = 0;
  diverged = false;
  zoom = 1;
  panX = 0;
  panY = 0;
  box: Box;
  private x = TINKER_START.x;
  private y = TINKER_START.y;

  constructor(
    w: number,
    h: number,
    readonly params: TinkerParams,
    readonly capacity: number,
  ) {
    this.raster = new Raster(w, h);
    this.xs = new Float32Array(capacity);
    this.ys = new Float32Array(capacity);
    this.box = this.measure();
  }

  /** Bounding box of a long run of the orbit, so that the view fits the whole attractor from the start. */
  private measure(): Box {
    let x = TINKER_START.x;
    let y = TINKER_START.y;
    const box: Box = { minX: x, maxX: x, minY: y, maxY: y };
    for (let i = 0; i < 20000; i++) {
      [x, y] = tinkerStep(x, y, this.params);
      if (!Number.isFinite(x) || Math.abs(x) > 1e6 || Math.abs(y) > 1e6) break;
      if (x < box.minX) box.minX = x;
      if (x > box.maxX) box.maxX = x;
      if (y < box.minY) box.minY = y;
      if (y > box.maxY) box.maxY = y;
    }
    return box;
  }

  get view(): ViewRect {
    return fitView(this.box, this.raster.w / this.raster.h, 0.05, this.zoom, this.panX, this.panY);
  }

  private plotIndex(i: number, v: ViewRect) {
    const { raster } = this;
    const sx = ((this.xs[i]! - v.left) / (v.right - v.left)) * raster.w;
    const sy = (1 - (this.ys[i]! - v.bottom) / (v.top - v.bottom)) * raster.h;
    const tint = Math.min(255, Math.floor((i / Math.max(1, this.capacity - 1)) * 255));
    // A point covers 2 x 2 raster pixels on large canvases so that the thin curves stay visible.
    raster.plot(sx, sy, tint, true);
    if (raster.w > 600) {
      raster.plot(sx + 1, sy, tint, true);
      raster.plot(sx, sy + 1, tint, true);
      raster.plot(sx + 1, sy + 1, tint, true);
    }
  }

  advance(n: number) {
    if (this.diverged) return;
    const v = this.view;
    for (let i = 0; i < n && this.count < this.capacity; i++) {
      const k = this.count++;
      this.xs[k] = this.x;
      this.ys[k] = this.y;
      this.plotIndex(k, v);
      [this.x, this.y] = tinkerStep(this.x, this.y, this.params);
      if (!Number.isFinite(this.x) || Math.abs(this.x) > 1e6 || Math.abs(this.y) > 1e6) {
        this.diverged = true;
        break;
      }
    }
  }

  /** Draw the stored orbit again after the view changed. */
  replot() {
    this.raster.clear();
    const v = this.view;
    for (let i = 0; i < this.count; i++) this.plotIndex(i, v);
  }

  /** Orbit point index i (for tests and readouts). */
  point(i: number): [number, number] {
    return [this.xs[i]!, this.ys[i]!];
  }
}

// ---- Burning Ship (coarse-to-fine escape-time rendering) --------------------------------------------------------------

export interface ShipView {
  cx: number;
  cy: number;
  /** Half of the shorter side, as in the C++ image of [-2, 2]^2. */
  half: number;
}
export const SHIP_HOME: ShipView = { cx: 0, cy: 0, half: 2 };

export class ShipSim {
  readonly data: Uint8ClampedArray;
  private step = 8;
  private pos = 0;
  done = false;
  /** Pixels evaluated so far. */
  evaluated = 0;
  constructor(
    readonly w: number,
    readonly h: number,
    readonly view: ShipView,
    readonly maxIter: number,
  ) {
    this.data = new Uint8ClampedArray(w * h * 4);
    for (let k = 3; k < this.data.length; k += 4) this.data[k] = 255;
  }

  /** The point c under pixel (px, py): the imaginary axis points down, so the ship stands upright. */
  pointAt(px: number, py: number): [number, number] {
    const unit = (2 * this.view.half) / Math.min(this.w, this.h);
    return [this.view.cx + (px - this.w / 2) * unit, this.view.cy + (py - this.h / 2) * unit];
  }

  /** Evaluates pixels for about `ms` milliseconds, finest pass last. Returns true while work remains. */
  advance(ms: number): boolean {
    if (this.done) return false;
    const { w, h, data, maxIter } = this;
    const deadline = performance.now() + ms;
    let counter = 0;
    while (!this.done) {
      const s = this.step;
      const cols = Math.ceil(w / s);
      const rows = Math.ceil(h / s);
      const total = cols * rows;
      while (this.pos < total) {
        const gx = this.pos % cols;
        const gy = (this.pos / cols) | 0;
        this.pos++;
        // Points already computed in the coarser pass (both coordinates even in grid units) are skipped.
        if (s < 8 && gx % 2 === 0 && gy % 2 === 0) continue;
        const px = gx * s;
        const py = gy * s;
        const [cr, ci] = this.pointAt(px + s / 2, py + s / 2);
        const colour = shipColour(shipSmooth(cr, ci, maxIter), maxIter);
        const r = colour ? colour[0] : 0;
        const g = colour ? colour[1] : 0;
        const b = colour ? colour[2] : 0;
        for (let yy = py; yy < Math.min(h, py + s); yy++) {
          for (let xx = px; xx < Math.min(w, px + s); xx++) {
            const o = (yy * w + xx) * 4;
            data[o] = r;
            data[o + 1] = g;
            data[o + 2] = b;
          }
        }
        this.evaluated++;
        if ((++counter & 63) === 0 && performance.now() > deadline) return true;
      }
      if (this.step === 1) {
        this.done = true;
        return false;
      }
      this.step >>= 1;
      this.pos = 0;
    }
    return false;
  }

  get progress(): number {
    return this.done ? 1 : Math.min(0.99, this.evaluated / (this.w * this.h));
  }
}
