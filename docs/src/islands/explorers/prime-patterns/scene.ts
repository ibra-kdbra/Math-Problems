/** Pictures of the spiral, the plane and the staircase. */
import type { ThemeColor } from '../../kit';
import { cellOf, cellOfArm, firstRing, indexOf, NOTHING, type Arm, type Rebuilt, type Spiral, type Walk } from './primes';

type Rgb = readonly [number, number, number];
export type Colours = Record<'ink' | 'muted' | 'grid' | 'bg' | 'curve' | 'wave', ThemeColor>;

/** From blue over violet, red and orange to yellow. */
const STOPS: readonly Rgb[] = [
  [54, 105, 235],
  [140, 84, 224],
  [226, 70, 118],
  [250, 140, 60],
  [252, 222, 110],
];
export const PRIME_COLOUR: Rgb = [196, 214, 255];
export const UNREACHED: Rgb = [74, 82, 104];
export function ramp(t: number): Rgb {
  const at = Math.min(1, Math.max(0, t)) * (STOPS.length - 1);
  const k = Math.min(Math.floor(at), STOPS.length - 2);
  return STOPS[k]!.map((v, i) => Math.round(v + (at - k) * (STOPS[k + 1]![i]! - v))) as unknown as Rgb;
}
export const css = ([r, g, b]: Rgb, alpha = 1) => `rgb(${r} ${g} ${b} / ${alpha})`;

/** The playback bar covers this much of the bottom of the stage, in pixels. */
const BAR = 60;
const roomOf = (height: number) => Math.max(height - BAR, 0.7 * height);

/** The middle of the picture, and how many numbers fit into its smaller side. */
export interface View {
  x: number;
  y: number;
  across: number;
}
export class Frame {
  readonly unit: number;
  constructor(
    readonly view: View,
    readonly width: number,
    readonly height: number,
  ) {
    this.unit = Math.min(width, roomOf(height)) / view.across;
  }
  left(x: number): number {
    return this.width / 2 + (x - this.view.x) * this.unit;
  }
  top(y: number): number {
    return roomOf(this.height) / 2 - (y - this.view.y) * this.unit;
  }
  /** The place in the plane under a pixel. */
  at(left: number, top: number): { x: number; y: number } {
    return { x: this.view.x + (left - this.width / 2) / this.unit, y: this.view.y - (top - roomOf(this.height) / 2) / this.unit };
  }
  /** Whether a place lies well inside the picture. */
  shows(x: number, y: number): boolean {
    const [left, top] = [this.left(x), this.top(y)];
    return left > 8 && left < this.width - 8 && top > 8 && top < roomOf(this.height) - 8;
  }
}

function bitmap(side: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = side;
  return { canvas, ctx: canvas.getContext('2d')! };
}
/** When several numbers share a pixel, few of them are prime: the picture is laid over itself to stay bright. */
const copies = (pixels: number) => (pixels < 0.55 ? 4 : pixels < 0.9 ? 3 : pixels < 1.8 ? 2 : 1);

