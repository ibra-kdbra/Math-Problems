/**
 * Two-variable benchmark landscapes (the project's benchmarks.py functions at D = 2, with their usual
 * search boxes and known minima) and the heat-map colouring used by the swarm explorers. No DOM access.
 */
import { fieldToPixels } from './ramp';

export type LandscapeId = 'rastrigin' | 'ackley' | 'himmelblau' | 'rosenbrock' | 'six-hump-camel' | 'griewank' | 'styblinski-tang' | 'sphere' | 'quadratic';

export interface Landscape {
  id: LandscapeId;
  name: string;
  /** TeX of the function. */
  tex: string;
  note: string;
  lower: readonly [number, number];
  upper: readonly [number, number];
  f: (x: number, y: number) => number;
  /** Global minimum value. */
  min: number;
  /** Positions of the global minima. */
  minima: readonly (readonly [number, number])[];
}

const TAU = 2 * Math.PI;

export const LANDSCAPES: readonly Landscape[] = [
  {
    id: 'rastrigin',
    name: 'Rastrigin',
    tex: String.raw`f=20+\sum_{i=1}^{2}\bigl(x_i^2-10\cos 2\pi x_i\bigr)`,
    note: 'A regular grid of about 11 x 11 local minima; global minimum 0 at the origin.',
    lower: [-5.12, -5.12],
    upper: [5.12, 5.12],
    f: (x, y) => 20 + x * x - 10 * Math.cos(TAU * x) + y * y - 10 * Math.cos(TAU * y),
    min: 0,
    minima: [[0, 0]],
  },
  {
    id: 'ackley',
    name: 'Ackley',
    tex: String.raw`f=-20e^{-0.2\sqrt{\frac12\sum x_i^2}}-e^{\frac12\sum\cos 2\pi x_i}+20+e`,
    note: 'A nearly flat outer region with a deep central funnel; minimum 0 at the origin.',
    lower: [-32.768, -32.768],
    upper: [32.768, 32.768],
    f: (x, y) => -20 * Math.exp(-0.2 * Math.sqrt((x * x + y * y) / 2)) - Math.exp((Math.cos(TAU * x) + Math.cos(TAU * y)) / 2) + 20 + Math.E,
    min: 0,
    minima: [[0, 0]],
  },
  {
    id: 'himmelblau',
    name: 'Himmelblau',
    tex: String.raw`f=(x^2+y-11)^2+(x+y^2-7)^2`,
    note: 'Four equal global minima of value 0.',
    lower: [-5, -5],
    upper: [5, 5],
    f: (x, y) => (x * x + y - 11) ** 2 + (x + y * y - 7) ** 2,
    min: 0,
    minima: [
      [3, 2],
      [-2.805118, 3.131312],
      [-3.77931, -3.283186],
      [3.584428, -1.848126],
    ],
  },
  {
    id: 'rosenbrock',
    name: 'Rosenbrock',
    tex: String.raw`f=100(y-x^2)^2+(1-x)^2`,
    note: 'A narrow curved valley; minimum 0 at (1, 1).',
    lower: [-5, -5],
    upper: [5, 5],
    f: (x, y) => 100 * (y - x * x) ** 2 + (1 - x) ** 2,
    min: 0,
    minima: [[1, 1]],
  },
  {
    id: 'six-hump-camel',
    name: 'Six-hump camel',
    tex: String.raw`f=\bigl(4-2.1x^2+\tfrac{x^4}{3}\bigr)x^2+xy+(-4+4y^2)y^2`,
    note: 'Six local minima, two of them global (value -1.0316); box [-3, 3] x [-2, 2].',
    lower: [-3, -2],
    upper: [3, 2],
    f: (x, y) => (4 - 2.1 * x * x + (x ** 4) / 3) * x * x + x * y + (-4 + 4 * y * y) * y * y,
    min: -1.031628453489877,
    minima: [
      [0.0898, -0.7126],
      [-0.0898, 0.7126],
    ],
  },
  {
    id: 'griewank',
    name: 'Griewank',
    tex: String.raw`f=1+\sum\frac{x_i^2}{4000}-\prod\cos\frac{x_i}{\sqrt i}`,
    note: 'Many shallow local minima over a wide box [-600, 600]; minimum 0 at the origin.',
    lower: [-600, -600],
    upper: [600, 600],
    f: (x, y) => 1 + (x * x + y * y) / 4000 - Math.cos(x) * Math.cos(y / Math.SQRT2),
    min: 0,
    minima: [[0, 0]],
  },
  {
    id: 'styblinski-tang',
    name: 'Styblinski-Tang',
    tex: String.raw`f=\tfrac12\sum\bigl(x_i^4-16x_i^2+5x_i\bigr)`,
    note: 'One global and three local minima; global value -78.332 at (-2.9035, -2.9035).',
    lower: [-5, -5],
    upper: [5, 5],
    f: (x, y) => 0.5 * (x ** 4 - 16 * x * x + 5 * x + y ** 4 - 16 * y * y + 5 * y),
    min: -39.16616570377142 * 2,
    minima: [[-2.903534, -2.903534]],
  },
  {
    id: 'sphere',
    name: 'Sphere',
    tex: String.raw`f=\sum x_i^2`,
    note: 'A convex bowl; minimum 0 at the origin.',
    lower: [-5, -5],
    upper: [5, 5],
    f: (x, y) => x * x + y * y,
    min: 0,
    minima: [[0, 0]],
  },
  {
    id: 'quadratic',
    name: 'Quadratic',
    tex: String.raw`f=x^2-xy+y^2+2x+4y+3`,
    note: 'The project’s example: convex, minimum -19/3 at (-8/3, -10/3).',
    lower: [-5, -5],
    upper: [5, 5],
    f: (x, y) => x * x - x * y + y * y + 2 * x + 4 * y + 3,
    min: -19 / 3,
    minima: [[-8 / 3, -10 / 3]],
  },
];

