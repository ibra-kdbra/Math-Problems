/**
 * The model of Math_Chaos/Physarum in plain TypeScript (no DOM): species, presets, the coupling
 * normalisation, tone curves, palettes, and a small CPU reference world with the same five steps
 * (sense, steer, move, deposit, diffuse and decay) as the GPU version in gpu.ts.
 */
import { mulberry32, normal } from '../_dynamics/rng';

export interface Species {
  /** Degrees between the front sensor and each side sensor. */
  senseAngle: number;
  /** Cells from an agent to its sensors (for a 1024-cell grid; scaled with the grid). */
  senseReach: number;
  /** Degrees an agent turns in one step. */
  turnAngle: number;
  /** Cells an agent moves in one step. */
  speed: number;
  /** Fraction of this species' trail kept after each step. */
  decay: number;
}

export type StartLayout = 'uniform' | 'disc' | 'ring';

export interface Model {
  side: number;
  agents: number;
  species: Species[];
  /** Coupling[i * k + j]: weight of species j's trail in what species i senses (the attraction table). */
  coupling: number[];
  blurRadius: number;
  blurPasses: number;
  start: StartLayout;
  seed: number;
}

export const MAX_SPECIES = 4;

interface PresetDef {
  id: string;
  description: string;
  species: Species[];
  coupling: number[][];
  start?: StartLayout;
  palette?: string;
  tone?: ToneId;
}

const sp = (senseAngle: number, senseReach: number, turnAngle: number, speed: number, decay: number): Species => ({ senseAngle, senseReach, turnAngle, speed, decay });
const rep = (s: Species, n: number): Species[] => Array.from({ length: n }, () => ({ ...s }));

/** The presets of sim/presets.go (distances and speeds for a 1024-cell grid). */
export const PRESETS: readonly PresetDef[] = [
  { id: 'bloom', description: 'A disc of two species, one chasing the other, opening outwards.', species: rep(sp(25, 24, 25, 2, 0.95), 2), coupling: [[1, 0.5], [-1, 1]], start: 'disc' },
  { id: 'cool', description: 'Two mildly repelling species with medium sensors: fine, curling filaments in cool blues.', species: rep(sp(22.5, 18, 45, 2, 0.5), 2), coupling: [[1, -0.5], [-0.5, 1]], palette: 'cool' },
  { id: 'cyclones', description: 'Three mutually repelling species with long sensors and tiny turns: huge interlocking swirls.', species: rep(sp(20, 44, 4, 2.2, 0.97), 3), coupling: [[1, -1, -1], [-1, 1, -1], [-1, -1, 1]], palette: 'aurora' },
  { id: 'dot-grid', description: 'Two repelling species with very wide sensors: a nearly regular lattice of dots in two colours.', species: rep(sp(80, 10, 70, 1, 0.85), 2), coupling: [[1, -1], [-1, 1]], palette: 'neon', tone: 'soft' },
  { id: 'dunes', description: 'Two repelling species with long, narrow sensors and slow turns: broad streams that flow around each other.', species: rep(sp(22, 60, 3, 2.4, 0.98), 2), coupling: [[1, -1], [-1, 1]], palette: 'sunset', tone: 'log' },
  { id: 'maze', description: 'One species with wide sensors and gentle turns: a labyrinth.', species: [sp(45, 12, 22.5, 1.4, 0.8)], coupling: [[1]] },
  { id: 'network', description: 'One species: a fine polygonal transport network.', species: [sp(22.5, 18, 45, 2, 0.5)], coupling: [[1]] },
  { id: 'spots', description: 'One species with very wide sensors and sharp turns: the network breaks into dots.', species: [sp(80, 10, 70, 0.7, 0.85)], coupling: [[1]] },
  { id: 'tangle', description: 'Four mutually repelling species with short sensors: a dense tangle.', species: rep(sp(30, 8, 40, 1, 0.85), 4), coupling: [[1, -1, -1, -1], [-1, 1, -1, -1], [-1, -1, 1, -1], [-1, -1, -1, 1]] },
  { id: 'untitled', description: 'A blue species chasing a gold one that flees: smooth gold loops over blue haze.', species: [sp(22.5, 18, 45, 2, 0.8), sp(30, 28, 25, 2, 0.9)], coupling: [[1, 0.5], [-1, 1]], palette: 'black-gold' },
  { id: 'veins', description: 'One species with long, narrow sensors: large smooth cells.', species: [sp(15, 40, 30, 4, 0.85)], coupling: [[1]] },
  { id: 'weave', description: 'Three species in a cycle, each repelled by the next and drawn to the previous one.', species: rep(sp(60, 28, 10, 3, 0.95), 3), coupling: [[1, -0.8, 0.2], [0.2, 1, -0.8], [-0.8, 0.2, 1]] },
  { id: 'whirlpools', description: 'Two species that repel each other: concentric rings and swirls.', species: rep(sp(30, 40, 8, 2.4, 0.97), 2), coupling: [[1, -1], [-1, 1]] },
];

