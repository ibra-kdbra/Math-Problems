/** Drawing of the double pendulum explorer on a 2D canvas: the pendulums, and the flip map with its axes. */
import type { ThemeColor } from '../../kit';
import { elbow, tip, type Point, type Run, type System } from './pendulum';

export type Colours = Record<'ink' | 'muted' | 'first' | 'last', ThemeColor>;

export interface PlaneView {
  /** Pixels per metre. */
  unit: number;
  cx: number;
  cy: number;
}
/** The circle that the lower mass can reach fits between the top of the stage and the transport. */
export function planeView(width: number, height: number, s: System): PlaneView {
  const [top, bottom] = [14, 74];
  return { unit: Math.max(60, Math.min(width * 0.96, height - top - bottom)) / (2 * (s.l1 + s.l2)), cx: width / 2, cy: (height + top - bottom) / 2 };
}
export const toScreen = (v: PlaneView, p: Point): [number, number] => [v.cx + v.unit * p.x, v.cy - v.unit * p.y];

const mix = (a: ThemeColor, b: ThemeColor, t: number, alpha: number) => `rgb(${Math.round(a.r + t * (b.r - a.r))} ${Math.round(a.g + t * (b.g - a.g))} ${Math.round(a.b + t * (b.b - a.b))} / ${alpha})`;

function dot(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, 2 * Math.PI);
  ctx.fillStyle = fill;
  ctx.fill();
}

/** With few pendulums the rods are ink and every mass is drawn; with many, thin rods in this many colours do. */
const FEW = 10;
const SHADES = 24;

export function drawRun(ctx: CanvasRenderingContext2D, width: number, height: number, run: Run, trails: boolean, c: Colours) {
  const { system: s, states, count } = run;
  const v = planeView(width, height, s);
  ctx.clearRect(0, 0, width, height);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.arc(v.cx, v.cy, v.unit * (s.l1 + s.l2), 0, 2 * Math.PI);
  ctx.strokeStyle = c.muted.alpha(0.35);
  ctx.lineWidth = 1.25;
  ctx.stroke();
  if (trails) {
    // Older parts are fainter. Flat ends, because round ones would overlap in dots where two parts meet.
    ctx.lineCap = 'butt';
    const parts = 24;
    ctx.lineWidth = 2.5;
    for (const [trail, colour] of count > 1 ? ([[run.last, c.last], [run.first, c.first]] as const) : ([[run.first, c.first]] as const)) {
      for (let k = 0; k < parts; k++) {
        const from = Math.floor(((trail.length - 1) * k) / parts);
        const to = Math.floor(((trail.length - 1) * (k + 1)) / parts);
        if (to <= from) continue;
        ctx.beginPath();
        for (let i = from; i <= to; i++) {
          const [x, y] = toScreen(v, trail[i]!);
          if (i === from) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = colour.alpha((0.85 * (k + 1)) / parts);
        ctx.stroke();
      }
    }
    ctx.lineCap = 'round';
  }
  const heavy = Math.max(s.m1, s.m2);
  const size = Math.max(0.6, Math.min(1, v.unit / 110));
  const radius = (m: number) => size * (5 + 9 * Math.cbrt(m / heavy));
  const rods = (i: number) => {
    const [ex, ey] = toScreen(v, elbow(s, states, 4 * i));
    const [tx, ty] = toScreen(v, tip(s, states, 4 * i));
    ctx.moveTo(v.cx, v.cy);
    ctx.lineTo(ex, ey);
    ctx.lineTo(tx, ty);
    return [ex, ey, tx, ty] as const;
  };
  const many = count > FEW;
  if (many) {
    // One stroke for all the rods of a colour: far cheaper than one for each pendulum.
    ctx.lineWidth = 1.5;
    const shades = Math.min(SHADES, count);
    for (let k = shades - 1; k >= 0; k--) {
      ctx.beginPath();
      for (let i = Math.ceil((k * count) / shades); i < ((k + 1) * count) / shades; i++) rods(i);
      ctx.strokeStyle = mix(c.first, c.last, k / (shades - 1), 0.7);
      ctx.stroke();
    }
  }
  // The masses, the first pendulum on top.
  for (let i = many ? 0 : count - 1; i >= 0; i--) {
    const colour = mix(c.first, c.last, count > 1 ? i / (count - 1) : 0, 1);
    ctx.beginPath();
    const [ex, ey, tx, ty] = rods(i);
    ctx.lineWidth = many ? 1.5 : 3;
    ctx.strokeStyle = many ? colour : c.ink.alpha(0.85);
    ctx.stroke();
    dot(ctx, ex, ey, radius(s.m1), colour);
    dot(ctx, tx, ty, radius(s.m2), colour);
  }
  dot(ctx, v.cx, v.cy, 4.5, c.muted.css);
}

// ---- the flip map ------------------------------------------------------------------------------------

export interface Square {
  x: number;
  y: number;
  side: number;
}
/**
 * The square of the map, with room for the numbers at its left and below it, clear of the live values (top left) and
 * the buttons (top right): between them, beside the values and below the buttons, or below both, whichever is largest.
 */
export function mapSquare(width: number, height: number): Square {
  const below = height - (width < 704 ? 98 : 46); // narrow frames have the button of the panel at the bottom
  const places = [
    { left: 226, top: 12, right: 140 },
    { left: 226, top: 56, right: 20 },
    { left: 44, top: 100, right: 20 },
  ].map((p) => ({ ...p, side: Math.max(40, Math.min(width - p.left - p.right, below - p.top)) }));
  const best = places.reduce((a, b) => (b.side > a.side ? b : a));
  return { x: best.left + (width - best.left - best.right - best.side) / 2, y: best.top, side: best.side };
}
/** Angles in degrees at a place of the picture, or null outside the square. */
export function anglesAt(q: Square, x: number, y: number): { upper: number; lower: number } | null {
  const u = (x - q.x) / q.side;
  const v = (y - q.y) / q.side;
  return u < 0 || u > 1 || v < 0 || v > 1 ? null : { upper: 360 * u - 180, lower: 180 - 360 * v };
}

export function drawMap(ctx: CanvasRenderingContext2D, width: number, height: number, picture: CanvasImageSource, start: { upper: number; lower: number }, c: Colours) {
  const q = mapSquare(width, height);
  ctx.clearRect(0, 0, width, height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(picture, q.x, q.y, q.side, q.side);
  ctx.fillStyle = c.muted.css;
  ctx.font = '12px system-ui, sans-serif';
  for (const degree of [-180, -90, 0, 90, 180]) {
    const f = (degree + 180) / 360;
    const text = `${degree < 0 ? '−' : ''}${Math.abs(degree)}°`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(text, q.x + f * q.side, q.y + q.side + 6);
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, q.x - 6, Math.max(q.y + 5, Math.min(q.y + q.side - 5, q.y + (1 - f) * q.side)));
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText('upper angle across, lower angle up', q.x + q.side / 2, q.y + q.side + 21);
  const x = q.x + ((start.upper + 180) / 360) * q.side;
  const y = q.y + ((180 - start.lower) / 360) * q.side;
  for (const [colour, line] of [['rgb(0 0 0 / 0.8)', 5], ['#fff', 2]] as const) {
    ctx.beginPath();
    ctx.arc(x, y, 7, 0, 2 * Math.PI);
    ctx.strokeStyle = colour;
    ctx.lineWidth = line;
    ctx.stroke();
  }
}
