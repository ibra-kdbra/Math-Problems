/** Drawing of f, f', the Taylor polynomial and the tangent on a canvas. */
import { clamp, drawAxes, fromPx, toPx, type View2D } from '../_shared/plot';

export interface Curve {
  fn: (x: number) => number;
  color: string;
  width: number;
  dash?: number[];
}

export interface PlotColors {
  grid: string;
  axis: string;
  label: string;
  ink: string;
}

/** Strokes y = fn(x) over the visible x range, breaking the path at undefined values and at poles. */
export function strokeCurve(ctx: CanvasRenderingContext2D, view: View2D, w: number, h: number, curve: Curve) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, w, h);
  ctx.clip();
  ctx.strokeStyle = curve.color;
  ctx.lineWidth = curve.width;
  ctx.lineJoin = 'round';
  ctx.setLineDash(curve.dash ?? []);
  ctx.beginPath();
  const step = 1.5;
  let prevY = NaN;
  let prevValue = NaN;
  let pen = false;
  for (let px = -step; px <= w + step; px += step) {
    const [x] = fromPx(view, w, h, px, 0);
    const value = curve.fn(x);
    const [, py] = toPx(view, w, h, 0, value);
    const finite = Number.isFinite(value) && Math.abs(py) < 1e7;
    if (!finite) {
      pen = false;
      prevY = NaN;
      continue;
    }
    const pole = pen && Math.abs(py - prevY) > h * 1.5 && prevValue * value < 0;
    if (!pen || pole) {
      ctx.moveTo(px, py);
      pen = true;
    } else {
      ctx.lineTo(px, py);
    }
    prevY = py;
    prevValue = value;
  }
  ctx.stroke();
  ctx.restore();
}

export function drawPlot(
  ctx: CanvasRenderingContext2D,
  view: View2D,
  w: number,
  h: number,
  colors: PlotColors,
  curves: Curve[],
  point: { x: number; y: number; color: string } | null,
  cursor: number | null,
) {
  ctx.clearRect(0, 0, w, h);
  drawAxes(ctx, view, w, h, { grid: colors.grid, axis: colors.axis, label: colors.label }, { x: 'x', y: 'y' });
  for (const curve of curves) strokeCurve(ctx, view, w, h, curve);
  if (cursor !== null) {
    const [px] = toPx(view, w, h, cursor, 0);
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = colors.label;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(Math.round(px) + 0.5, 0);
    ctx.lineTo(Math.round(px) + 0.5, h);
    ctx.stroke();
    ctx.restore();
  }
  if (point && Number.isFinite(point.y)) {
    const [px, py] = toPx(view, w, h, point.x, point.y);
    ctx.fillStyle = point.color;
    ctx.strokeStyle = colors.ink;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(clamp(px, -20, w + 20), clamp(py, -20, h + 20), 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (point) {
    const [px] = toPx(view, w, h, point.x, 0);
    ctx.strokeStyle = point.color;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([2, 4]);
    ctx.beginPath();
    ctx.moveTo(px, 0);
    ctx.lineTo(px, h);
    ctx.stroke();
    ctx.setLineDash([]);
  }
}

/** A view that shows the part of f around `center`, with y fitted to the middle 90% of the values. */
export function fitView(fn: (x: number) => number, center: number, halfWidth: number, w: number, h: number): View2D {
  const values: number[] = [];
  for (let i = 0; i <= 240; i++) {
    const v = fn(center - halfWidth + (2 * halfWidth * i) / 240);
    if (Number.isFinite(v) && Math.abs(v) < 1e9) values.push(v);
  }
  let lo = -2;
  let hi = 2;
  if (values.length >= 2) {
    values.sort((a, b) => a - b);
    lo = values[Math.floor(values.length * 0.04)]!;
    hi = values[Math.ceil(values.length * 0.96) - 1]!;
    if (hi - lo < 1e-9) {
      lo -= 1;
      hi += 1;
    }
    const pad = (hi - lo) * 0.18;
    lo -= pad;
    hi += pad;
  }
  const span = Math.min(hi - lo, 1e6);
  return { cx: center, cy: (lo + hi) / 2, sx: w / (2 * halfWidth), sy: h / span };
}