export function presetIds(): string[] {
  return PRESETS.map((p) => p.id).sort();
}

/** The model of a named preset on a side x side grid with `perCell` agents per cell (reach and speed scale with the grid). */
export function fromPreset(id: string, side: number, seed: number, perCell = 4): Model {
  const p = PRESETS.find((x) => x.id === id);
  if (!p) throw new Error(`unknown preset ${id}`);
  const scale = side / 1024;
  const k = p.species.length;
  return {
    side,
    agents: perCell * side * side,
    species: p.species.map((s) => ({ ...s, senseReach: Math.max(1, s.senseReach * scale), speed: Math.max(0.25, s.speed * scale) })),
    coupling: p.coupling.flat().slice(0, k * k),
    blurRadius: 1,
    blurPasses: 1,
    start: p.start ?? 'uniform',
    seed,
  };
}

export function presetStyle(id: string): { palette: string; tone: ToneId } {
  const p = PRESETS.find((x) => x.id === id);
  return { palette: p?.palette ?? 'random', tone: p?.tone ?? 'gamma' };
}

export type TableKind = 'uniform' | 'gaussian';

/**
 * A random model with 2 to 4 species (or `species`): each species draws its parameters uniformly
 * (sensor angle 10-80 deg, turn 10-80 deg, reach 4-32, speed 0.5-2.5, decay 0.80-0.97; distances for
 * a 1024 grid). The table has 1 on the diagonal and uniform [-1, 0.25] elsewhere, or normal
 * N(1, 0.25) and N(-1, 0.25) with the "gaussian" kind.
 */
export function randomModel(seed: number, side: number, species = 0, table: TableKind = 'uniform', perCell = 4): Model {
  const rand = mulberry32(seed);
  const k = species > 0 ? species : 2 + Math.floor(rand() * 3);
  const scale = side / 1024;
  const u = (lo: number, hi: number) => lo + (hi - lo) * rand();
  const list: Species[] = [];
  for (let i = 0; i < k; i++) list.push({ senseAngle: u(10, 80), turnAngle: u(10, 80), senseReach: Math.max(1, u(4, 32) * scale), speed: Math.max(0.25, u(0.5, 2.5) * scale), decay: u(0.8, 0.97) });
  const coupling: number[] = [];
  for (let i = 0; i < k; i++)
    for (let j = 0; j < k; j++) {
      if (table === 'gaussian') coupling.push((i === j ? 1 : -1) + 0.25 * normal(rand));
      else coupling.push(i === j ? 1 : -1 + 1.25 * rand());
    }
  return { side, agents: perCell * side * side, species: list, coupling, blurRadius: 1, blurPasses: 1, start: 'uniform', seed };
}

// ---- normalisation of the coupling ---------------------------------------------------------------

/** Agent index range [first, next) of species s of k among n agents (first[s] = s n / k, integer division). */
export function speciesRange(s: number, k: number, n: number): [number, number] {
  return [Math.floor((s * n) / k), Math.floor(((s + 1) * n) / k)];
}

/** Species of agent `index`: the s with floor(s n / k) <= index < floor((s + 1) n / k). */
export function speciesOf(index: number, k: number, n: number): number {
  return Math.floor(((index + 1) * k + n - 1) / n) - 1;
}

