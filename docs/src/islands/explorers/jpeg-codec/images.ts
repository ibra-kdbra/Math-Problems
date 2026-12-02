/** Pictures generated in code, so the explorer needs no image files: smooth areas, edges, texture and fine detail. */
import type { RgbImage } from './jpeg';

export type SampleImage = 'scene' | 'pattern' | 'gradient' | 'text';

export const SAMPLE_IMAGES: { id: SampleImage; label: string; note: string }[] = [
  { id: 'scene', label: 'Landscape', note: 'Sky gradient, sun, hills, a tree and grain' },
  { id: 'pattern', label: 'Patterns', note: 'Stripes, a checkerboard and rings: high frequencies' },
  { id: 'gradient', label: 'Gradients', note: 'Smooth ramps: almost everything is low frequency' },
  { id: 'text', label: 'Lettering', note: 'Sharp black edges on white: ringing at low quality' },
];

export const IMAGE_WIDTH = 192;
export const IMAGE_HEIGHT = 128;

/** A small deterministic pseudo-random generator (mulberry32). */
function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp8 = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

type Rgb = [number, number, number];

function paint(width: number, height: number, shade: (x: number, y: number) => Rgb): RgbImage {
  const pixels = new Uint8ClampedArray(width * height * 3);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const [r, g, b] = shade(x, y);
      const i = (y * width + x) * 3;
      pixels[i] = clamp8(r);
      pixels[i + 1] = clamp8(g);
      pixels[i + 2] = clamp8(b);
    }
  return { width, height, pixels };
}

/** Block letters drawn from rectangles (no font needed): "JPEG". */
function lettering(x: number, y: number): boolean {
  const bars: [number, number, number, number][] = [];
  const letter = (ox: number, glyph: string) => {
    const w = 8;
    const strokes: Record<string, [number, number, number, number][]> = {
      J: [[w, 0, 4, 40], [0, 36, w + 4, 4], [0, 24, 4, 16]],
      P: [[0, 0, 4, 40], [0, 0, w + 4, 4], [w, 0, 4, 22], [0, 18, w + 4, 4]],
      E: [[0, 0, 4, 40], [0, 0, w + 4, 4], [0, 18, w + 2, 4], [0, 36, w + 4, 4]],
      G: [[0, 0, 4, 40], [0, 0, w + 4, 4], [0, 36, w + 4, 4], [w, 20, 4, 20], [w - 4, 20, 8, 4]],
    };
    for (const [bx, by, bw, bh] of strokes[glyph]!) bars.push([ox + bx, by, bw, bh]);
  };
  letter(0, 'J');
  letter(20, 'P');
  letter(40, 'E');
  letter(60, 'G');
  // the word is drawn at 2x, twice, in two sizes
  const test = (px: number, py: number, scale: number, ox: number, oy: number) => {
    const lx = (px - ox) / scale;
    const ly = (py - oy) / scale;
    return bars.some(([bx, by, bw, bh]) => lx >= bx && lx < bx + bw && ly >= by && ly < by + bh);
  };
  return test(x, y, 1.6, 12, 12) || test(x, y, 0.8, 12, 84) || test(x, y, 0.8, 100, 84);
}

export function makeImage(kind: SampleImage, width = IMAGE_WIDTH, height = IMAGE_HEIGHT): RgbImage {
  const rnd = random(2025);
  switch (kind) {
    case 'scene':
      return paint(width, height, (x, y) => {
        const t = y / height;
        let c: Rgb = [mix(70, 190, t), mix(120, 205, t), mix(215, 245, t)];
        const sun = Math.hypot(x - width * 0.74, y - height * 0.26);
        if (sun < 15) c = [255, 238, 170];
        else if (sun < 32) {
          const k = (32 - sun) / 17;
          c = [mix(c[0], 255, k * 0.5), mix(c[1], 228, k * 0.5), mix(c[2], 170, k * 0.35)];
        }
        const far = height * (0.62 + 0.07 * Math.sin(x / 17) + 0.04 * Math.sin(x / 5.3));
        const near = height * (0.78 + 0.06 * Math.sin(x / 23 + 2) + 0.02 * Math.sin(x / 7));
        if (y > far) c = [mix(70, 55, (y - far) / 30), mix(110, 95, (y - far) / 30), mix(120, 100, (y - far) / 30)];
        if (y > near) c = [mix(78, 52, (y - near) / 40), mix(140, 112, (y - near) / 40), mix(60, 44, (y - near) / 40)];
        // a tree
        if (Math.abs(x - width * 0.22) < 2.5 && y > height * 0.55 && y < height * 0.82) c = [88, 58, 38];
        if (Math.hypot(x - width * 0.22, (y - height * 0.5) * 1.1) < 16) c = [30 + 14 * Math.sin(x * 1.3 + y), 96 + 12 * Math.sin(y * 1.7), 40];
        const grain = (rnd() - 0.5) * 9;
        return [c[0] + grain, c[1] + grain, c[2] + grain];
      });
    case 'pattern':
      return paint(width, height, (x, y) => {
        const quadrant = (x < width / 2 ? 0 : 1) + (y < height / 2 ? 0 : 2);
        const lx = x % (width / 2);
        const ly = y % (height / 2);
        let v: number;
        if (quadrant === 0) v = Math.floor(lx / 4) % 2 === 0 ? 235 : 30;
        else if (quadrant === 1) v = (Math.floor(lx / 8) + Math.floor(ly / 8)) % 2 === 0 ? 225 : 45;
        else if (quadrant === 2) v = 128 + 120 * Math.sin(Math.hypot(lx - 48, ly - 32) * 0.9);
        else v = 128 + 100 * Math.sin(lx * 0.35) * Math.sin(ly * 0.35);
        return [v, v * (quadrant === 1 ? 0.8 : 1), v * (quadrant === 3 ? 0.7 : 0.95)];
      });
    case 'gradient':
      return paint(width, height, (x, y) => [255 * (x / (width - 1)), 255 * (y / (height - 1)), 255 * (1 - x / (width - 1)) * 0.6 + 40 * Math.sin(y / 20)]);
    case 'text':
      return paint(width, height, (x, y) => {
        const ink = lettering(x, y);
        const v = ink ? 22 : 244;
        return [v, v, ink ? 40 : 238];
      });
  }
}

/** A picture the visitor chose, scaled to fit within `maxWidth` x `maxHeight` pixels. */
export async function imageFromFile(file: File, maxWidth = 256, maxHeight = 192): Promise<RgbImage> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxWidth / bitmap.width, maxHeight / bitmap.height);
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const data = ctx.getImageData(0, 0, width, height).data;
  const pixels = new Uint8ClampedArray(width * height * 3);
  for (let i = 0; i < width * height; i++) {
    pixels[i * 3] = data[i * 4]!;
    pixels[i * 3 + 1] = data[i * 4 + 1]!;
    pixels[i * 3 + 2] = data[i * 4 + 2]!;
  }
  return { width, height, pixels };
}
