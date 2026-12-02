/** Helpers for 2D plots drawn on a canvas: tick values, number formatting and a value-to-pixel view. */

/** "Nice" tick positions (1, 2, 5 times a power of ten) covering [lo, hi] with about `target` ticks. */
export function niceTicks(lo: number, hi: number, target = 8): { ticks: number[]; step: number } {
  const span = hi - lo;
  if (!(span > 0) || !Number.isFinite(span)) return { ticks: [], step: 1 };
  const raw = span / Math.max(1, target);
  const pow = 10 ** Math.floor(Math.log10(raw));
  const f = raw / pow;
  const step = (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * pow;
  const ticks: number[] = [];
  const first = Math.ceil(lo / step - 1e-9);
  const last = Math.floor(hi / step + 1e-9);
  for (let i = first; i <= last && ticks.length < 200; i++) ticks.push(Number((i * step).toPrecision(12)));
  return { ticks, step };
}

/** A tick label with as few decimals as the step needs. */
export function tickLabel(v: number, step: number): string {
  if (v === 0) return '0';
  const a = Math.abs(v);
  if (a >= 1e6 || a < 1e-4) return v.toExponential(1).replace('e+', 'e').replace('-', '−');
  const decimals = Math.max(0, Math.min(8, -Math.floor(Math.log10(step))));
  return v.toFixed(decimals).replace('-', '−');
}

export interface View2D {
  cx: number;
  cy: number;
  /** Pixels per unit on the x axis and on the y axis. */
  sx: number;
  sy: number;
}

export function toPx(v: View2D, w: number, h: number, x: number, y: number): [number, number] {
  return [w / 2 + (x - v.cx) * v.sx, h / 2 - (y - v.cy) * v.sy];
}

export function fromPx(v: View2D, w: number, h: number, px: number, py: number): [number, number] {
  return [v.cx + (px - w / 2) / v.sx, v.cy - (py - h / 2) / v.sy];
}

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Short number text with up to `sig` significant figures and no trailing zeros. */
export function short(v: number, sig = 5): string {
  if (Number.isNaN(v)) return 'undefined';
  if (!Number.isFinite(v)) return v > 0 ? '∞' : '−∞';
  if (v === 0) return '0';
  const a = Math.abs(v);
  const s = a >= 1e9 || a < 1e-4 ? v.toExponential(sig - 1) : Number(v.toPrecision(sig)).toString();
  return s.replace('-', '−');
}

/** Draws grid, axes and labels of a plot. Colours are CSS colour strings. */
export function drawAxes(
  ctx: CanvasRenderingContext2D,
  view: View2D,
  w: number,
  h: number,
  colors: { grid: string; axis: string; label: string },
  labels?: { x?: string; y?: string },
) {
  const [x0, y1] = fromPx(view, w, h, 0, 0);
  const [x1, y0] = fromPx(view, w, h, w, h);
  const xs = niceTicks(x0, x1, Math.max(3, Math.round(w / 90)));
  const ys = niceTicks(y0, y1, Math.max(3, Math.round(h / 60)));
  ctx.lineWidth = 1;
  ctx.font = '11px ui-sans-serif, system-ui, sans-serif';
  ctx.fillStyle = colors.label;
  ctx.strokeStyle = colors.grid;
  ctx.beginPath();
  for (const t of xs.ticks) {
    const [px] = toPx(view, w, h, t, 0);
    ctx.moveTo(Math.round(px) + 0.5, 0);
    ctx.lineTo(Math.round(px) + 0.5, h);
  }
  for (const t of ys.ticks) {
    const [, py] = toPx(view, w, h, 0, t);
    ctx.moveTo(0, Math.round(py) + 0.5);
    ctx.lineTo(w, Math.round(py) + 0.5);
  }
  ctx.stroke();
  const [ax, ay] = toPx(view, w, h, 0, 0);
  const axisX = clamp(ax, 0, w);
  const axisY = clamp(ay, 0, h);
  ctx.strokeStyle = colors.axis;
  ctx.beginPath();
  ctx.moveTo(0, Math.round(axisY) + 0.5);
  ctx.lineTo(w, Math.round(axisY) + 0.5);
  ctx.moveTo(Math.round(axisX) + 0.5, 0);
  ctx.lineTo(Math.round(axisX) + 0.5, h);
  ctx.stroke();
  ctx.textBaseline = 'top';
  ctx.textAlign = 'center';
  const labelY = clamp(axisY + 4, 2, h - 14);
  for (const t of xs.ticks) {
    if (t === 0 && ax >= 0 && ax <= w) continue;
    const [px] = toPx(view, w, h, t, 0);
    ctx.fillText(tickLabel(t, xs.step), clamp(px, 14, w - 14), labelY);
  }
  ctx.textAlign = 'left';
  const onRight = axisX > w - 40;
  ctx.textAlign = onRight ? 'right' : 'left';
  ctx.textBaseline = 'middle';
  const labelX = onRight ? axisX - 5 : axisX + 5;
  for (const t of ys.ticks) {
    if (t === 0) continue;
    const [, py] = toPx(view, w, h, 0, t);
    ctx.fillText(tickLabel(t, ys.step), clamp(labelX, 4, w - 4), clamp(py, 8, h - 8));
  }
  if (labels?.x) {
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText(labels.x, w - 6, h - 4);
  }
  if (labels?.y) {
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(labels.y, 6, 4);
  }
}
