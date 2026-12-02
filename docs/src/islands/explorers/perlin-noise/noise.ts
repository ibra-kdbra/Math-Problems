/**
 * The gradient noise of Math_Chaos/PerlinNoise (perlin_noise.hpp, noise_image.hpp) in plain
 * TypeScript (no DOM): the permutation, 1D/2D/3D noise, tileable noise, fBm, turbulence and ridged
 * sums, seeded permutations from std::mt19937 and the image modes and palettes of the example program.
 * The same definition is implemented in the fragment shader of the explorer (gpu.ts) and checked
 * against this module.
 */

/** The permutation published with Ken Perlin's Improved Noise (the default state of a generator). */
export const REFERENCE_PERMUTATION: readonly number[] = [
  151, 160, 137, 91, 90, 15, 131, 13, 201, 95, 96, 53, 194, 233, 7, 225, 140, 36, 103, 30, 69, 142, 8, 99, 37, 240, 21, 10, 23, 190, 6, 148, 247, 120, 234, 75, 0, 26, 197, 62, 94, 252, 219, 203, 117, 35, 11, 32,
  57, 177, 33, 88, 237, 149, 56, 87, 174, 20, 125, 136, 171, 168, 68, 175, 74, 165, 71, 134, 139, 48, 27, 166, 77, 146, 158, 231, 83, 111, 229, 122, 60, 211, 133, 230, 220, 105, 92, 41, 55, 46, 245, 40, 244,
  102, 143, 54, 65, 25, 63, 161, 1, 216, 80, 73, 209, 76, 132, 187, 208, 89, 18, 169, 200, 196, 135, 130, 116, 188, 159, 86, 164, 100, 109, 198, 173, 186, 3, 64, 52, 217, 226, 250, 124, 123, 5, 202, 38, 147,
  118, 126, 255, 82, 85, 212, 207, 206, 59, 227, 47, 16, 58, 17, 182, 189, 28, 42, 223, 183, 170, 213, 119, 248, 152, 2, 44, 154, 163, 70, 221, 153, 101, 155, 167, 43, 172, 9, 129, 22, 39, 253, 19, 98, 108,
  110, 79, 113, 224, 232, 178, 185, 112, 104, 218, 246, 97, 228, 251, 34, 242, 193, 238, 210, 144, 12, 191, 179, 162, 241, 81, 51, 145, 235, 249, 14, 239, 107, 49, 192, 214, 31, 181, 199, 106, 157, 184, 84,
  204, 176, 115, 121, 50, 45, 127, 4, 150, 254, 138, 236, 205, 93, 222, 114, 67, 29, 24, 72, 243, 141, 128, 195, 78, 66, 215, 61, 156, 180,
];

/** The 16 edge-midpoint gradients of the 3D noise (index h & 15), as in the 2002 reference. */
export const EDGE_GRADIENTS: readonly (readonly [number, number, number])[] = [
  [1, 1, 0], [-1, 1, 0], [1, -1, 0], [-1, -1, 0],
  [1, 0, 1], [-1, 0, 1], [1, 0, -1], [-1, 0, -1],
  [0, 1, 1], [0, -1, 1], [0, 1, -1], [0, -1, -1],
  [1, 1, 0], [0, -1, 1], [-1, 1, 0], [0, -1, -1],
];

const SQRT2 = Math.SQRT2;
/** The 8 gradients of the 2D noise (index h & 7): all of length sqrt 2, so the noise is exactly in [-1, 1]. */
export const PLANAR_GRADIENTS: readonly (readonly [number, number])[] = [[1, 1], [-1, 1], [1, -1], [-1, -1], [SQRT2, 0], [-SQRT2, 0], [0, SQRT2], [0, -SQRT2]];

/** s(t) = 6 t^5 - 15 t^4 + 10 t^3. */
export const fade = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10);
const lerp = (a: number, b: number, t: number): number => a + t * (b - a);

/** std::mt19937 (the 32-bit Mersenne twister), so that a seed gives the same permutation as the C++ library. */
export class MT19937 {
  private mt = new Uint32Array(624);
  private index = 624;
  constructor(seed: number) {
    this.mt[0] = seed >>> 0;
    for (let i = 1; i < 624; i++) {
      const prev = this.mt[i - 1]! ^ (this.mt[i - 1]! >>> 30);
      this.mt[i] = (Math.imul(1812433253, prev) + i) >>> 0;
    }
  }

