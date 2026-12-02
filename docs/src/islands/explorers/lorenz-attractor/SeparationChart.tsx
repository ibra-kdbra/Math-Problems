import { useEffect, useRef, type RefObject } from 'react';
import { useHiDPICanvas, useThemeColors, type ThemeColor } from '../../kit';
import { CLASSIC, LYAPUNOV_CLASSIC, type LorenzParams, type LorenzSim } from './lorenz';
import styles from './lorenz.module.css';

const SPEC = { ink: '--stage-ink', muted: '--stage-ink-muted', grid: '--stage-grid', line: '--color-accent', ref: '--domain-2' } as const;
/** Visible time span of the chart, in time units. */
const WINDOW = 40;
const SUPERSCRIPT: Record<string, string> = { '-': '⁻', '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹' };
const power10 = (k: number) => `10${String(k).replace(/./g, (c) => SUPERSCRIPT[c] ?? c)}`;

function isClassic(p: LorenzParams): boolean {
  return Math.abs(p.sigma - CLASSIC.sigma) < 0.05 && Math.abs(p.rho - CLASSIC.rho) < 0.05 && Math.abs(p.beta - CLASSIC.beta) < 0.02;
}

/**
 * log10 of the distance between the two closest trajectories against time. Under chaos it rises
 * along a straight line of slope lambda / ln 10 (dashed, for the classic parameters) until it
 * saturates at the size of the attractor.
 */
export function SeparationChart({ simRef, paramsRef, drawRef }: { simRef: RefObject<LorenzSim | null>; paramsRef: RefObject<LorenzParams>; drawRef: RefObject<() => void> }) {
  const { ref, metricsRef, get2d, metrics } = useHiDPICanvas();
  const theme = useThemeColors(SPEC);
  const colorsRef = useRef<Record<keyof typeof SPEC, ThemeColor>>(theme.colors);
  colorsRef.current = theme.colors;

  useEffect(() => {
    const draw = () => {
      const ctx = get2d();
      const sim = simRef.current;
      const { width: w, height: h } = metricsRef.current;
      if (!ctx || !sim || w < 10) return;
      const c = colorsRef.current;
      ctx.clearRect(0, 0, w, h);
      const left = 48;
      const right = 10;
      const top = 8;
      const bottom = 20;
      const pw = w - left - right;
      const ph = h - top - bottom;
      const data = sim.history;
      const t1 = Math.max(WINDOW, sim.time);
      const t0 = t1 - WINDOW;
      let lo = 0;
      let hi = 2;
      const first = data.find((d) => d.t >= t0);
      for (const d of data) {
        if (d.t < t0) continue;
        const l = Math.log10(Math.max(d.d, 1e-12));
        lo = Math.min(lo, Math.floor(l));
        hi = Math.max(hi, Math.ceil(l));
      }
      if (!first) lo = -3;
      lo = Math.max(lo, -12);
      const X = (t: number) => left + ((t - t0) / WINDOW) * pw;
      const Y = (l: number) => top + (1 - (l - lo) / (hi - lo)) * ph;

      ctx.font = '12px JetBrains Mono Variable, ui-monospace, monospace';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'right';
      ctx.lineWidth = 1;
      const decades = hi - lo;
      const every = Math.ceil(decades / 6);
      for (let k = lo; k <= hi; k += every) {
        const y = Math.round(Y(k)) + 0.5;
        ctx.strokeStyle = c.grid.css;
        ctx.beginPath();
        ctx.moveTo(left, y);
        ctx.lineTo(left + pw, y);
        ctx.stroke();
        ctx.fillStyle = c.muted.css;
        ctx.fillText(power10(k), left - 6, y);
      }
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      for (let t = Math.ceil(t0 / 10) * 10; t <= t1; t += 10) {
        const x = Math.round(X(t)) + 0.5;
        ctx.strokeStyle = c.grid.css;
        ctx.beginPath();
        ctx.moveTo(x, top);
        ctx.lineTo(x, top + ph);
        ctx.stroke();
        ctx.fillStyle = c.muted.css;
        ctx.fillText(String(t), x, top + ph + 4);
      }
      ctx.save();
      ctx.beginPath();
      ctx.rect(left, top, pw, ph);
      ctx.clip();
      // Prediction: d(t) = d0 exp(lambda t), the line the data should follow while chaotic.
      const params = paramsRef.current;
      if (isClassic(params) && data.length > 2) {
        const d0 = Math.log10(Math.max(data[0]!.d, 1e-12));
        const slope = LYAPUNOV_CLASSIC / Math.LN10;
        ctx.setLineDash([5, 4]);
        ctx.lineWidth = 1.4;
        ctx.strokeStyle = c.ref.css;
        ctx.beginPath();
        ctx.moveTo(X(data[0]!.t), Y(d0));
        ctx.lineTo(X(data[0]!.t + (hi - d0) / slope), Y(hi));
        ctx.stroke();
        ctx.setLineDash([]);
      }
      if (data.length > 1) {
        ctx.lineWidth = 1.8;
        ctx.lineJoin = 'round';
        ctx.strokeStyle = c.line.css;
        ctx.beginPath();
        let started = false;
        for (const d of data) {
          if (d.t < t0 - 1) continue;
          const x = X(d.t);
          const y = Y(Math.log10(Math.max(d.d, 1e-12)));
          if (started) ctx.lineTo(x, y);
          else ctx.moveTo(x, y);
          started = true;
        }
        ctx.stroke();
      }
      ctx.restore();
    };
    drawRef.current = draw;
    draw();
  }, [drawRef, get2d, metricsRef, paramsRef, simRef, metrics, theme.colors]);

  return (
    <div className={styles.chart}>
      <canvas ref={ref} className={styles.chartCanvas} role="img" aria-label="Chart of the distance between the two closest trajectories on a logarithmic scale against time" />
    </div>
  );
}