/**
 * Mean trail per cell of a species in the steady state: n agents deposit n per step and the map keeps the
 * fraction lambda, so the total tends to lambda n / (1 - lambda) and the mean is that over W H.
 */
export function steadyMean(decay: number, agents: number, cells: number): number {
  return (decay * agents) / (1 - decay) / cells;
}

/** The weights w[i][j] = coupling[i][j] / mean_j: what species i senses is sum_j w[i][j] T_j. */
export function senseWeights(model: Model): number[] {
  const k = model.species.length;
  const w: number[] = [];
  for (let i = 0; i < k; i++)
    for (let j = 0; j < k; j++) {
      const [lo, hi] = speciesRange(j, k, model.agents);
      w.push(model.coupling[i * k + j]! / steadyMean(model.species[j]!.decay, hi - lo, model.side * model.side));
    }
  return w;
}

// ---- tone curves and palettes ---------------------------------------------------------------------

export type ToneId = 'gamma' | 'linear' | 'soft' | 'log' | 'filmic';
export const TONES: readonly ToneId[] = ['gamma', 'linear', 'soft', 'log', 'filmic'];
export const FILMIC_EXPOSURE = 1.4;

/** The per-species brightness curve of a rescaled trail value x in [0, 1] (filmic acts on the sum, see filmic). */
export function tone(id: ToneId, x: number): number {
  switch (id) {
    case 'linear':
    case 'filmic':
      return x;
    case 'soft':
      return x * x * (3 - 2 * x);
    case 'log':
      return Math.log1p(8 * x) / Math.log(9);
    default:
      return x ** 0.7;
  }
}

/** The ACES fit used for the filmic tone: v (2.51 v + 0.03) / (v (2.43 v + 0.59) + 0.14), at most 1. */
export function filmic(v: number): number {
  if (v <= 0) return 0;
  return Math.min(1, (v * (2.51 * v + 0.03)) / (v * (2.43 * v + 0.59) + 0.14));
}

export type Rgb = [number, number, number];
export interface Palette {
  background: Rgb;
  ramp: Rgb[];
}

export const PALETTES: Record<string, Palette> = {
  'black-gold': { background: [0.01, 0.014, 0.03], ramp: [[0.22, 0.42, 0.62], [0.96, 0.78, 0.22]] },
  cool: { background: [0.01, 0.02, 0.04], ramp: [[0.1, 0.35, 1], [0.12, 0.85, 0.95], [0.75, 0.95, 1]] },
  ember: { background: [0.03, 0.01, 0.01], ramp: [[0.8, 0.1, 0.05], [1, 0.5, 0.08], [1, 0.88, 0.45]] },
  aurora: { background: [0.01, 0.02, 0.03], ramp: [[0.2, 1, 0.45], [0.15, 0.75, 0.9], [0.65, 0.35, 1], [1, 0.45, 0.75]] },
  ocean: { background: [0, 0.02, 0.06], ramp: [[0.05, 0.3, 0.65], [0.1, 0.65, 0.8], [0.75, 0.95, 0.95]] },
  sunset: { background: [0.04, 0.02, 0.07], ramp: [[0.55, 0.15, 0.65], [0.95, 0.35, 0.35], [1, 0.8, 0.4]] },
  neon: { background: [0.02, 0, 0.04], ramp: [[1, 0.1, 0.65], [0.2, 0.9, 1], [0.75, 1, 0.15], [0.7, 0.3, 1]] },
  mono: { background: [0, 0, 0], ramp: [[0.55, 0.58, 0.62], [1, 1, 1]] },
  paper: { background: [0.96, 0.95, 0.91], ramp: [[0.1, 0.2, 0.45], [0.55, 0.12, 0.15], [0.12, 0.38, 0.25]] },
};

export const PALETTE_NAMES: readonly string[] = ['aurora', 'black-gold', 'cool', 'ember', 'mono', 'neon', 'ocean', 'paper', 'sunset'];