export const landscapeById = (id: LandscapeId): Landscape => LANDSCAPES.find((l) => l.id === id)!;

export interface HeatMap {
  /** Pixel grid of the landscape, width x height, RGBA. */
  width: number;
  height: number;
  pixels: Uint8ClampedArray;
}

/**
 * The landscape as a heat map with contour lines. Low values are bright (the minima shine),
 * values are compressed with a logarithm so that steep functions such as Rosenbrock stay readable.
 */
export function heatMap(l: Landscape, width: number, height: number, dark: boolean): HeatMap {
  const values = new Float64Array(width * height);
  for (let j = 0; j < height; j++)
    for (let i = 0; i < width; i++) {
      const x = l.lower[0] + ((i + 0.5) / width) * (l.upper[0] - l.lower[0]);
      const y = l.upper[1] - ((j + 0.5) / height) * (l.upper[1] - l.lower[1]);
      values[j * width + i] = l.f(x, y);
    }
  const sorted = Float64Array.from(values).sort();
  const lo = Math.min(l.min, sorted[0]!);
  const hi = sorted[Math.floor(0.97 * (sorted.length - 1))]!;
  const span = Math.max(hi - lo, 1e-12);
  const scale = span * 0.03;
  const norm = Math.log1p(span / scale);
  const t = new Float64Array(values.length);
  for (let k = 0; k < values.length; k++) t[k] = 1 - Math.min(1, Math.log1p(Math.max(0, values[k]! - lo) / scale) / norm);
  const pixels = new Uint8ClampedArray(width * height * 4);
  fieldToPixels(t, 0, 1, pixels);
  const bands = 14;
  const band = (v: number) => Math.floor(v * bands);
  for (let j = 0; j < height; j++)
    for (let i = 0; i < width; i++) {
      const k = j * width + i;
      const edge = (i + 1 < width && band(t[k]!) !== band(t[k + 1]!)) || (j + 1 < height && band(t[k]!) !== band(t[k + width]!));
      const f = (edge ? 0.62 : 1) * (dark ? 0.8 : 1);
      pixels[4 * k] = pixels[4 * k]! * f;
      pixels[4 * k + 1] = pixels[4 * k + 1]! * f;
      pixels[4 * k + 2] = pixels[4 * k + 2]! * f;
    }
  return { width, height, pixels };
}
