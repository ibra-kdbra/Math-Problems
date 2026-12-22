/** The built-in curves, the same as in Signal_Processing/Fourier_Epicycles/src/shapes.hpp. */
import type { Point } from './fourier';

const points = (flat: readonly number[]): Point[] => Array.from({ length: flat.length / 2 }, (_, i) => ({ x: flat[2 * i]!, y: flat[2 * i + 1]! }));

function parametric(f: (t: number) => [number, number], count = 720): Point[] {
  return Array.from({ length: count }, (_, i) => {
    const [x, y] = f((2 * Math.PI * i) / count);
    return { x, y };
  });
}

/** A smooth closed curve through the points (Catmull-Rom splines). */
function smooth(p: readonly Point[], perEdge = 12): Point[] {
  const n = p.length;
  const blend = (a: number, b: number, c: number, d: number, t: number) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3);
  return p.flatMap((b, i) => {
    const a = p[(i + n - 1) % n]!;
    const c = p[(i + 1) % n]!;
    const d = p[(i + 2) % n]!;
    return Array.from({ length: perEdge }, (_, k) => ({ x: blend(a.x, b.x, c.x, d.x, k / perEdge), y: blend(a.y, b.y, c.y, d.y, k / perEdge) }));
  });
}

export type ShapeId = 'square' | 'star' | 'heart' | 'flower' | 'infinity' | 'pi' | 'bolt' | 'cat';

export const SHAPES: { id: ShapeId; label: string; hint: string; points: () => Point[] }[] = [
  { id: 'cat', label: 'Cat', hint: 'A hand-drawn outline: 32 circles bring the error down to 1%.', points: () => smooth(points([-0.62, 0.95, -0.5, 0.72, -0.3, 0.72, -0.17, 0.95, -0.1, 0.6, -0.12, 0.35, 0.05, 0.12, 0.3, -0.1, 0.42, -0.5, 0.45, -0.78, 0.75, -0.72, 0.82, -0.4, 0.72, -0.1, 0.85, 0.02, 0.98, -0.35, 0.92, -0.8, 0.6, -0.97, 0.2, -0.95, -0.2, -0.95, -0.52, -0.95, -0.55, -0.82, -0.38, -0.75, -0.45, -0.3, -0.5, 0.1, -0.66, 0.32, -0.7, 0.6])) },
  { id: 'heart', label: 'Heart', hint: 'Smooth but for a dent and a tip, which need the small circles.', points: () => parametric((t) => [16 * Math.sin(t) ** 3, 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)]) },
  { id: 'square', label: 'Square', hint: 'Only every fourth circle appears: 1, −3, 5, −7, …', points: () => points([1, -1, 1, 1, -1, 1, -1, -1]) },
  { id: 'star', label: 'Star', hint: 'Five-fold symmetry: only the circles 1, −4, 6, −9, … appear.', points: () => Array.from({ length: 10 }, (_, i) => { const a = 2 * Math.PI * (0.25 + i / 10); const r = i % 2 ? 0.45 : 1; return { x: r * Math.cos(a), y: r * Math.sin(a) }; }) },
  { id: 'flower', label: 'Flower', hint: 'Six petals: only the circles 1, −5, 7, −11, … appear.', points: () => parametric((t) => { const r = 1 + 0.45 * Math.cos(6 * t); return [r * Math.cos(t), r * Math.sin(t)]; }) },
  { id: 'infinity', label: 'Infinity', hint: 'One half runs clockwise, so 1 and −1 are equally large.', points: () => parametric((t) => { const d = 1 + Math.sin(t) ** 2; return [Math.cos(t) / d, (Math.sin(t) * Math.cos(t)) / d]; }) },
  { id: 'pi', label: 'Pi', hint: 'Corners everywhere: 1% error takes 42 circles.', points: () => points([-1, 0.62, -0.9, 0.86, -0.7, 0.95, 1, 0.95, 1, 0.68, 0.55, 0.68, 0.5, -0.45, 0.56, -0.66, 0.72, -0.7, 0.9, -0.62, 0.93, -0.82, 0.72, -0.95, 0.45, -0.94, 0.27, -0.8, 0.22, -0.5, 0.27, 0.68, -0.25, 0.68, -0.33, -0.3, -0.48, -0.95, -0.76, -0.95, -0.6, -0.4, -0.52, 0.68, -0.72, 0.68, -0.88, 0.56]) },
  { id: 'bolt', label: 'Bolt', hint: 'Straight edges: the circles shrink like 1/k².', points: () => points([0.15, 1, -0.55, -0.12, -0.08, -0.12, -0.25, -1, 0.55, 0.25, 0.08, 0.25, 0.5, 1]) },
];
