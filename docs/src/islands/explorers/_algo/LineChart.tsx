/**
 * Canvas line chart for the algorithm explorers: linear or logarithmic axes, titled axes, dashed
 * reference curves, point markers and vertical markers. Colours come from the site's tokens, so it
 * follows the theme. It redraws whenever its props change (pass a changing `version` for data that
 * is mutated in place).
 */
import { useEffect, useMemo, useRef } from 'react';
import { useHiDPICanvas, useThemeColors } from '../../kit';
import styles from './algo.module.css';

export interface ChartSeries {
  id: string;
  /** Plain text label (used by a legend outside the chart). */
  label: string;
  /** CSS custom property, for example `--domain-1`. */
  color: string;
  xs: ArrayLike<number>;
  ys: ArrayLike<number>;
  /** Number of leading points to draw (default: all). */
  count?: number;
  dashed?: boolean;
  /** Draw a dot at every point instead of (or as well as) the line. */
  dots?: boolean;
  noLine?: boolean;
  width?: number;
  /** Dot radius in pixels (default 4.5, with an outline; smaller dots have none). */
  radius?: number;
  /** Draw the line as a staircase (value held until the next x). */
  step?: boolean;
}

export interface ChartMarker {
  x: number;
  label?: string;
}

export interface LineChartProps {
  series: readonly ChartSeries[];
  /** Change it to force a redraw after mutating data in place. */
  version?: number;
  xLabel: string;
  yLabel: string;
  xScale?: 'linear' | 'log';
  yScale?: 'linear' | 'log';
  xDomain?: readonly [number, number];
  yDomain?: readonly [number, number];
  markers?: readonly ChartMarker[];
  /** Explicit x tick values (in data units); default: nice ticks, or decades on a log axis. */
  xTicks?: readonly number[];
  ariaLabel: string;
  /** CSS block size (default 12rem). */
  height?: string;
  /** Number formatter for linear tick labels. */
  formatX?: (v: number) => string;
  formatY?: (v: number) => string;
}

const SUPERSCRIPT: Record<string, string> = { '-': '⁻', '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹' };
export const power10 = (k: number) => `10${String(k).replace(/./g, (c) => SUPERSCRIPT[c] ?? c)}`;

function niceStep(range: number, target: number): number {
  const raw = range / Math.max(1, target);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const f = raw / mag;
  return (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * mag;
}

export function niceTicks(lo: number, hi: number, target = 5): number[] {
  if (!(hi > lo)) return [lo];
  const step = niceStep(hi - lo, target);
  const out: number[] = [];
  for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + step * 1e-9; v += step) out.push(+v.toPrecision(12));
  return out;
}

function defaultFormat(v: number): string {
  const a = Math.abs(v);
  if (a !== 0 && (a >= 1e5 || a < 1e-3)) return v.toExponential(0).replace('e+', 'e');
  return String(+v.toPrecision(4));
}