  next(): number {
    if (this.index >= 624) this.twist();
    let y = this.mt[this.index++]!;
    y ^= y >>> 11;
    y ^= (y << 7) & 0x9d2c5680;
    y ^= (y << 15) & 0xefc60000;
    y ^= y >>> 18;
    return y >>> 0;
  }

  private twist() {
    const mt = this.mt;
    for (let i = 0; i < 624; i++) {
      const y = (mt[i]! & 0x80000000) | (mt[(i + 1) % 624]! & 0x7fffffff);
      mt[i] = mt[(i + 397) % 624]! ^ (y >>> 1) ^ (y & 1 ? 0x9908b0df : 0);
    }
    this.index = 0;
  }
}

/** Uniform integer in [0, n) without modulo bias: words below 2^32 mod n are rejected. */
function randomBelow(engine: MT19937, n: number): number {
  const rejectBelow = 4294967296 % n;
  for (;;) {
    const word = engine.next();
    if (word >= rejectBelow) return word % n;
  }
}

/** The permutation of a seed: the identity shuffled by Fisher-Yates driven by std::mt19937. */
export function seededPermutation(seed: number): Uint8Array {
  const engine = new MT19937(seed);
  const table = new Uint8Array(256);
  for (let i = 0; i < 256; i++) table[i] = i;
  for (let i = 255; i > 0; i--) {
    const j = randomBelow(engine, i + 1);
    const t = table[i]!;
    table[i] = table[j]!;
    table[j] = t;
  }
  return table;
}

export interface Octaves {
  count: number;
  persistence: number;
  lacunarity: number;
}

export const DEFAULT_OCTAVES: Octaves = { count: 4, persistence: 0.5, lacunarity: 2 };

/** sum_{k < count} persistence^k: the largest possible |fbm| for unit-range noise (1 when count <= 0). */
export function totalAmplitude(o: Octaves): number {
  let sum = 0;
  let a = 1;
  for (let k = 0; k < o.count; k++) {
    sum += a;
    a *= o.persistence;
  }
  return sum > 0 ? sum : 1;
}

/** Maps [-1, 1] to [0, 1] and clamps anything outside. */
export const toUnit = (v: number): number => Math.min(1, Math.max(0, 0.5 * (v + 1)));

export class Perlin {
  readonly table: Uint8Array;
  constructor(table?: ArrayLike<number>) {
    this.table = table ? Uint8Array.from(table) : Uint8Array.from(REFERENCE_PERMUTATION);
  }

  static fromSeed(seed: number): Perlin {
    return new Perlin(seededPermutation(seed));
  }

  private at(i: number): number {
    return this.table[i & 255]!;
  }

  /** Noise in 1D: one of 16 slopes (2 (h mod 16) - 15) / 7.5, in [-1, 1], zero at integers. */
  noise1(x: number): number {
    const fl = Math.floor(x);
    const fx = x - fl;
    const i = fl & 255;
    const slope = (h: number) => (2 * (h & 15) - 15) / 7.5;
    return lerp(slope(this.at(i)) * fx, slope(this.at(i + 1)) * (fx - 1), fade(fx));
  }

  private noise2Cell(i: number, i1: number, j: number, j1: number, fx: number, fy: number): number {
    const u = fade(fx);
    const v = fade(fy);
    const gx = fx - 1;
    const gy = fy - 1;
    const a = this.at(i);
    const b = this.at(i1);
    const pl = (h: number, dx: number, dy: number) => {
      const g = PLANAR_GRADIENTS[h & 7]!;
      return g[0] * dx + g[1] * dy;
    };
    const bottom = lerp(pl(this.at(a + j), fx, fy), pl(this.at(b + j), gx, fy), u);
    const top = lerp(pl(this.at(a + j1), fx, gy), pl(this.at(b + j1), gx, gy), u);
    return lerp(bottom, top, v);
  }

  /** 2D noise, exactly in [-1, 1], zero at integer points. */
  noise2(x: number, y: number): number {
    const fx = x - Math.floor(x);
    const fy = y - Math.floor(y);
    const i = Math.floor(x) & 255;
    const j = Math.floor(y) & 255;
    return this.noise2Cell(i, (i + 1) & 255, j, (j + 1) & 255, fx, fy);
  }

