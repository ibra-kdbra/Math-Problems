/**
 * The mathematics of Math_Chaos/Particle_Life in plain TypeScript (no DOM): the force laws, the
 * interaction-matrix presets, the cell grid and the semi-implicit Euler step on a torus (or a box).
 * Everything is a function of its inputs and a seed, so a run is reproducible.
 */
import { mulberry32 } from '../_dynamics/rng';

// ---- force laws -------------------------------------------------------------------------------

export const R_MIN = 0.02;
export const PLANET_STRENGTH = 0.01;

export type LawId = 'classic' | 'smooth' | 'swirl' | 'inverse' | 'inverse-square' | 'rotator' | 'rotator-attract' | 'planets';

export const LAWS: readonly { id: LawId; name: string; note: string }[] = [
  { id: 'classic', name: 'classic', note: 'Core repulsion, then a tent of height a.' },
  { id: 'smooth', name: 'smooth', note: 'The tent replaced by a half sine wave.' },
  { id: 'swirl', name: 'swirl', note: 'Only the core pushes along the line; the tent acts sideways, so clusters rotate.' },
  { id: 'inverse', name: 'inverse', note: 'The classic force divided by r: longer reach, strong close up.' },
  { id: 'inverse-square', name: 'inverse-square', note: 'The classic force divided by r squared.' },
  { id: 'rotator', name: 'rotator', note: 'A sideways force a(1 - r) on top of the core.' },
  { id: 'rotator-attract', name: 'rotator-attract', note: 'A pull of strength 1 - r turned by 180 degrees times a.' },
  { id: 'planets', name: 'planets', note: 'Inverse-square gravity that ignores the matrix.' },
];

/** r / beta - 1: -1 at contact, 0 at beta. */
export const core = (r: number, beta: number): number => r / beta - 1;
/** Triangle on [beta, 1] with height 1 at the midpoint (1 + beta) / 2. */
export const tent = (r: number, beta: number): number => 1 - Math.abs(2 * r - 1 - beta) / (1 - beta);

/** Radial force along the unit vector towards the neighbour (positive pulls), r = d / rmax in [0, 1). */
export function radial(law: LawId, r: number, a: number, beta: number): number {
  if (r >= 1) return 0;
  switch (law) {
    case 'classic':
      return r < beta ? core(r, beta) : a * tent(r, beta);
    case 'smooth':
      return r < beta ? core(r, beta) : a * Math.sin((Math.PI * (r - beta)) / (1 - beta));
    case 'swirl':
    case 'rotator':
      return r < beta ? core(r, beta) : 0;
    case 'inverse':
      return (r < beta ? core(r, beta) : a * tent(r, beta)) / Math.max(r, R_MIN);
    case 'inverse-square': {
      const q = Math.max(r, R_MIN);
      return (r < beta ? core(r, beta) : a * tent(r, beta)) / (q * q);
    }
    case 'rotator-attract':
      return (1 - r) * Math.cos(Math.PI * a) + (r < beta ? 2 * core(r, beta) : 0);
    case 'planets': {
      const q = Math.max(r, R_MIN);
      return PLANET_STRENGTH / (q * q);
    }
  }
}

/** Tangential force along the unit vector towards the neighbour turned by +90 degrees. */
export function tangential(law: LawId, r: number, a: number, beta: number): number {
  if (r >= 1) return 0;
  switch (law) {
    case 'swirl':
      return r >= beta ? a * tent(r, beta) : 0;
    case 'rotator':
      return a * (1 - r);
    case 'rotator-attract':
      return (1 - r) * Math.sin(Math.PI * a);
    default:
      return 0;
  }
}

export const hasTangential = (law: LawId): boolean => law === 'swirl' || law === 'rotator' || law === 'rotator-attract';

// ---- interaction matrix presets -----------------------------------------------------------------

export type MatrixPresetId = 'random' | 'symmetric' | 'chains' | 'chains-2' | 'chains-3' | 'snakes' | 'predator-prey' | 'cells' | 'zero';