/** The spiral with a pixel for every number. */
export class SpiralPicture {
  private readonly canvas: HTMLCanvasElement;
  constructor(
    readonly spiral: Spiral,
    readonly divisors: boolean,
    marked: readonly Arm[],
  ) {
    const side = 2 * spiral.rings + 1;
    const { canvas, ctx } = bitmap(side);
    this.canvas = canvas;
    const image = ctx.createImageData(side, side);
    const shades = Array.from({ length: 400 }, (_, d) => ramp(Math.log2(Math.max(1, d) / 2) / 6));
    const paint = (x: number, y: number, [r, g, b]: Rgb, alpha: number) => image.data.set([r, g, b, alpha], 4 * ((spiral.rings - y) * side + spiral.rings + x));
    for (let y = -spiral.rings; y <= spiral.rings; y++)
      for (let x = -spiral.rings; x <= spiral.rings; x++) {
        const d = spiral.divisors[indexOf(x, y)]!;
        if (d === 2) paint(x, y, PRIME_COLOUR, 255);
        else if (divisors) paint(x, y, shades[Math.min(d, 399)]!, 255);
      }
    if (!divisors)
      marked.forEach((arm, i) => {
        const colour = armColour(i, marked.length);
        for (let r = firstRing(arm); r <= spiral.rings; r++) {
          const cell = cellOfArm(arm, r);
          paint(cell.x, cell.y, colour, spiral.isPrime(cell) ? 255 : 75);
        }
      });
    ctx.putImageData(image, 0, 0);
  }
  /** Draws the spiral up to a ring. */
  draw(ctx: CanvasRenderingContext2D, frame: Frame, dpr: number, ring: number, seen: Arm | null, picked: { x: number; y: number } | null, colours: Colours): void {
    const { unit, width, height } = frame;
    const { rings } = this.spiral;
    const shown = Math.min(rings, Math.max(0, Math.floor(ring)));
    ctx.clearRect(0, 0, width, height);
    ctx.imageSmoothingEnabled = unit * dpr < 2;
    ctx.imageSmoothingQuality = 'high';
    const side = 2 * shown + 1;
    for (let i = this.divisors ? 1 : copies(unit * dpr); i > 0; i--) ctx.drawImage(this.canvas, rings - shown, rings - shown, side, side, frame.left(-shown - 0.5), frame.top(shown + 0.5), side * unit, side * unit);
    const [from, to] = [frame.at(0, height), frame.at(width, 0)];
    const [x0, x1, y0, y1] = [Math.floor(from.x), Math.ceil(to.x), Math.floor(from.y), Math.ceil(to.y)];
    if (unit >= 6) {
      // Narrow lines between the cells.
      ctx.fillStyle = colours.bg.css;
      const gap = Math.max(1, 0.1 * unit);
      for (let x = x0; x <= x1 + 1; x++) ctx.fillRect(frame.left(x - 0.5) - gap / 2, 0, gap, height);
      for (let y = y0; y <= y1 + 1; y++) ctx.fillRect(0, frame.top(y - 0.5) - gap / 2, width, gap);
    }
    if (seen && firstRing(seen) <= shown) {
      const [a, b] = [cellOfArm(seen, firstRing(seen)), cellOfArm(seen, shown)];
      ctx.strokeStyle = colours.curve.alpha(this.divisors ? 1 : 0.75);
      ctx.lineWidth = Math.max(1.5, 0.12 * unit);
      ctx.beginPath();
      ctx.moveTo(frame.left(a.x), frame.top(a.y));
      ctx.lineTo(frame.left(b.x), frame.top(b.y));
      ctx.stroke();
    }
    if (unit > 14) {
      // Either all numbers in sight fit into their cells, or none is written.
      const far = Math.min(shown, Math.max(-x0, x1, -y0, y1));
      const letters = String(this.spiral.number({ x: far, y: -far })).length;
      const size = Math.min(0.42 * unit, unit / (0.66 * letters + 0.6), 22);
      if (size >= 8) {
        ctx.font = `500 ${size}px ui-monospace, monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (let y = Math.max(y0, -shown); y <= Math.min(y1, shown); y++)
          for (let x = Math.max(x0, -shown); x <= Math.min(x1, shown); x++) {
            ctx.fillStyle = this.divisors || this.spiral.isPrime({ x, y }) ? '#101217' : colours.muted.css;
            ctx.fillText(String(this.spiral.number({ x, y })), frame.left(x), frame.top(y));
          }
      }
    }
    if (picked) {
      ctx.strokeStyle = colours.ink.css;
      ctx.lineWidth = 2;
      const half = Math.max(4, unit / 2);
      ctx.strokeRect(frame.left(picked.x) - half, frame.top(picked.y) - half, 2 * half, 2 * half);
    }
  }
}
export const armColour = (i: number, count: number) => ramp(1 - (0.7 * i) / Math.max(1, count - 1));

/** The primes in the plane, with a pixel for every number; the walk colours them jump by jump. */
export class PlanePicture {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private painted = 0;
  constructor(readonly walk: Walk) {
    const { canvas, ctx } = bitmap(walk.side);
    this.canvas = canvas;
    this.ctx = ctx;
  }
  private colour(jumps: number): Rgb {
    return ramp(jumps / Math.max(1, this.walk.steps));
  }
  /** Everything at once: quicker than one by one when much has changed. */
  private repaint(jumps: number): void {
    const { side } = this.walk;
    const image = this.ctx.createImageData(side, side);
    const shades = Array.from({ length: this.walk.steps + 1 }, (_, k) => this.colour(k));
    this.walk.jumps.forEach((k, i) => {
      if (k !== NOTHING) image.data.set([...(k >= 0 && k <= jumps ? shades[k]! : UNREACHED), 255], 4 * i);
    });
    this.ctx.putImageData(image, 0, 0);
  }
  private show(jumps: number): void {
    const { order, reachedWith, side } = this.walk;
    const count = reachedWith[jumps]!;
    if (this.painted === 0 || count < this.painted || count - this.painted > 5000) this.repaint(jumps);
    else
      for (let i = this.painted; i < count; i++) {
        const place = order[i]!;
        this.ctx.fillStyle = css(this.colour(this.walk.jumps[place]!));
        this.ctx.fillRect(place % side, Math.floor(place / side), 1, 1);
      }
    this.painted = count;
  }
  draw(ctx: CanvasRenderingContext2D, frame: Frame, dpr: number, jumps: number, picked: readonly [number, number] | null, colours: Colours): void {
    const { walk } = this;
    const { numbers, span, side } = walk;
    const { unit, width, height } = frame;
    const now = Math.min(walk.steps, Math.floor(jumps));
    ctx.clearRect(0, 0, width, height);
    // Two directions: of 1, and of i or ω.
    const [ux, uy] = [numbers.x([0, 1]), numbers.y([0, 1])];
    if (unit < 5) {
      this.show(now);
      ctx.save();
      ctx.transform(unit, 0, ux * unit, -uy * unit, frame.left(0), frame.top(0));
      ctx.imageSmoothingEnabled = unit * dpr < 2;
      ctx.imageSmoothingQuality = 'high';
      for (let i = copies(unit * dpr); i > 0; i--) ctx.drawImage(this.canvas, -span - 0.5, -span - 0.5, side, side);
      ctx.restore();
    } else {
      ctx.strokeStyle = colours.grid.css;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, frame.top(0));
      ctx.lineTo(width, frame.top(0));
      ctx.moveTo(frame.left(0), 0);
      ctx.lineTo(frame.left(0), height);
      ctx.stroke();
      // One path for each number of jumps.
      const paths = new Map<number, Path2D>();
      const [from, to] = [frame.at(0, height), frame.at(width, 0)];
      for (let b = Math.floor(from.y / uy); b <= Math.ceil(to.y / uy); b++)
        for (let a = Math.floor(from.x - ux * b); a <= Math.ceil(to.x - ux * b); a++) {
          const k = walk.jumpsTo([a, b]);
          if (k === NOTHING) continue;
          const key = k <= now ? k : -1;
          if (!paths.has(key)) paths.set(key, new Path2D());
          const [x, y] = [frame.left(a + ux * b), frame.top(uy * b)];
          paths.get(key)!.moveTo(x + 0.42 * unit, y);
          paths.get(key)!.arc(x, y, 0.42 * unit, 0, 2 * Math.PI);
        }
      for (const [k, path] of paths) {
        ctx.fillStyle = css(k < 0 ? UNREACHED : this.colour(k));
        ctx.fill(path);
      }
      ctx.fillStyle = colours.ink.css;
      ctx.beginPath();
      ctx.arc(frame.left(0), frame.top(0), 3, 0, 2 * Math.PI);
      ctx.fill();
    }
    if (picked) {
      ctx.strokeStyle = colours.ink.css;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(frame.left(numbers.x(picked)), frame.top(numbers.y(picked)), Math.max(5, 0.6 * unit), 0, 2 * Math.PI);
      ctx.stroke();
    }
  }
}

// ---- the staircase ---------------------------------------------------------------------------------

function layoutOf(width: number, height: number) {
  const room = roomOf(height);
  const waves = Math.max(50, 0.18 * room);
  return { left: 40, right: width - 16, top: 64, bottom: room - waves - 30, middle: room - waves / 2, waves };
}
/** The x that a pixel stands for. */
export function xAt(width: number, height: number, end: number, left: number): number {
  const a = layoutOf(width, height);
  return Math.min(end, Math.max(2, ((left - a.left) / (a.right - a.left)) * end));
}
const ticks = (range: number) => {
  const step = 10 ** Math.floor(Math.log10(range / 3));
  return range / step > 12 ? 5 * step : range / step > 6 ? 2 * step : step;
};

export function drawSteps(ctx: CanvasRenderingContext2D, width: number, height: number, curve: Rebuilt, place: number | null, colours: Colours): void {
  const { left, right, top, bottom, middle, waves } = layoutOf(width, height);
  const { end, count, x: xs } = curve;
  const most = 1.06 * count[end]!;
  const x = (v: number) => left + ((right - left) * v) / end;
  const y = (v: number) => bottom - ((bottom - top) * v) / most;
  const line = (values: readonly number[], to: (v: number) => number, colour: string, thick: number) => {
    ctx.strokeStyle = colour;
    ctx.lineWidth = thick;
    ctx.beginPath();
    values.forEach((v, i) => ctx.lineTo(x(xs[i]!), to(v)));
    ctx.stroke();
  };
  ctx.clearRect(0, 0, width, height);
  ctx.lineJoin = 'round';
  ctx.font = '12px system-ui, sans-serif';
  ctx.fillStyle = colours.muted.css;
  ctx.strokeStyle = colours.grid.css;
  ctx.lineWidth = 1;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'right';
  for (let v = 0; v <= most; v += ticks(most)) {
    ctx.beginPath();
    ctx.moveTo(left, y(v));
    ctx.lineTo(right, y(v));
    ctx.stroke();
    ctx.fillText(String(v), left - 8, y(v));
  }
  ctx.textBaseline = 'top';
  for (let v = 0; v <= end; v += ticks(end)) {
    ctx.textAlign = v === end ? 'right' : 'center';
    ctx.fillText(String(v), v === end ? right : x(v), bottom + 8);
  }
  line(curve.smooth, y, colours.muted.alpha(0.8), 1.5);
  ctx.strokeStyle = colours.ink.css;
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let n = 0; n < end; n++) {
    ctx.lineTo(x(n), y(count[n]!));
    ctx.lineTo(x(n + 1), y(count[n]!));
  }
  ctx.lineTo(x(end), y(count[end]!));
  ctx.stroke();
  if (curve.zeros > 0) line(curve.value, y, colours.curve.css, 2.5);

  ctx.strokeStyle = colours.grid.css;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(left, middle);
  ctx.lineTo(right, middle);
  ctx.stroke();
  const highest = Math.max(1e-9, ...curve.last.map(Math.abs));
  if (curve.zeros > 0) line(curve.last, (v) => middle - ((waves / 2) * v) / highest, colours.wave.css, 1.5);
  if (place !== null) {
    ctx.strokeStyle = colours.ink.alpha(0.6);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x(xs[place]!), top);
    ctx.lineTo(x(xs[place]!), bottom);
    ctx.stroke();
    ctx.fillStyle = curve.zeros > 0 ? colours.curve.css : colours.muted.css;
    ctx.beginPath();
    ctx.arc(x(xs[place]!), y(curve.value[place]!), 5, 0, 2 * Math.PI);
    ctx.fill();
  }
}

// ---- before the explorer loads ---------------------------------------------------------------------

/** The primes on a small spiral as one path of dashes, those of a half diagonal as another. */
export function spiralPaths(spiral: Spiral, bright: readonly Arm[]): { all: string; bright: string } {
  const marked = new Set(bright.flatMap((arm) => Array.from({ length: spiral.rings - firstRing(arm) + 1 }, (_, i) => cellOfArm(arm, firstRing(arm) + i))).map((c) => indexOf(c.x, c.y)));
  const paths = { all: '', bright: '' };
  spiral.divisors.forEach((d, i) => {
    if (d !== 2) return;
    const { x, y } = cellOf(i);
    paths[marked.has(i) ? 'bright' : 'all'] += `M${x} ${-y}h1`;
  });
  return paths;
}