  private noise3Cell(i: number, i1: number, j: number, j1: number, k: number, k1: number, fx: number, fy: number, fz: number): number {
    const u = fade(fx);
    const v = fade(fy);
    const w = fade(fz);
    const gx = fx - 1;
    const gy = fy - 1;
    const gz = fz - 1;
    const a = this.at(i);
    const b = this.at(i1);
    const a0 = this.at(a + j);
    const a1 = this.at(a + j1);
    const b0 = this.at(b + j);
    const b1 = this.at(b + j1);
    const sp = (h: number, dx: number, dy: number, dz: number) => {
      const g = EDGE_GRADIENTS[h & 15]!;
      return g[0] * dx + g[1] * dy + g[2] * dz;
    };
    const nb = lerp(sp(this.at(a0 + k), fx, fy, fz), sp(this.at(b0 + k), gx, fy, fz), u);
    const nt = lerp(sp(this.at(a1 + k), fx, gy, fz), sp(this.at(b1 + k), gx, gy, fz), u);
    const fb = lerp(sp(this.at(a0 + k1), fx, fy, gz), sp(this.at(b0 + k1), gx, fy, gz), u);
    const ft = lerp(sp(this.at(a1 + k1), fx, gy, gz), sp(this.at(b1 + k1), gx, gy, gz), u);
    return lerp(lerp(nb, nt, v), lerp(fb, ft, v), w);
  }

  /** 3D noise, in [-1.0364, 1.0364], zero at integer points. */
  noise3(x: number, y: number, z: number): number {
    const i = Math.floor(x) & 255;
    const j = Math.floor(y) & 255;
    const k = Math.floor(z) & 255;
    return this.noise3Cell(i, (i + 1) & 255, j, (j + 1) & 255, k, (k + 1) & 255, x - Math.floor(x), y - Math.floor(y), z - Math.floor(z));
  }

  /** 2D noise on a lattice wrapped after `px` x `py` cells: noiseTiled(x + px, y) = noiseTiled(x, y). */
  noiseTiled(x: number, y: number, px: number, py: number): number {
    const cell = (v: number, period: number): [number, number, number] => {
      const p = Math.max(1, period);
      const base = Math.floor(v);
      const wrapped = base - p * Math.floor(base / p);
      const next = wrapped + 1 >= p ? 0 : wrapped + 1;
      return [wrapped & 255, next & 255, v - base];
    };
    const [i, i1, fx] = cell(x, px);
    const [j, j1, fy] = cell(y, py);
    return this.noise2Cell(i, i1, j, j1, fx, fy);
  }

  // ---- fractal sums ----------------------------------------------------------------------------

  private layered(o: Octaves, sample: (frequency: number) => number): number {
    let sum = 0;
    let amplitude = 1;
    let frequency = 1;
    for (let k = 0; k < o.count; k++) {
      sum += amplitude * sample(frequency);
      amplitude *= o.persistence;
      frequency *= o.lacunarity;
    }
    return sum;
  }

  /** fbm: sum_k persistence^k noise(lacunarity^k p). */
  fbm2(x: number, y: number, o: Octaves = DEFAULT_OCTAVES): number {
    return this.layered(o, (f) => this.noise2(x * f, y * f));
  }
  fbm3(x: number, y: number, z: number, o: Octaves = DEFAULT_OCTAVES): number {
    return this.layered(o, (f) => this.noise3(x * f, y * f, z * f));
  }
  /** turbulence: sum_k persistence^k |noise(lacunarity^k p)|. */
  turbulence2(x: number, y: number, o: Octaves = DEFAULT_OCTAVES): number {
    return this.layered(o, (f) => Math.abs(this.noise2(x * f, y * f)));
  }
  turbulence3(x: number, y: number, z: number, o: Octaves = DEFAULT_OCTAVES): number {
    return this.layered(o, (f) => Math.abs(this.noise3(x * f, y * f, z * f)));
  }
  /** ridged: sum_k persistence^k (1 - |noise(lacunarity^k p)|)^2. */
  ridged2(x: number, y: number, o: Octaves = DEFAULT_OCTAVES): number {
    return this.layered(o, (f) => crest(this.noise2(x * f, y * f)));
  }
  ridged3(x: number, y: number, z: number, o: Octaves = DEFAULT_OCTAVES): number {
    return this.layered(o, (f) => crest(this.noise3(x * f, y * f, z * f)));
  }

