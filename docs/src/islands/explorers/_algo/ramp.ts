/** Perceptually ordered colour ramp (viridis-like, from ten anchor colours) for heat maps. */
const STOPS: readonly (readonly [number, number, number])[] = [
  [68, 1, 84],
  [72, 40, 120],
  [62, 74, 137],
  [49, 104, 142],
  [38, 130, 142],
  [31, 158, 137],
  [53, 183, 121],
  [109, 205, 89],
  [180, 222, 44],
  [253, 231, 37],
];

/** Colour for t in [0, 1] as [r, g, b] (0-255). */
export function ramp(t: number): [number, number, number] {
  const x = Math.min(1, Math.max(0, t)) * (STOPS.length - 1);
  const i = Math.min(STOPS.length - 2, Math.floor(x));
  const f = x - i;
  const a = STOPS[i]!;
  const b = STOPS[i + 1]!;
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}

/** Writes a scalar field into RGBA pixels with the ramp, mapping lo to the dark end and hi to the bright end. */
export function fieldToPixels(values: ArrayLike<number>, lo: number, hi: number, out: Uint8ClampedArray, alpha = 255): void {
  const scale = hi > lo ? 1 / (hi - lo) : 0;
  for (let i = 0; i < values.length; i++) {
    const [r, g, b] = ramp((values[i]! - lo) * scale);
    out[4 * i] = r;
    out[4 * i + 1] = g;
    out[4 * i + 2] = b;
    out[4 * i + 3] = alpha;
  }
}