export function LineChart({ series, version = 0, xLabel, yLabel, xScale = 'linear', yScale = 'linear', xDomain, yDomain, markers, xTicks, ariaLabel, height = '12rem', formatX = defaultFormat, formatY = defaultFormat }: LineChartProps) {
  const { ref, get2d, metricsRef, metrics } = useHiDPICanvas();
  const spec = useMemo(() => {
    const s: Record<string, string> = { ink: '--stage-ink', muted: '--stage-ink-muted', grid: '--stage-grid', edge: '--stage-edge' };
    series.forEach((d, i) => (s[`c${i}`] = d.color));
    return s;
  }, [series]);
  const theme = useThemeColors(spec);
  const latest = useRef({ series, xScale, yScale, xDomain, yDomain, markers, xTicks, xLabel, yLabel, formatX, formatY });
  latest.current = { series, xScale, yScale, xDomain, yDomain, markers, xTicks, xLabel, yLabel, formatX, formatY };

  useEffect(() => {
    const ctx = get2d();
    const { width: w, height: h } = metricsRef.current;
    if (!ctx || !theme.ready || w < 20) return;
    const L = latest.current;
    const c = theme.colors;
    ctx.clearRect(0, 0, w, h);
    const left = 62;
    const right = 12;
    const top = 10;
    const bottom = 42;
    const pw = w - left - right;
    const ph = h - top - bottom;

    // Data extent.
    let x0 = Infinity;
    let x1 = -Infinity;
    let y0 = Infinity;
    let y1 = -Infinity;
    for (const s of L.series) {
      const n = Math.min(s.count ?? s.xs.length, s.xs.length);
      for (let i = 0; i < n; i++) {
        const x = s.xs[i]!;
        const y = s.ys[i]!;
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
        if (L.xScale === 'log' && x <= 0) continue;
        if (L.yScale === 'log' && y <= 0) continue;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
    if (L.xDomain) [x0, x1] = L.xDomain;
    if (L.yDomain) [y0, y1] = L.yDomain;
    if (!Number.isFinite(x0) || !Number.isFinite(y0)) {
      x0 = 0;
      x1 = 1;
      y0 = L.yScale === 'log' ? 1 : 0;
      y1 = L.yScale === 'log' ? 10 : 1;
    }
    if (x1 <= x0) x1 = x0 + 1;
    if (y1 <= y0) y1 = y0 * (L.yScale === 'log' ? 10 : 1) + 1;
    const tx = (v: number) => (L.xScale === 'log' ? Math.log10(v) : v);
    const ty = (v: number) => (L.yScale === 'log' ? Math.log10(v) : v);
    let ax0 = tx(x0);
    let ax1 = tx(x1);
    let ay0 = ty(y0);
    let ay1 = ty(y1);
    if (L.yScale === 'log') {
      ay0 = Math.floor(ay0 - 1e-9);
      ay1 = Math.ceil(ay1 + 1e-9);
      if (ay1 === ay0) ay1 = ay0 + 1;
    } else if (!L.yDomain) {
      const pad = (ay1 - ay0) * 0.06 || 1;
      ay1 += pad;
      if (ay0 !== 0) ay0 -= pad;
    }
    if (L.xScale === 'log' && !L.xDomain) {
      ax0 = Math.floor(ax0 - 1e-9);
      ax1 = Math.ceil(ax1 + 1e-9);
    }
    const X = (v: number) => left + ((tx(v) - ax0) / (ax1 - ax0)) * pw;
    const Y = (v: number) => top + (1 - (ty(v) - ay0) / (ay1 - ay0)) * ph;

    ctx.font = '12px JetBrains Mono Variable, ui-monospace, monospace';
    ctx.lineWidth = 1;
    // Axes ticks and grid.
    const yTicks = L.yScale === 'log' ? Array.from({ length: Math.round(ay1 - ay0) + 1 }, (_, i) => ay0 + i) : niceTicks(ay0, ay1, Math.max(2, Math.floor(ph / 38)));
    const yEvery = L.yScale === 'log' ? Math.max(1, Math.ceil(yTicks.length / Math.max(2, Math.floor(ph / 26)))) : 1;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    yTicks.forEach((t, i) => {
      if (i % yEvery) return;
      const y = Math.round(top + (1 - (t - ay0) / (ay1 - ay0)) * ph) + 0.5;
      ctx.strokeStyle = c.grid.css;
      ctx.beginPath();
      ctx.moveTo(left, y);
      ctx.lineTo(left + pw, y);
      ctx.stroke();
      ctx.fillStyle = c.muted.css;
      ctx.fillText(L.yScale === 'log' ? power10(t) : L.formatY(t), left - 6, y);
    });
    const xTickList: number[] = L.xTicks
      ? L.xTicks.map((v) => tx(v))
      : L.xScale === 'log'
        ? Array.from({ length: Math.max(0, Math.floor(ax1 + 1e-9) - Math.ceil(ax0 - 1e-9)) + 1 }, (_, i) => Math.ceil(ax0 - 1e-9) + i)
        : niceTicks(ax0, ax1, Math.max(2, Math.floor(pw / 70)));
    const xEvery = L.xTicks || L.xScale === 'log' ? Math.max(1, Math.ceil(xTickList.length / Math.max(2, Math.floor(pw / 46)))) : 1;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    xTickList.forEach((t, i) => {
      if (i % xEvery) return;
      const x = Math.round(left + ((t - ax0) / (ax1 - ax0)) * pw) + 0.5;
      ctx.strokeStyle = c.grid.css;
      ctx.beginPath();
      ctx.moveTo(x, top);
      ctx.lineTo(x, top + ph);
      ctx.stroke();
      ctx.fillStyle = c.muted.css;
      ctx.fillText(L.xTicks ? L.formatX(L.xScale === 'log' ? 10 ** t : t) : L.xScale === 'log' ? power10(t) : L.formatX(t), x, top + ph + 4);
    });
    ctx.strokeStyle = c.edge.css;
    ctx.strokeRect(left + 0.5, top + 0.5, pw, ph);

    // Axis titles.
    ctx.fillStyle = c.muted.css;
    ctx.font = '12px Inter Variable, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText(L.xLabel, left + pw / 2, h - 2);
    ctx.save();
    ctx.translate(12, top + ph / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.textBaseline = 'middle';
    ctx.fillText(L.yLabel, 0, 0);
    ctx.restore();

    // Series.
    ctx.save();
    ctx.beginPath();
    ctx.rect(left, top - 2, pw, ph + 4);
    ctx.clip();
    L.series.forEach((s, k) => {
      const col = c[`c${k}`]!;
      const n = Math.min(s.count ?? s.xs.length, s.xs.length);
      ctx.strokeStyle = col.css;
      ctx.fillStyle = col.css;
      ctx.lineWidth = s.width ?? 1.8;
      ctx.lineJoin = 'round';
      ctx.setLineDash(s.dashed ? [5, 4] : []);
      if (!s.noLine) {
        ctx.beginPath();
        let started = false;
        let prevY = 0;
        for (let i = 0; i < n; i++) {
          const xv = s.xs[i]!;
          const yv = s.ys[i]!;
          if (!Number.isFinite(xv) || !Number.isFinite(yv) || (L.xScale === 'log' && xv <= 0) || (L.yScale === 'log' && yv <= 0)) continue;
          const px = X(xv);
          const py = Y(yv);
          if (!started) ctx.moveTo(px, py);
          else {
            if (s.step) ctx.lineTo(px, prevY);
            ctx.lineTo(px, py);
          }
          prevY = py;
          started = true;
        }
        ctx.stroke();
      }
      ctx.setLineDash([]);
      if (s.dots) {
        for (let i = 0; i < n; i++) {
          const xv = s.xs[i]!;
          const yv = s.ys[i]!;
          if (!Number.isFinite(xv) || !Number.isFinite(yv) || (L.xScale === 'log' && xv <= 0) || (L.yScale === 'log' && yv <= 0)) continue;
          ctx.beginPath();
          const rad = s.radius ?? 4.5;
          ctx.arc(X(xv), Y(yv), rad, 0, Math.PI * 2);
          ctx.fill();
          if (rad >= 4) {
            ctx.lineWidth = 1.5;
            ctx.strokeStyle = c.ink.css;
            ctx.stroke();
          }
        }
      }
    });
    for (const m of L.markers ?? []) {
      if (L.xScale === 'log' && m.x <= 0) continue;
      const x = Math.round(X(m.x)) + 0.5;
      ctx.strokeStyle = c.ink.css;
      ctx.setLineDash([2, 3]);
      ctx.beginPath();
      ctx.moveTo(x, top);
      ctx.lineTo(x, top + ph);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
    for (const m of L.markers ?? []) {
      if (!m.label || (L.xScale === 'log' && m.x <= 0)) continue;
      ctx.fillStyle = c.ink.css;
      ctx.font = '12px JetBrains Mono Variable, ui-monospace, monospace';
      const x = X(m.x);
      ctx.textAlign = x > left + pw - 60 ? 'right' : 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(m.label, x + (x > left + pw - 60 ? -4 : 4), top + 2);
    }
  }, [get2d, metricsRef, metrics, theme, version, series, xScale, yScale, xDomain, yDomain, markers, xTicks, xLabel, yLabel, formatX, formatY]);

  return (
    <div className={styles.chart} style={{ blockSize: height }}>
      <canvas ref={ref} className={styles.chartCanvas} role="img" aria-label={ariaLabel} data-chart />
    </div>
  );
}
