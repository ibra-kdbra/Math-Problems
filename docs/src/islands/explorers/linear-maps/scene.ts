/** Drawing of the linear map explorer on a 2D canvas, in the stage's colours. */
import type { ThemeColor } from '../../kit';
import { apply, eigen, IDENTITY, type Mat, type PowerStep, type Vec } from './linear';

export type Colours = Record<'ink' | 'muted' | 'grid' | 'mapped' | 'ring' | 'i' | 'j' | 'kept', ThemeColor>;

export interface PlaneView {
  width: number;
  height: number;
  /** Pixels per unit. */
  unit: number;
  cx: number;
  cy: number;
}

/** About 4 units to each side horizontally and 3 vertically, centred a little above the transport. */
export function planeView(width: number, height: number): PlaneView {
  return { width, height, unit: Math.min(width / 8.4, height / 6.6), cx: width / 2, cy: height * 0.48 };
}
export const toScreen = (p: PlaneView, v: Vec): [number, number] => [p.cx + p.unit * v.x, p.cy - p.unit * v.y];
export const toPlane = (p: PlaneView, x: number, y: number): Vec => ({ x: (x - p.cx) / p.unit, y: (p.cy - y) / p.unit });

const FONT = '600 15px "Inter Variable", Inter, system-ui, sans-serif';

function line(ctx: CanvasRenderingContext2D, p: PlaneView, u: Vec, v: Vec) {
  ctx.moveTo(...toScreen(p, u));
  ctx.lineTo(...toScreen(p, v));
}

function grid(ctx: CanvasRenderingContext2D, p: PlaneView, m: Mat, reach: number, colour: string, width: number) {
  for (const axes of [false, true]) {
    ctx.beginPath();
    for (let k = -reach; k <= reach; k++) {
      if ((k === 0) !== axes) continue;
      line(ctx, p, apply(m, { x: k, y: -reach }), apply(m, { x: k, y: reach }));
      line(ctx, p, apply(m, { x: -reach, y: k }), apply(m, { x: reach, y: k }));
    }
    ctx.strokeStyle = colour;
    ctx.lineWidth = axes ? width + 1 : width;
    ctx.stroke();
  }
}

function arrow(ctx: CanvasRenderingContext2D, p: PlaneView, tip: Vec, colour: string, width: number, label?: string, halo?: string) {
  const [x0, y0] = toScreen(p, { x: 0, y: 0 });
  const [x1, y1] = toScreen(p, tip);
  const length = Math.hypot(x1 - x0, y1 - y0);
  ctx.fillStyle = colour;
  ctx.strokeStyle = colour;
  const ux = length > 0 ? (x1 - x0) / length : 1;
  const uy = length > 0 ? (y1 - y0) / length : 0;
  if (length < 3) {
    ctx.beginPath();
    ctx.arc(x1, y1, width + 1, 0, 2 * Math.PI);
    ctx.fill();
  } else {
    const head = Math.min(5 + 2.6 * width, length / 1.6);
    const bx = x1 - head * ux;
    const by = y1 - head * uy;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(bx, by);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(bx - 0.45 * head * uy, by + 0.45 * head * ux);
    ctx.lineTo(bx + 0.45 * head * uy, by - 0.45 * head * ux);
    ctx.fill();
  }
  if (label) {
    ctx.font = FONT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const lx = x1 + 16 * ux;
    const ly = y1 + 16 * uy;
    if (halo) {
      ctx.lineWidth = 4;
      ctx.strokeStyle = halo;
      ctx.lineJoin = 'round';
      ctx.strokeText(label, lx, ly);
    }
    ctx.fillText(label, lx, ly);
  }
}

function keptLines(ctx: CanvasRenderingContext2D, p: PlaneView, m: Mat, c: Colours) {
  ctx.save();
  ctx.setLineDash([9, 6]);
  ctx.strokeStyle = c.kept.css;
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (const v of eigen(m).vectors) line(ctx, p, { x: -12 * v.x, y: -12 * v.y }, { x: 12 * v.x, y: 12 * v.y });
  ctx.stroke();
  ctx.restore();
}

function ring(ctx: CanvasRenderingContext2D, p: PlaneView, m: Mat, colour: string, width: number) {
  ctx.beginPath();
  for (let k = 0; k <= 96; k++) {
    const t = (2 * Math.PI * k) / 96;
    const [x, y] = toScreen(p, apply(m, { x: Math.cos(t), y: Math.sin(t) }));
    if (k) ctx.lineTo(x, y);
    else ctx.moveTo(x, y);
  }
  ctx.strokeStyle = colour;
  ctx.lineWidth = width;
  ctx.stroke();
}

export interface Show {
  kept: boolean;
  ring: boolean;
  plain: boolean;
  square: boolean;
}

/** The plane under `now` (the map on its way), with the directions that the finished map `m` keeps. */
export function drawMap(ctx: CanvasRenderingContext2D, p: PlaneView, m: Mat, now: Mat, show: Show, c: Colours, background: string) {
  ctx.clearRect(0, 0, p.width, p.height);
  if (show.plain) grid(ctx, p, IDENTITY, 9, c.grid.css, 1);
  grid(ctx, p, now, 14, c.mapped.alpha(0.55), 1.25);
  if (show.square) {
    ctx.beginPath();
    ctx.moveTo(...toScreen(p, { x: 0, y: 0 }));
    ctx.lineTo(...toScreen(p, { x: now.a, y: now.c }));
    ctx.lineTo(...toScreen(p, { x: now.a + now.b, y: now.c + now.d }));
    ctx.lineTo(...toScreen(p, { x: now.b, y: now.d }));
    ctx.closePath();
    ctx.fillStyle = c.mapped.alpha(0.2);
    ctx.fill();
  }
  if (show.kept) keptLines(ctx, p, m, c);
  if (show.ring) ring(ctx, p, now, c.ring.css, 2.5);
  arrow(ctx, p, { x: now.a, y: now.c }, c.i.css, 4, 'i', background);
  arrow(ctx, p, { x: now.b, y: now.d }, c.j.css, 4, 'j', background);
}

/** Power iteration: the unit vectors so far, the newest on top, against the directions the map keeps. */
export function drawPowers(ctx: CanvasRenderingContext2D, p: PlaneView, m: Mat, steps: readonly PowerStep[], c: Colours, background: string) {
  // One unit fills more of the stage here: every iterate has length 1.
  const near = { ...p, unit: p.unit * 2.3 };
  ctx.clearRect(0, 0, p.width, p.height);
  grid(ctx, near, IDENTITY, 5, c.grid.css, 1);
  keptLines(ctx, near, m, c);
  ring(ctx, near, IDENTITY, c.muted.alpha(0.6), 1.5);
  const last = steps.length - 1;
  steps.forEach((s, k) => {
    if (k < last) arrow(ctx, near, s.v, c.ring.alpha(0.18 + (0.5 * k) / Math.max(1, last)), 2);
  });
  if (last >= 0) arrow(ctx, near, steps[last]!.v, c.i.css, 4.5, last === 0 ? 'v₀' : `v${[...String(last)].map((d) => '₀₁₂₃₄₅₆₇₈₉'[Number(d)]).join('')}`, background);
}
