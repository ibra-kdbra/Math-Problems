/** Drawing of the epicycle explorer on a 2D canvas, in the stage's colours. */
import type { ThemeColor } from '../../kit';
import { arms, type Point, type Series } from './fourier';

export type Colours = Record<'ink' | 'muted' | 'circle' | 'trace', ThemeColor>;

export interface PlaneView {
  width: number;
  height: number;
  /** Pixels per unit. */
  unit: number;
  cx: number;
  cy: number;
}

/** The whole curve, a little above the transport; with a pen to follow, that point in the middle and 7 times closer. */
export function planeView(width: number, height: number, follow?: Point): PlaneView {
  const unit = Math.min(width, height * 0.94) / 3;
  const cy = height * 0.48;
  if (!follow) return { width, height, unit, cx: width / 2, cy };
  const near = 7 * unit;
  return { width, height, unit: near, cx: width / 2 - near * follow.x, cy: cy + near * follow.y };
}
const toScreen = (v: PlaneView, p: Point): [number, number] => [v.cx + v.unit * p.x, v.cy - v.unit * p.y];
export const toPlane = (v: PlaneView, x: number, y: number): Point => ({ x: (x - v.cx) / v.unit, y: (v.cy - y) / v.unit });

function trail(ctx: CanvasRenderingContext2D, v: PlaneView, points: readonly Point[], from: number, to: number) {
  ctx.beginPath();
  for (let i = from; i <= to; i++) {
    const p = toScreen(v, points[((i % points.length) + points.length) % points.length]!);
    if (i === from) ctx.moveTo(...p);
    else ctx.lineTo(...p);
  }
  ctx.stroke();
}

export interface Scene {
  series: Series;
  circles: number;
  /** The curve of those circles at equal steps of t. */
  drawn: readonly Point[];
  original: readonly Point[];
  t: number;
  show: { circles: boolean; original: boolean; follow: boolean };
}

export function drawScene(ctx: CanvasRenderingContext2D, width: number, height: number, s: Scene, c: Colours) {
  const joints = arms(s.series, s.circles, s.t);
  const pen = joints[joints.length - 1]!;
  const v = planeView(width, height, s.show.follow ? pen : undefined);
  ctx.clearRect(0, 0, width, height);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (s.show.original) {
    ctx.strokeStyle = c.muted.alpha(0.55);
    ctx.lineWidth = 1.5;
    trail(ctx, v, s.original, 0, s.original.length);
  }
  // The trace fades with age, over one whole turn.
  const n = s.drawn.length;
  const now = s.t * n;
  const parts = 32;
  ctx.lineWidth = 3.5;
  for (let k = 0; k < parts; k++) {
    ctx.strokeStyle = c.trace.alpha(0.16 + (0.84 * (k + 1)) / parts);
    trail(ctx, v, s.drawn, Math.floor(now - n + (n * k) / parts) + 1, Math.floor(now - n + (n * (k + 1)) / parts));
  }
  if (s.show.circles) {
    ctx.lineWidth = 1.25;
    for (let i = 0; i + 1 < joints.length; i++) {
      const r = v.unit * s.series.terms[i]!.radius;
      if (r < 0.6) continue;
      const [x, y] = toScreen(v, joints[i]!);
      ctx.beginPath();
      ctx.arc(x, y, r, 0, 2 * Math.PI);
      ctx.strokeStyle = c.circle.alpha(0.6);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(...toScreen(v, joints[i + 1]!));
      ctx.strokeStyle = c.ink.alpha(0.8);
      ctx.stroke();
    }
  }
  ctx.beginPath();
  ctx.arc(...toScreen(v, pen), 5, 0, 2 * Math.PI);
  ctx.fillStyle = c.trace.css;
  ctx.fill();
}

/** The line being drawn, with a faint line that will close it. */
export function drawStroke(ctx: CanvasRenderingContext2D, width: number, height: number, stroke: readonly Point[], c: Colours) {
  const v = planeView(width, height);
  ctx.clearRect(0, 0, width, height);
  if (stroke.length < 2) return;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = c.trace.css;
  ctx.lineWidth = 3.5;
  trail(ctx, v, stroke, 0, stroke.length - 1);
  ctx.setLineDash([6, 6]);
  ctx.strokeStyle = c.muted.css;
  ctx.lineWidth = 1.5;
  trail(ctx, v, stroke, stroke.length - 1, stroke.length);
  ctx.setLineDash([]);
}