export const MATRIX_PRESETS: readonly { id: MatrixPresetId; name: string }[] = [
  { id: 'random', name: 'random' },
  { id: 'symmetric', name: 'symmetric' },
  { id: 'chains', name: 'chains' },
  { id: 'chains-2', name: 'chains-2' },
  { id: 'chains-3', name: 'chains-3' },
  { id: 'snakes', name: 'snakes' },
  { id: 'predator-prey', name: 'predator-prey' },
  { id: 'cells', name: 'cells' },
  { id: 'zero', name: 'zero' },
];

/** An n x n matrix (row-major, row = the type that feels the force) made by the recipe. */
export function makeMatrix(preset: MatrixPresetId, n: number, rand: () => number): Float32Array {
  const m = new Float32Array(n * n);
  const uniform = (lo: number, hi: number) => lo + (hi - lo) * rand();
  const set = (i: number, j: number, v: number) => {
    m[i * n + j] = v;
  };
  const mod = (a: number) => ((a % n) + n) % n;
  switch (preset) {
    case 'random':
      for (let i = 0; i < n * n; i++) m[i] = uniform(-1, 1);
      break;
    case 'symmetric':
      for (let i = 0; i < n; i++)
        for (let j = i; j < n; j++) {
          const v = uniform(-1, 1);
          set(i, j, v);
          set(j, i, v);
        }
      break;
    case 'chains':
      for (let i = 0; i < n; i++)
        for (let j = 0; j < n; j++) {
          const step = mod(j - i);
          set(i, j, step === 0 ? 1 : step === 1 || step === n - 1 ? 0.4 : -0.3);
        }
      break;
    case 'chains-2':
      for (let i = 0; i < n; i++) {
        set(i, i, 0.8);
        if (n > 2) {
          set(i, (i + 1) % n, 0.6);
          set(i, (i + n - 1) % n, -0.6);
        } else if (n === 2) set(i, 1 - i, i === 0 ? 0.6 : -0.6);
      }
      break;
    case 'chains-3':
      for (let i = 0; i < n; i++)
        for (let j = 0; j < n; j++) {
          const step = mod(j - i);
          set(i, j, step === 0 ? uniform(0.5, 1) : step === 1 || step === n - 1 ? uniform(0.2, 0.7) : uniform(-0.4, 0.05));
        }
      break;
    case 'snakes':
      for (let i = 0; i < n; i++) {
        set(i, i, 1);
        if (n > 1) set(i, (i + 1) % n, 0.25);
      }
      break;
    case 'predator-prey':
      for (let i = 0; i < n; i++) {
        set(i, i, 0.3);
        if (n > 1) {
          const prey = (i + 1) % n;
          set(i, prey, 0.8);
          set(prey, i, -0.8);
        }
      }
      break;
    case 'cells':
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) set(i, j, i === j ? uniform(0.6, 1) : uniform(-0.5, 0.1));
      break;
    case 'zero':
      break;
  }
  return m;
}

// ---- the simulation -----------------------------------------------------------------------------

export interface Params {
  /** Interaction radius in world units (the world is the unit square). */
  rmax: number;
  /** Repulsion radius as a fraction of rmax. */
  beta: number;
  /** Friction half-life in seconds. */
  halfLife: number;
  /** Force scale k in 1 / s^2. */
  forceScale: number;
  /** Time step in seconds. */
  dt: number;
  wrap: boolean;
  law: LawId;
}

export const DEFAULT_PARAMS: Params = { rmax: 0.03, beta: 0.3, halfLife: 0.04, forceScale: 40, dt: 0.01, wrap: true, law: 'classic' };

export type LayoutId = 'uniform' | 'centered' | 'disc' | 'ring';

export interface Config {
  count: number;
  types: number;
  seed: number;
  layout: LayoutId;
}

export interface Brush {
  x: number;
  y: number;
  radius: number;
  /** Acceleration at the centre (world units per second squared), positive pushes away. */
  strength: number;
}