/** A palette with k colours taken along the named ramp: species s of k gets the colour at s / (k - 1) (one species: the last anchor). */
export function namedPalette(name: string, k: number): { background: Rgb; colors: Rgb[] } {
  const def = PALETTES[name] ?? PALETTES.aurora!;
  const n = def.ramp.length;
  const colors: Rgb[] = [];
  for (let s = 0; s < k; s++) {
    if (k === 1) {
      colors.push(def.ramp[n - 1]!);
      continue;
    }
    const pos = (s / (k - 1)) * (n - 1);
    const i = Math.min(Math.floor(pos), n - 2);
    const f = pos - i;
    const a = def.ramp[i]!;
    const b = def.ramp[i + 1]!;
    colors.push([a[0] + f * (b[0] - a[0]), a[1] + f * (b[1] - a[1]), a[2] + f * (b[2] - a[2])]);
  }
  return { background: def.background, colors };
}

/** A random palette: hues spread round the wheel (with a random start) on a dark background. */
export function randomPalette(seed: number, k: number): { background: Rgb; colors: Rgb[] } {
  const rand = mulberry32(seed ^ 0x9e3779b9);
  const h0 = rand();
  const hsv = (h: number, s: number, v: number): Rgb => {
    const c = (n: number) => v * (1 - s * Math.max(0, Math.min(1, Math.min((n + h * 6) % 6, 4 - ((n + h * 6) % 6)))));
    return [c(5), c(3), c(1)];
  };
  const colors: Rgb[] = [];
  for (let s = 0; s < k; s++) colors.push(hsv(h0 + s / Math.max(k, 1) + 0.04 * rand(), 0.55 + 0.35 * rand(), 1));
  return { background: [0.015, 0.015, 0.025], colors };
}

/** Colour of a cell from its rescaled trail values t_s in [0, 1]: background + sum f(t_s) (colour_s - background); filmic on the sum. */
export function shade(t: ArrayLike<number>, colors: Rgb[], background: Rgb, toneId: ToneId): Rgb {
  const out: Rgb = [background[0], background[1], background[2]];
  for (let s = 0; s < colors.length; s++) {
    const f = tone(toneId, Math.min(1, Math.max(0, t[s] ?? 0)));
    for (let c = 0; c < 3; c++) out[c] += f * (colors[s]![c]! - background[c]!);
  }
  for (let c = 0; c < 3; c++) out[c] = toneId === 'filmic' ? filmic(FILMIC_EXPOSURE * out[c]!) : Math.min(1, Math.max(0, out[c]!));
  return out;
}

// ---- a CPU reference world -------------------------------------------------------------------------

/** The same dynamics on the CPU (used by the tests and the static picture); small grids only. */
export class CpuWorld {
  readonly model: Model;
  readonly side: number;
  readonly trails: Float32Array[];
  private tmp: Float32Array;
  private weights: number[];
  px: Float32Array;
  py: Float32Array;
  dx: Float32Array;
  dy: Float32Array;
  steps = 0;
  private cell: Int32Array;
  private rand: () => number;
  private rules: { cs: number; ss: number; ct: number; st: number; reach: number; step: number }[];

  constructor(model: Model) {
    this.model = model;
    const side = model.side;
    this.side = side;
    const k = model.species.length;
    this.trails = Array.from({ length: k }, () => new Float32Array(side * side));
    this.tmp = new Float32Array(side * side);
    this.weights = senseWeights(model);
    const n = model.agents;
    this.px = new Float32Array(n);
    this.py = new Float32Array(n);
    this.dx = new Float32Array(n);
    this.dy = new Float32Array(n);
    this.cell = new Int32Array(n);
    this.rand = mulberry32(model.seed);
    this.rules = model.species.map((s) => ({ cs: Math.cos((s.senseAngle * Math.PI) / 180), ss: Math.sin((s.senseAngle * Math.PI) / 180), ct: Math.cos((s.turnAngle * Math.PI) / 180), st: Math.sin((s.turnAngle * Math.PI) / 180), reach: s.senseReach, step: s.speed }));
    const r = 0.35 * side;
    for (let i = 0; i < n; i++) {
      let x: number;
      let y: number;
      if (model.start === 'uniform') {
        x = side * this.rand();
        y = side * this.rand();
      } else {
        const rad = model.start === 'disc' ? r * Math.sqrt(this.rand()) : r * (0.9 + 0.1 * this.rand());
        const a = 2 * Math.PI * this.rand();
        x = side / 2 + rad * Math.cos(a);
        y = side / 2 + rad * Math.sin(a);
      }
      const h = 2 * Math.PI * this.rand();
      this.px[i] = wrap(x, side);
      this.py[i] = wrap(y, side);
      this.dx[i] = Math.cos(h);
      this.dy[i] = Math.sin(h);
    }
  }

