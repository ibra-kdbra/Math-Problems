import { useMemo, type KeyboardEvent } from 'react';
import { formatBytes, formatTime, tickBytes, type Group } from './data';
import styles from './analysis.module.css';

export const GROUP_COLOR: Record<Group, string> = {
  'RSA-OAEP': 'var(--domain-2)',
  ECDSA: 'var(--domain-4)',
  'ML-KEM': 'var(--domain-1)',
  'Kyber (round 3)': 'var(--domain-9)',
  FrodoKEM: 'var(--domain-3)',
  BIKE: 'var(--domain-7)',
  sntrup761: 'var(--domain-5)',
  Falcon: 'var(--domain-6)',
  'ML-DSA': 'var(--domain-8)',
};

export interface BarItem {
  key: string;
  label: string;
  group: Group;
  classical: boolean;
  value: number;
  /** Upper whisker (95th percentile). */
  high?: number;
  text: string;
}

/**
 * The charts are drawn in pixels at the width they are given (a viewBox as wide as the svg), so their
 * text is exactly 12 px and never scaled down. Rows are tall enough for it.
 */
const ROW = 26;
const TOP = 28;
const BOTTOM = 56;

export const dims = (width: number) => {
  const W = Math.max(340, Math.floor(width));
  return { W, LABEL: Math.min(176, Math.max(128, Math.round(W * 0.24))), RIGHT: 132 };
};

/** Decades covering [lo, hi]. */
function decades(lo: number, hi: number): number[] {
  const out: number[] = [];
  for (let e = Math.floor(Math.log10(lo)); e <= Math.ceil(Math.log10(hi)); e++) out.push(10 ** e);
  return out;
}

export function chartHeight(rows: number) {
  return TOP + rows * ROW + BOTTOM;
}

export const sizeChartHeight = (rows: number) => TOP + rows * SIZE_ROW + BOTTOM;
const SIZE_ROW = 56;

interface AxisProps {
  ticks: number[];
  x: (v: number) => number;
  height: number;
  format: (v: number) => string;
  title: string;
  width: number;
}

function Axis({ ticks, x, height, format, title, width }: AxisProps) {
  const { W, LABEL, RIGHT } = dims(width);
  return (
    <g>
      {ticks.map((t) => (
        <g key={t}>
          <line className={styles.gridLine} x1={x(t)} x2={x(t)} y1={TOP - 6} y2={height - BOTTOM + 8} />
          <text className={styles.tick} x={x(t)} y={height - BOTTOM + 24} textAnchor="middle">
            {format(t)}
          </text>
        </g>
      ))}
      <text className={styles.axisTitle} x={LABEL + (W - LABEL - RIGHT) / 2} y={height - 8} textAnchor="middle">
        {title}
      </text>
    </g>
  );
}

function ItemLabel({ item, y, active, rowH = ROW }: { item: Pick<BarItem, 'label' | 'group' | 'classical'>; y: number; active: boolean; rowH?: number }) {
  return (
    <g>
      <rect x={6} y={y + rowH / 2 - 5} width={10} height={10} rx={item.classical ? 1.5 : 5} fill={GROUP_COLOR[item.group]} />
      <text className={[styles.rowLabel, active ? styles.rowLabelActive : ''].join(' ')} x={22} y={y + rowH / 2 + 4}>
        {item.label}
      </text>
    </g>
  );
}