/** Shortest signed displacement from a to b on a circle of circumference size. */
export function torusDelta(a: number, b: number, size = 1): number {
  const d = b - a;
  return d - size * Math.round(d / size);
}

/** Wraps v into [0, size). */
export function wrapCoord(v: number, size = 1): number {
  let w = v % size;
  if (w < 0) w += size;
  if (w >= size) w = 0;
  return w;
}

export class Life {
  count = 0;
  types = 0;
  x = new Float64Array(0);
  y = new Float64Array(0);
  vx = new Float64Array(0);
  vy = new Float64Array(0);
  type = new Uint8Array(0);
  params: Params = { ...DEFAULT_PARAMS };
  matrix: Float32Array<ArrayBufferLike> = new Float32Array(0);
  time = 0;
  steps = 0;
  private ax = new Float64Array(0);
  private ay = new Float64Array(0);
  private cellOf = new Int32Array(0);
  private order = new Int32Array(0);
  private starts = new Int32Array(0);
  grid = 1;

  /** Places the particles (see Layout.java: uniform, centred Gaussian-like blob, disc, ring) with random types. */
  configure(cfg: Config, matrix: Float32Array) {
    const n = cfg.count;
    this.count = n;
    this.types = cfg.types;
    this.matrix = matrix;
    this.x = new Float64Array(n);
    this.y = new Float64Array(n);
    this.vx = new Float64Array(n);
    this.vy = new Float64Array(n);
    this.type = new Uint8Array(n);
    this.ax = new Float64Array(n);
    this.ay = new Float64Array(n);
    this.cellOf = new Int32Array(n);
    this.order = new Int32Array(n);
    this.time = 0;
    this.steps = 0;
    const rand = mulberry32(cfg.seed);
    for (let i = 0; i < n; i++) {
      let px: number;
      let py: number;
      if (cfg.layout === 'uniform') {
        px = rand();
        py = rand();
      } else {
        const a = 2 * Math.PI * rand();
        const rad = cfg.layout === 'ring' ? 0.3 + 0.02 * rand() : cfg.layout === 'disc' ? 0.35 * Math.sqrt(rand()) : 0.12 * Math.sqrt(-2 * Math.log(Math.max(rand(), 1e-9)));
        px = 0.5 + rad * Math.cos(a);
        py = 0.5 + rad * Math.sin(a);
      }
      this.x[i] = wrapCoord(px);
      this.y[i] = wrapCoord(py);
      this.type[i] = Math.floor(rand() * cfg.types);
    }
  }

  setMatrix(matrix: Float32Array) {
    this.matrix = matrix;
  }

  /** Per-step velocity retention 2^(-dt / halfLife). */
  damping(): number {
    return Math.pow(2, -this.params.dt / this.params.halfLife);
  }

  /** Sorts the particles into a G x G grid of cells at least rmax wide (counting sort). */
  private buildGrid() {
    const g = Math.max(1, Math.min(512, Math.floor(1 / this.params.rmax)));
    this.grid = g;
    const cells = g * g;
    if (this.starts.length !== cells + 1) this.starts = new Int32Array(cells + 1);
    const starts = this.starts;
    starts.fill(0);
    for (let i = 0; i < this.count; i++) {
      const cx = Math.min(g - 1, Math.floor(this.x[i]! * g));
      const cy = Math.min(g - 1, Math.floor(this.y[i]! * g));
      const c = cy * g + cx;
      this.cellOf[i] = c;
      starts[c + 1]!++;
    }
    for (let c = 0; c < cells; c++) starts[c + 1]! += starts[c]!;
    const fill = new Int32Array(cells);
    for (let i = 0; i < this.count; i++) {
      const c = this.cellOf[i]!;
      this.order[starts[c]! + fill[c]!++] = i;
    }
  }