  private sense(species: number, x: number, y: number): number {
    const side = this.side;
    const k = this.model.species.length;
    const cx = Math.floor(wrap(x, side));
    const cy = Math.floor(wrap(y, side));
    let sum = 0;
    for (let j = 0; j < k; j++) sum += this.weights[species * k + j]! * this.trails[j]![cy * side + cx]!;
    return sum;
  }

  /** One step: sense, steer, move, deposit, then diffuse and decay every trail. */
  step() {
    const { model, side } = this;
    const k = model.species.length;
    const n = model.agents;
    for (let i = 0; i < n; i++) {
      const s = speciesOf(i, k, n);
      const rule = this.rules[s]!;
      let dx = this.dx[i]!;
      let dy = this.dy[i]!;
      const x = this.px[i]!;
      const y = this.py[i]!;
      const lx = dx * rule.cs - dy * rule.ss;
      const ly = dx * rule.ss + dy * rule.cs;
      const rx = dx * rule.cs + dy * rule.ss;
      const ry = -dx * rule.ss + dy * rule.cs;
      const front = this.sense(s, x + rule.reach * dx, y + rule.reach * dy);
      const left = this.sense(s, x + rule.reach * lx, y + rule.reach * ly);
      const right = this.sense(s, x + rule.reach * rx, y + rule.reach * ry);
      let turn = 0;
      if (front > left && front > right) turn = 0;
      else if (front < left && front < right) turn = this.rand() < 0.5 ? 1 : -1;
      else if (left > right) turn = 1;
      else if (right > left) turn = -1;
      if (turn === 1) [dx, dy] = [dx * rule.ct - dy * rule.st, dx * rule.st + dy * rule.ct];
      else if (turn === -1) [dx, dy] = [dx * rule.ct + dy * rule.st, -dx * rule.st + dy * rule.ct];
      const f = 1.5 - 0.5 * (dx * dx + dy * dy);
      dx *= f;
      dy *= f;
      this.px[i] = wrap(x + rule.step * dx, side);
      this.py[i] = wrap(y + rule.step * dy, side);
      this.dx[i] = dx;
      this.dy[i] = dy;
      this.cell[i] = Math.floor(this.py[i]!) * side + Math.floor(this.px[i]!);
    }
    // Deposit after every agent has sensed: all agents read the trails of the start of the step.
    for (let i = 0; i < n; i++) this.trails[speciesOf(i, k, n)]![this.cell[i]!]!++;
    for (let s = 0; s < k; s++) this.diffuse(s);
    this.steps++;
  }

  /** T <- lambda B^passes(T) with the separable box filter of the given radius and wrap-around. */
  private diffuse(s: number) {
    const { side, model } = this;
    const r = model.blurRadius;
    const decay = model.species[s]!.decay;
    const trail = this.trails[s]!;
    for (let pass = 0; pass < model.blurPasses; pass++) {
      const tmp = this.tmp;
      const norm = 1 / (2 * r + 1);
      for (let y = 0; y < side; y++)
        for (let x = 0; x < side; x++) {
          let sum = 0;
          for (let d = -r; d <= r; d++) sum += trail[y * side + ((x + d + side) % side)]!;
          tmp[y * side + x] = sum * norm;
        }
      for (let y = 0; y < side; y++)
        for (let x = 0; x < side; x++) {
          let sum = 0;
          for (let d = -r; d <= r; d++) sum += tmp[((y + d + side) % side) * side + x]!;
          trail[y * side + x] = sum * norm;
        }
    }
    for (let i = 0; i < trail.length; i++) trail[i]! *= decay;
  }

  total(s: number): number {
    let sum = 0;
    for (const v of this.trails[s]!) sum += v;
    return sum;
  }
}

function wrap(v: number, size: number): number {
  let w = v % size;
  if (w < 0) w += size;
  if (w >= size) w -= size;
  return w;
}