  /** Octave sum with integer frequency factor L = max(1, round(lacunarity)): octave k has period (px, py) x L^k. */
  private layeredTiled(o: Octaves, px: number, py: number, sample: (scale: number, px: number, py: number) => number): number {
    const cap = 2 ** 24;
    const rounded = Math.floor(o.lacunarity + 0.5);
    const factor = rounded >= 2 ? Math.min(rounded, 1024) : 1;
    let sum = 0;
    let amplitude = 1;
    let scale = 1;
    for (let k = 0; k < o.count; k++) {
      sum += amplitude * sample(scale, Math.min(Math.max(1, px) * scale, cap), Math.min(Math.max(1, py) * scale, cap));
      amplitude *= o.persistence;
      scale = Math.min(scale * factor, cap);
    }
    return sum;
  }
  fbmTiled2(x: number, y: number, px: number, py: number, o: Octaves = DEFAULT_OCTAVES): number {
    return this.layeredTiled(o, px, py, (f, a, b) => this.noiseTiled(x * f, y * f, a, b));
  }
  turbulenceTiled2(x: number, y: number, px: number, py: number, o: Octaves = DEFAULT_OCTAVES): number {
    return this.layeredTiled(o, px, py, (f, a, b) => Math.abs(this.noiseTiled(x * f, y * f, a, b)));
  }
  ridgedTiled2(x: number, y: number, px: number, py: number, o: Octaves = DEFAULT_OCTAVES): number {
    return this.layeredTiled(o, px, py, (f, a, b) => crest(this.noiseTiled(x * f, y * f, a, b)));
  }
}

const crest = (n: number): number => {
  const r = 1 - Math.abs(n);
  return r * r;
};

// ---- the image modes of noise_image.hpp ----------------------------------------------------------

export type Mode = 'fbm' | 'turbulence' | 'ridged' | 'marble' | 'terrain';
export const MODES: readonly Mode[] = ['fbm', 'turbulence', 'ridged', 'marble', 'terrain'];
export type PaletteId = 'grey' | 'fire' | 'ocean' | 'terrain' | 'sunset' | 'ice' | 'marble';
export const PALETTE_IDS: readonly PaletteId[] = ['grey', 'fire', 'ocean', 'terrain', 'sunset', 'ice', 'marble'];

export interface Settings {
  frequency: number;
  octaves: number;
  persistence: number;
  lacunarity: number;
  mode: Mode;
  shade: boolean;
  tile: boolean;
  slice: boolean;
  z: number;
}

/** The palette a mode uses unless another is chosen. */
export function defaultPalette(mode: Mode): PaletteId {
  return mode === 'turbulence' ? 'fire' : mode === 'ridged' ? 'ice' : mode === 'marble' ? 'marble' : mode === 'terrain' ? 'terrain' : 'grey';
}

export interface Stop {
  at: number;
  rgb: readonly [number, number, number];
}

