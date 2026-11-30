/** Helpers for the <Chart> component: data normalisation, nice ticks and downsampling. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export interface Series {
  name: string;
  points: [number, number][];
}

/** Rows like [{ t: 0, x: 1, y: 2 }] -> one series per y key. */
export function seriesFromRows(rows: Record<string, number>[], x: string, ys: string[]): Series[] {
  return ys.map((y) => ({ name: y, points: rows.map((r) => [Number(r[x]), Number(r[y])] as [number, number]) }));
}

/** Load a JSON data file from src/data/charts/ (rows or { series }). */
export function loadChartFile(file: string): unknown {
  const path = join(process.cwd(), 'src', 'data', 'charts', file.replace(/^\/+/, ''));
  return JSON.parse(readFileSync(path, 'utf8'));
}

export function niceStep(span: number, count: number): number {
  const raw = span / Math.max(1, count);
  const power = Math.pow(10, Math.floor(Math.log10(raw)));
  const error = raw / power;
  const factor = error >= 7.5 ? 10 : error >= 3.5 ? 5 : error >= 1.5 ? 2 : 1;
  return factor * power;
}

export function niceTicks(min: number, max: number, count = 5): { ticks: number[]; min: number; max: number } {
  if (min === max) {
    min -= 1;
    max += 1;
  }
  const step = niceStep(max - min, count);
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(Math.round(v / step) * step);
  return { ticks, min: lo, max: hi };
}

/** Keep at most `max` points, evenly spaced (endpoints kept). */
export function downsample<T>(points: T[], max: number): T[] {
  if (points.length <= max) return points;
  const out: T[] = [];
  const step = (points.length - 1) / (max - 1);
  for (let i = 0; i < max; i++) out.push(points[Math.round(i * step)]!);
  return out;
}

export function formatNumber(v: number): string {
  if (!Number.isFinite(v)) return String(v);
  const abs = Math.abs(v);
  if (abs !== 0 && (abs >= 1e5 || abs < 1e-3)) return v.toExponential(2).replace('e', '×10^').replace('+', '');
  return String(Number(v.toPrecision(4)));
}
