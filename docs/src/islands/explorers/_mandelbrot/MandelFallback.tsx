/**
 * Server-rendered stand-in for the Mandelbrot explorers: a coarse picture of the set as run-length
 * encoded SVG rectangles (rows of equal escape-time band), computed with the same escape counts as
 * the explorer. No window or document access.
 */
import { escapeSample } from './mandelbrot';
import styles from './mandel.module.css';

const COLUMNS = 96;
const ROWS = 64;
const BANDS = 7;

function bands(): number[][] {
  const out: number[][] = [];
  const span = 3.2;
  for (let j = 0; j < ROWS; j++) {
    const row: number[] = [];
    for (let i = 0; i < COLUMNS; i++) {
      const x = -0.75 + ((i + 0.5) / COLUMNS - 0.5) * span;
      const y = (0.5 - (j + 0.5) / ROWS) * span * (ROWS / COLUMNS);
      const s = escapeSample(x, y, 60);
      row.push(s.inside ? BANDS : Math.min(BANDS - 1, Math.floor(Math.log2(s.count + 1) * 1.15)));
    }
    out.push(row);
  }
  return out;
}

export function MandelFallback({ label }: { label: string }) {
  const grid = bands();
  const cw = 100 / COLUMNS;
  const ch = 66.67 / ROWS;
  const rects: { x: number; y: number; w: number; band: number }[] = [];
  grid.forEach((row, j) => {
    let start = 0;
    for (let i = 1; i <= COLUMNS; i++) {
      if (i === COLUMNS || row[i] !== row[start]) {
        rects.push({ x: start, y: j, w: i - start, band: row[start]! });
        start = i;
      }
    }
  });
  return (
    <svg className={styles.fallbackSvg} viewBox="0 0 100 66.67" preserveAspectRatio="xMidYMid slice" role="img" aria-label={label}>
      <rect width="100" height="66.67" fill="var(--stage-bg)" />
      {rects.map((r, i) => (
        <rect
          key={i}
          x={(r.x * cw).toFixed(2)}
          y={(r.y * ch).toFixed(2)}
          width={(r.w * cw + 0.03).toFixed(2)}
          height={(ch + 0.03).toFixed(2)}
          fill={r.band === BANDS ? 'var(--stage-ink)' : 'var(--domain-1)'}
          fillOpacity={r.band === BANDS ? 0.92 : 0.1 + (0.8 * (BANDS - 1 - r.band)) / (BANDS - 1)}
        />
      ))}
    </svg>
  );
}