  /** The dimensionless force sums (before the factor k rmax) for every particle, from the current positions. */
  computeAccelerations() {
    this.buildGrid();
    const { x, y, type, ax, ay, order, starts, matrix, types, count } = this;
    const { rmax, beta, wrap, law } = this.params;
    const g = this.grid;
    const invR = 1 / rmax;
    const r2Max = rmax * rmax;
    const sideways = hasTangential(law);
    const cells = g < 3 ? 1 : 0;
    for (let i = 0; i < count; i++) {
      const xi = x[i]!;
      const yi = y[i]!;
      const row = type[i]! * types;
      const c = this.cellOf[i]!;
      const cx = c % g;
      const cy = (c - cx) / g;
      let fx = 0;
      let fy = 0;
      const visit = (from: number, to: number) => {
        for (let q = from; q < to; q++) {
          const j = order[q]!;
          if (j === i) continue;
          let dx = x[j]! - xi;
          let dy = y[j]! - yi;
          if (wrap) {
            if (dx > 0.5) dx -= 1;
            else if (dx < -0.5) dx += 1;
            if (dy > 0.5) dy -= 1;
            else if (dy < -0.5) dy += 1;
          }
          const d2 = dx * dx + dy * dy;
          if (d2 >= r2Max) continue;
          const d = Math.sqrt(d2);
          let ux: number;
          let uy: number;
          if (d > 0) {
            ux = dx / d;
            uy = dy / d;
          } else {
            const angle = 2 * Math.PI * (0.6180339887 * Math.min(i, j) + 0.3247179572 * Math.max(i, j));
            const sign = i < j ? 1 : -1;
            ux = sign * Math.cos(angle);
            uy = sign * Math.sin(angle);
          }
          const r = d * invR;
          const a = matrix[row + type[j]!]!;
          const rad = radial(law, r, a, beta);
          fx += rad * ux;
          fy += rad * uy;
          if (sideways) {
            const t = tangential(law, r, a, beta);
            fx -= t * uy;
            fy += t * ux;
          }
        }
      };
      if (cells) {
        visit(0, count);
      } else {
        for (let oy = -1; oy <= 1; oy++) {
          let ny = cy + oy;
          if (ny < 0 || ny >= g) {
            if (!wrap) continue;
            ny = (ny + g) % g;
          }
          for (let ox = -1; ox <= 1; ox++) {
            let nx = cx + ox;
            if (nx < 0 || nx >= g) {
              if (!wrap) continue;
              nx = (nx + g) % g;
            }
            const cell = ny * g + nx;
            visit(starts[cell]!, starts[cell + 1]!);
          }
        }
      }
      ax[i] = fx;
      ay[i] = fy;
    }
  }

  /** One step: v <- 2^(-dt/halfLife) v + k rmax dt F, x <- x + v dt (all accelerations from the old positions). */
  step(brush: Brush | null = null) {
    this.computeAccelerations();
    const { dt, forceScale, rmax, wrap } = this.params;
    const damping = this.damping();
    const gain = forceScale * rmax * dt;
    const { x, y, vx, vy, ax, ay, count } = this;
    for (let i = 0; i < count; i++) {
      let nvx = vx[i]! * damping + ax[i]! * gain;
      let nvy = vy[i]! * damping + ay[i]! * gain;
      if (brush) {
        let dx = x[i]! - brush.x;
        let dy = y[i]! - brush.y;
        if (wrap) {
          dx -= Math.round(dx);
          dy -= Math.round(dy);
        }
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d < brush.radius && d > 1e-9) {
          const w = (1 - d / brush.radius) * brush.strength * dt;
          nvx += (dx / d) * w;
          nvy += (dy / d) * w;
        }
      }
      vx[i] = nvx;
      vy[i] = nvy;
      let px = x[i]! + nvx * dt;
      let py = y[i]! + nvy * dt;
      if (wrap) {
        px = wrapCoord(px);
        py = wrapCoord(py);
      } else {
        if (px < 0) {
          px = -px;
          vx[i] = -vx[i]!;
        } else if (px > 1) {
          px = 2 - px;
          vx[i] = -vx[i]!;
        }
        if (py < 0) {
          py = -py;
          vy[i] = -vy[i]!;
        } else if (py > 1) {
          py = 2 - py;
          vy[i] = -vy[i]!;
        }
        px = Math.min(1, Math.max(0, px));
        py = Math.min(1, Math.max(0, py));
      }
      x[i] = px;
      y[i] = py;
    }
    this.steps++;
    this.time += dt;
  }

  /** Mean speed over all particles. */
  meanSpeed(): number {
    let s = 0;
    for (let i = 0; i < this.count; i++) s += Math.hypot(this.vx[i]!, this.vy[i]!);
    return this.count ? s / this.count : 0;
  }

  /** Writes x, y, vx, vy, type of every particle into `out` (5 floats each). */
  pack(out: Float32Array) {
    for (let i = 0; i < this.count; i++) {
      const o = 5 * i;
      out[o] = this.x[i]!;
      out[o + 1] = this.y[i]!;
      out[o + 2] = this.vx[i]!;
      out[o + 3] = this.vy[i]!;
      out[o + 4] = this.type[i]!;
    }
  }
}