/** Piecewise-linear colour ramps, interpolated in sRGB (noise_image.hpp). */
export const RAMPS: Record<PaletteId, readonly Stop[]> = {
  grey: [{ at: 0, rgb: [0, 0, 0] }, { at: 1, rgb: [1, 1, 1] }],
  fire: [{ at: 0, rgb: [0.02, 0, 0.03] }, { at: 0.3, rgb: [0.45, 0.05, 0.08] }, { at: 0.6, rgb: [0.95, 0.4, 0.05] }, { at: 0.85, rgb: [1, 0.85, 0.3] }, { at: 1, rgb: [1, 1, 0.9] }],
  ocean: [{ at: 0, rgb: [0, 0.02, 0.12] }, { at: 0.4, rgb: [0.02, 0.25, 0.5] }, { at: 0.7, rgb: [0.1, 0.6, 0.75] }, { at: 1, rgb: [0.9, 0.98, 1] }],
  terrain: [
    { at: 0, rgb: [0.04, 0.12, 0.38] }, { at: 0.4, rgb: [0.1, 0.33, 0.62] }, { at: 0.47, rgb: [0.35, 0.62, 0.78] }, { at: 0.49, rgb: [0.85, 0.8, 0.55] }, { at: 0.55, rgb: [0.45, 0.65, 0.25] },
    { at: 0.7, rgb: [0.22, 0.45, 0.16] }, { at: 0.8, rgb: [0.45, 0.38, 0.3] }, { at: 0.9, rgb: [0.62, 0.58, 0.55] }, { at: 1, rgb: [1, 1, 1] },
  ],
  sunset: [{ at: 0, rgb: [0.08, 0.04, 0.25] }, { at: 0.35, rgb: [0.5, 0.12, 0.45] }, { at: 0.65, rgb: [0.95, 0.4, 0.25] }, { at: 1, rgb: [1, 0.88, 0.55] }],
  ice: [{ at: 0, rgb: [0.02, 0.06, 0.18] }, { at: 0.5, rgb: [0.25, 0.55, 0.8] }, { at: 1, rgb: [0.95, 0.99, 1] }],
  marble: [{ at: 0, rgb: [0.1, 0.12, 0.2] }, { at: 0.5, rgb: [0.7, 0.74, 0.8] }, { at: 1, rgb: [0.98, 0.97, 0.94] }],
};

/** Colour of a value in [0, 1] on a palette. */
export function colour(p: PaletteId, v: number): [number, number, number] {
  const stops = RAMPS[p];
  v = Math.min(1, Math.max(0, v));
  let k = 1;
  while (k + 1 < stops.length && v > stops[k]!.at) k++;
  const lo = stops[k - 1]!;
  const hi = stops[k]!;
  const t = Math.min(1, Math.max(0, (v - lo.at) / (hi.at - lo.at)));
  return [lo.rgb[0] + t * (hi.rgb[0] - lo.rgb[0]), lo.rgb[1] + t * (hi.rgb[1] - lo.rgb[1]), lo.rgb[2] + t * (hi.rgb[2] - lo.rgb[2])];
}

/**
 * Value in [0, 1] of the pixel (px, py) of a size x size image, as render_values() computes it: the
 * pixel centre (px + 1/2, py + 1/2) x frequency / size is sampled; py = 0 is the top row.
 */
export function pixelValue(perlin: Perlin, s: Settings, size: number, px: number, py: number): number {
  const o: Octaves = { count: s.octaves, persistence: s.persistence, lacunarity: s.lacunarity };
  const amplitude = totalAmplitude(o);
  const frequency = s.tile ? Math.max(1, Math.round(s.frequency)) : s.frequency;
  const period = Math.floor(frequency);
  const scale = frequency / size;
  const x = (px + 0.5) * scale;
  const y = (py + 0.5) * scale;
  switch (s.mode) {
    case 'fbm':
    case 'terrain': {
      const f = s.tile ? perlin.fbmTiled2(x, y, period, period, o) : s.slice ? perlin.fbm3(x, y, s.z, o) : perlin.fbm2(x, y, o);
      return toUnit(f);
    }
    case 'turbulence': {
      const t = s.tile ? perlin.turbulenceTiled2(x, y, period, period, o) : s.slice ? perlin.turbulence3(x, y, s.z, o) : perlin.turbulence2(x, y, o);
      return Math.min(1, (1.8 * t) / amplitude);
    }
    case 'ridged': {
      const r = s.tile ? perlin.ridgedTiled2(x, y, period, period, o) : s.slice ? perlin.ridged3(x, y, s.z, o) : perlin.ridged2(x, y, o);
      return Math.min(1, r / amplitude);
    }
    case 'marble': {
      const t = s.tile ? perlin.turbulenceTiled2(x, y, period, period, o) : s.slice ? perlin.turbulence3(x, y, s.z, o) : perlin.turbulence2(x, y, o);
      const phase = (3 * (px + 0.5)) / size;
      return 0.5 + 0.5 * Math.sin(2 * Math.PI * phase + (7 * t) / amplitude);
    }
  }
}

/** Values of the whole image, row-major, top row first. */
export function renderValues(perlin: Perlin, s: Settings, size: number): Float64Array {
  const out = new Float64Array(size * size);
  for (let py = 0; py < size; py++) for (let px = 0; px < size; px++) out[py * size + px] = pixelValue(perlin, s, size, px, py);
  return out;
}