export function BarChart({ items, log, active, onActive, title, unit, width }: { items: BarItem[]; log: boolean; active: number; onActive: (i: number) => void; title: string; unit: string; width: number }) {
  const { W, LABEL, RIGHT } = dims(width);
  const height = chartHeight(items.length);
  const { x, ticks, format } = useMemo(() => {
    const maxV = Math.max(...items.map((i) => i.high ?? i.value), 1);
    const minV = Math.min(...items.map((i) => i.value), maxV);
    const innerW = W - LABEL - RIGHT;
    if (log) {
      const ds = decades(Math.max(minV * 0.8, 1e-3), maxV * 1.2);
      const lo = Math.log10(ds[0]!);
      const hi = Math.log10(ds[ds.length - 1]!);
      return { x: (v: number) => LABEL + ((Math.log10(Math.max(v, 1e-9)) - lo) / (hi - lo || 1)) * innerW, ticks: ds, format: unit === 'time' ? formatTime : formatBytes };
    }
    const top = maxV * 1.05;
    const step = 10 ** Math.floor(Math.log10(top / 4));
    const stepNice = [1, 2, 5, 10].map((m) => m * step).find((s) => top / s <= 6) ?? step * 10;
    const t: number[] = [];
    for (let v = 0; v <= top; v += stepNice) t.push(v);
    return { x: (v: number) => LABEL + (v / top) * innerW, ticks: t, format: unit === 'time' ? formatTime : formatBytes };
  }, [items, log, unit, W, LABEL, RIGHT]);
  const base = LABEL;
  return (
    <svg className={styles.chart} width={W} height={height} viewBox={`0 0 ${W} ${height}`} data-stage-surface>
      <Axis ticks={ticks} x={x} height={height} format={format} width={width} title={`${title}${log ? ' (logarithmic scale)' : ''}`} />
      {items.map((item, i) => {
        const y = TOP + i * ROW;
        const isActive = i === active;
        return (
          <g key={item.key} onPointerEnter={() => onActive(i)} onPointerDown={() => onActive(i)}>
            {isActive && <rect className={styles.rowBackground} x={0} y={y} width={W} height={ROW} />}
            <ItemLabel item={item} y={y} active={isActive} />
            <rect x={base} y={y + 6} width={Math.max(2, x(item.value) - base)} height={ROW - 12} rx={2.5} fill={GROUP_COLOR[item.group]} opacity={isActive ? 1 : 0.82} />
            {item.high !== undefined && item.high > item.value && (
              <g className={styles.whisker}>
                <line x1={x(item.value)} x2={x(item.high)} y1={y + ROW / 2} y2={y + ROW / 2} />
                <line x1={x(item.high)} x2={x(item.high)} y1={y + 7} y2={y + ROW - 7} />
              </g>
            )}
            <text className={styles.valueLabel} x={x(item.high ?? item.value) + 6} y={y + ROW / 2 + 4}>
              {item.text}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export interface SizeItem {
  key: string;
  label: string;
  group: Group;
  classical: boolean;
  publicKey: number;
  secretKey: number;
  output: number;
}

const SIZE_COLORS = ['var(--domain-1)', 'var(--domain-8)', 'var(--domain-3)'];
export const SIZE_NAMES = ['Public key', 'Secret key', 'Ciphertext or signature'];

export function SizeChart({ items, log, active, onActive, width }: { items: SizeItem[]; log: boolean; active: number; onActive: (i: number) => void; width: number }) {
  const { W, LABEL, RIGHT } = dims(width);
  const height = sizeChartHeight(items.length);
  const x = useMemo(() => {
    const maxV = Math.max(...items.flatMap((i) => [i.publicKey, i.secretKey, i.output]), 1);
    const innerW = W - LABEL - RIGHT + 40;
    if (log) {
      const lo = 1;
      const hi = Math.ceil(Math.log10(maxV * 1.2));
      return { f: (v: number) => LABEL + ((Math.log10(Math.max(v, 1)) - lo) / (hi - lo)) * innerW, ticks: decades(10, 10 ** hi).filter((t) => t <= 10 ** hi) };
    }
    const top = maxV * 1.05;
    const step = 10 ** Math.floor(Math.log10(top / 4));
    const stepNice = [1, 2, 5, 10].map((m) => m * step).find((s) => top / s <= 6) ?? step * 10;
    const t: number[] = [];
    for (let v = 0; v <= top; v += stepNice) t.push(v);
    return { f: (v: number) => LABEL + (v / top) * innerW, ticks: t };
  }, [items, log, W, LABEL, RIGHT]);
  return (
    <svg className={styles.chart} width={W} height={height} viewBox={`0 0 ${W} ${height}`} data-stage-surface>
      <Axis ticks={x.ticks} x={x.f} height={height} format={tickBytes} width={width} title={`Bytes${log ? ' (logarithmic scale)' : ''}`} />
      {items.map((item, i) => {
        const y = TOP + i * SIZE_ROW;
        const isActive = i === active;
        const values = [item.publicKey, item.secretKey, item.output];
        return (
          <g key={item.key} onPointerEnter={() => onActive(i)} onPointerDown={() => onActive(i)}>
            {isActive && <rect className={styles.rowBackground} x={0} y={y} width={W} height={SIZE_ROW} />}
            <ItemLabel item={item} y={y} active={isActive} rowH={SIZE_ROW} />
            {values.map((v, k) => (
              <g key={k}>
                <rect x={LABEL} y={y + 4 + k * 16} width={Math.max(2, x.f(v) - LABEL)} height={11} rx={2} fill={SIZE_COLORS[k]} opacity={isActive ? 1 : 0.85} />
                <text className={styles.valueLabel} x={x.f(v) + 5} y={y + 14 + k * 16}>
                  {formatBytes(v)}
                </text>
              </g>
            ))}
          </g>
        );
      })}
    </svg>
  );
}

export interface PointItem {
  key: string;
  label: string;
  group: Group;
  classical: boolean;
  category: number | null;
  /** Bytes on the wire (x) and time (y, in microseconds). */
  bytes: number;
  time: number;
}

export function Scatter({ items, active, onActive, xTitle, yTitle, width }: { items: PointItem[]; active: number; onActive: (i: number) => void; xTitle: string; yTitle: string; width: number }) {
  const { W } = dims(width);
  const H = 400;
  const L = 74;
  const R = 22;
  const T = 16;
  const B = 56;
  const { fx, fy, xt, yt } = useMemo(() => {
    const xs = items.map((i) => i.bytes);
    const ys = items.map((i) => i.time);
    const xlo = Math.floor(Math.log10(Math.min(...xs, 1000)) - 0.0001);
    const xhi = Math.ceil(Math.log10(Math.max(...xs, 1000)) + 0.0001);
    const ylo = Math.floor(Math.log10(Math.min(...ys, 10)) - 0.0001);
    const yhi = Math.ceil(Math.log10(Math.max(...ys, 10)) + 0.0001);
    return {
      fx: (v: number) => L + ((Math.log10(v) - xlo) / (xhi - xlo)) * (W - L - R),
      fy: (v: number) => H - B - ((Math.log10(v) - ylo) / (yhi - ylo)) * (H - B - T),
      xt: Array.from({ length: xhi - xlo + 1 }, (_, i) => 10 ** (xlo + i)),
      yt: Array.from({ length: yhi - ylo + 1 }, (_, i) => 10 ** (ylo + i)),
    };
  }, [items, W]);
  return (
    <svg className={styles.chart} width={W} height={H} viewBox={`0 0 ${W} ${H}`} data-stage-surface>
      {xt.map((t) => (
        <g key={`x${t}`}>
          <line className={styles.gridLine} x1={fx(t)} x2={fx(t)} y1={T} y2={H - B} />
          <text className={styles.tick} x={fx(t)} y={H - B + 18} textAnchor="middle">
            {tickBytes(t)}
          </text>
        </g>
      ))}
      {yt.map((t) => (
        <g key={`y${t}`}>
          <line className={styles.gridLine} x1={L} x2={W - R} y1={fy(t)} y2={fy(t)} />
          <text className={styles.tick} x={L - 8} y={fy(t) + 4} textAnchor="end">
            {formatTime(t)}
          </text>
        </g>
      ))}
      <text className={styles.axisTitle} x={L + (W - L - R) / 2} y={H - 10} textAnchor="middle">
        {xTitle}
      </text>
      <text className={styles.axisTitle} x={14} y={T + (H - B - T) / 2} textAnchor="middle" transform={`rotate(-90 14 ${T + (H - B - T) / 2})`}>
        {yTitle}
      </text>
      {items.map((p, i) => {
        const cx = fx(p.bytes);
        const cy = fy(p.time);
        const isActive = i === active;
        const color = GROUP_COLOR[p.group];
        return (
          <g key={p.key} onPointerEnter={() => onActive(i)} onPointerDown={() => onActive(i)}>
            {p.classical ? <rect x={cx - 8} y={cy - 8} width={16} height={16} rx={2} fill={color} stroke="var(--stage-bg)" strokeWidth={isActive ? 2.5 : 1.2} /> : <circle cx={cx} cy={cy} r={9} fill={color} stroke="var(--stage-bg)" strokeWidth={isActive ? 2.5 : 1.2} />}
            {p.category && (
              <text className={styles.pointText} x={cx} y={cy + 4} textAnchor="middle">
                {p.category}
              </text>
            )}
            {isActive && (
              <text className={styles.pointLabel} x={cx + (cx > W - 190 ? -13 : 13)} y={cy - 11} textAnchor={cx > W - 190 ? 'end' : 'start'}>
                {p.label}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

export function arrowNavigation(count: number, active: number, onActive: (i: number) => void) {
  return (e: KeyboardEvent) => {
    if (count === 0) return;
    const step = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0;
    if (step) {
      e.preventDefault();
      onActive(Math.min(count - 1, Math.max(0, active + step)));
    } else if (e.key === 'Home') {
      e.preventDefault();
      onActive(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      onActive(count - 1);
    }
  };
}