// ---- colour palettes ----------------------------------------------------------------------------

export type Rgb = [number, number, number];

function hsv(h: number, s: number, v: number): Rgb {
  const c = (n: number) => v * (1 - s * Math.max(0, Math.min(1, Math.min(((n + h * 6) % 6), 4 - ((n + h * 6) % 6)))));
  return [c(5), c(3), c(1)];
}

function oklch(l: number, c: number, h: number): Rgb {
  const a = c * Math.cos(h);
  const b = c * Math.sin(h);
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const lin: Rgb = [4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_, -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_, -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_];
  const enc = (v: number) => {
    const u = Math.max(0, Math.min(1, v));
    return u <= 0.0031308 ? 12.92 * u : 1.055 * u ** (1 / 2.4) - 0.055;
  };
  return [enc(lin[0]), enc(lin[1]), enc(lin[2])];
}

const MAPS: Record<string, number[][]> = {
  neon: [[255, 60, 120], [255, 210, 60], [60, 255, 140], [60, 180, 255], [180, 60, 255]],
  ember: [[210, 40, 50], [255, 100, 40], [255, 160, 40], [255, 215, 90], [255, 245, 190]],
  lagoon: [[50, 110, 255], [40, 190, 255], [50, 235, 205], [130, 250, 140], [225, 255, 120]],
  candy: [[255, 120, 180], [195, 125, 255], [120, 170, 255], [115, 245, 215], [255, 235, 125], [255, 155, 105]],
  meadow: [[70, 170, 80], [150, 210, 70], [235, 215, 95], [200, 140, 70], [125, 205, 175]],
  'okabe-ito': [[230, 159, 0], [86, 180, 233], [0, 158, 115], [240, 228, 66], [0, 114, 178], [213, 94, 0], [204, 121, 167]],
  'rainbow-sunset': [[255, 94, 98], [255, 153, 102], [255, 206, 84], [255, 128, 150], [214, 93, 177], [132, 94, 194], [75, 90, 168], [30, 60, 120]],
};

export const PALETTES: readonly { id: string; name: string }[] = [
  { id: 'hue-wheel', name: 'hue wheel' },
  { id: 'perceptual', name: 'perceptual' },
  ...Object.keys(MAPS).map((id) => ({ id, name: id })),
];

/** Colour of type i of n: the palette at t = (i + 1/2) / n (named palettes interpolate between their colours). */
export function typeColour(palette: string, i: number, n: number): Rgb {
  const t = (i + 0.5) / n;
  if (palette === 'hue-wheel') return hsv(t, 0.75, 1);
  if (palette === 'perceptual') return oklch(0.78, 0.13, 2 * Math.PI * t + 0.35);
  const map = MAPS[palette] ?? MAPS.neon!;
  const pos = t * (map.length - 1);
  const k = Math.min(map.length - 2, Math.floor(pos));
  const f = pos - k;
  const a = map[k]!;
  const b = map[k + 1]!;
  return [(a[0]! + f * (b[0]! - a[0]!)) / 255, (a[1]! + f * (b[1]! - a[1]!)) / 255, (a[2]! + f * (b[2]! - a[2]!)) / 255];
}
