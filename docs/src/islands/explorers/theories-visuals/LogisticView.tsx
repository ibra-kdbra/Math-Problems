/**
 * The logistic map: a zoomable bifurcation diagram, the Lyapunov exponent under it on the same r
 * axis, and the cobweb plot of the r under the cursor.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { Button, ButtonRow, ExplorerFrame, Formula, Legend, PanelSection, Presets, Readout, Readouts, SERIES, Slider, Stage, Toggle, useHiDPICanvas, useThemeColors } from '../../kit';
import shared from '../_dynamics/shared.module.css';
import { niceTicks, decimalsFor, overlayInsets, type Rect } from './plot';
import {
  ACCUMULATION_POINT,
  FEIGENBAUM_DELTA,
  PERIOD_DOUBLING,
  attractorPeriod,
  bifurcationDensity,
  cobweb,
  fixedPoint,
  lyapunov,
  lyapunovCurve,
  orbitTail,
  period2,
  type DiagramWindow,
} from './theories';
import { useDocked } from './useDocked';

const SPEC = {
  ink: '--stage-ink',
  muted: '--stage-ink-muted',
  grid: '--stage-grid',
  s0: SERIES[0],
  s1: SERIES[1],
  s2: SERIES[2],
  s3: SERIES[3],
  cink: '--color-fg',
  cmuted: '--color-fg-muted',
  cgrid: '--color-border',
} as const;

const FULL: DiagramWindow = { r0: 2.4, r1: 4, x0: 0, x1: 1 };
const LY_RANGE: [number, number] = [-1.5, 0.9];
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

type Insets = ReturnType<typeof overlayInsets>;

/** The diagram's plot area: below the live-values band and above the Controls button, when they are there. */
function plotRect(w: number, h: number, ins: Insets): Rect {
  const l = w < 480 ? 44 : 54;
  const t = ins.top || 12;
  const b = 34 + ins.bottom;
  return { x: l, y: t, w: Math.max(10, w - l - 16), h: Math.max(10, h - t - b) };
}

/** The Lyapunov chart in the panel. */
function chartRect(w: number, h: number): Rect {
  return { x: 34, y: 8, w: Math.max(10, w - 34 - 8), h: Math.max(10, h - 8 - 22) };
}

interface WindowPreset {
  id: string;
  name: string;
  note: string;
  win: DiagramWindow;
  r: number;
}

const WINDOWS: WindowPreset[] = [
  { id: 'full', name: 'Project diagram', note: 'r from 2.4 to 4: fixed point, doubling, chaos and its windows.', win: FULL, r: 3.74 },
  { id: 'doubling', name: 'Period doubling', note: 'r from 2.9 to 3.6: branches split at the Feigenbaum points.', win: { r0: 2.9, r1: 3.6, x0: 0.25, x1: 0.95 }, r: 3.5 },
  { id: 'onset', name: 'Onset of chaos', note: 'Around r = 3.5699, where the doublings accumulate.', win: { r0: 3.54, r1: 3.6, x0: 0.45, x1: 0.9 }, r: 3.58 },
  { id: 'period3', name: 'Period-3 window', note: 'From r = 1 + √8 = 3.8284, it doubles to 6, 12 and back to chaos.', win: { r0: 3.8, r1: 3.9, x0: 0.1, x1: 1 }, r: 3.835 },
];

export function LogisticView({ switcher, title, summary }: { switcher: ReactNode; title: string; summary: string }) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const diagram = useHiDPICanvas();
  const lyap = useHiDPICanvas();
  const cob = useHiDPICanvas();
  const docked = useDocked(stageRef);
  const ins = overlayInsets(diagram.metrics.width, false, docked);
  const insRef = useRef(ins);
  insRef.current = ins;
  const theme = useThemeColors(SPEC);
  const themeRef = useRef(theme);
  themeRef.current = theme;

  const [win, setWin] = useState<DiagramWindow>(FULL);
  const [preset, setPreset] = useState<string | null>('full');
  const [r, setR] = useState(3.74);
  const [start, setStart] = useState(0.4);
  const [iterations, setIterations] = useState(599);
  const [keep, setKeep] = useState(200);
  const [overlays, setOverlays] = useState(true);
  const [cobSteps, setCobSteps] = useState(40);
  const [rect, setRect] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const [note, setNote] = useState('');

  const plotCache = useRef<HTMLCanvasElement | null>(null);
  const lyapData = useRef<Float64Array>(new Float64Array(0));
  const drawQueued = useRef(0);

  const pxToR = useCallback((px: number, w: number) => {
    const pr = plotRect(w, 0, insRef.current);
    return win.r0 + ((px - pr.x) / pr.w) * (win.r1 - win.r0);
  }, [win]);

  // ---- rebuild the cached diagram and the Lyapunov curve when the data changes ---------------------
  const rebuild = useCallback(() => {
    const m = diagram.metricsRef.current;
    const t = themeRef.current;
    if (m.width === 0 || !t.ready) return;
    const pr = plotRect(m.width, m.height, insRef.current);
    const pw = Math.max(1, Math.round(pr.w * m.dpr));
    const ph = Math.max(1, Math.round(pr.h * m.dpr));
    const cache = (plotCache.current ??= document.createElement('canvas'));
    cache.width = pw;
    cache.height = ph;
    const density = bifurcationDensity(win, pw, ph, start, iterations, keep);
    const ctx = cache.getContext('2d')!;
    const img = ctx.createImageData(pw, ph);
    const c = t.colors.s0;
    const px = img.data;
    const dark = t.scheme === 'dark';
    for (let i = 0; i < density.length; i++) {
      const n = density[i]!;
      if (n === 0) continue;
      const o = 4 * i;
      px[o] = c.r;
      px[o + 1] = c.g;
      px[o + 2] = c.b;
      px[o + 3] = Math.min(255, (dark ? 90 : 110) + 38 * n);
    }
    ctx.putImageData(img, 0, 0);
    const lm = lyap.metricsRef.current;
    const lcols = Math.max(2, Math.round(chartRect(lm.width || 280, 0).w));
    lyapData.current = lyapunovCurve(win.r0, win.r1, lcols, start);
  }, [win, start, iterations, keep, diagram.metricsRef, lyap.metricsRef]);

  const drawAll = useCallback(() => {
    const t = themeRef.current;
    if (!t.ready) return;
    const col = t.colors;
    // ---- diagram
    {
      const m = diagram.metricsRef.current;
      const ctx = diagram.get2d();
      if (ctx && m.width > 0) {
        const pr = plotRect(m.width, m.height, insRef.current);
        ctx.clearRect(0, 0, m.width, m.height);
        // grid and ticks
        ctx.font = '12px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillStyle = col.muted.css;
        ctx.strokeStyle = col.grid.css;
        ctx.lineWidth = 1;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        const rTicks = niceTicks(win.r0, win.r1, Math.max(3, Math.floor(pr.w / 90)));
        const rStep = rTicks.length > 1 ? rTicks[1]! - rTicks[0]! : 1;
        for (const v of rTicks) {
          const x = Math.round(pr.x + ((v - win.r0) / (win.r1 - win.r0)) * pr.w) + 0.5;
          ctx.beginPath();
          ctx.moveTo(x, pr.y);
          ctx.lineTo(x, pr.y + pr.h);
          ctx.stroke();
          ctx.fillText(v.toFixed(decimalsFor(rStep)), x, pr.y + pr.h + 6);
        }
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        const xTicks = niceTicks(win.x0, win.x1, 5);
        const xStep = xTicks.length > 1 ? xTicks[1]! - xTicks[0]! : 1;
        for (const v of xTicks) {
          const y = Math.round(pr.y + ((win.x1 - v) / (win.x1 - win.x0)) * pr.h) + 0.5;
          ctx.beginPath();
          ctx.moveTo(pr.x, y);
          ctx.lineTo(pr.x + pr.w, y);
          ctx.stroke();
          ctx.fillText(v.toFixed(decimalsFor(xStep)), pr.x - 6, y);
        }
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillText('r (growth rate)', pr.x + pr.w / 2, pr.y + pr.h + 22);
        ctx.save();
        ctx.translate(10, pr.y + pr.h / 2);
        ctx.rotate(-Math.PI / 2);
        ctx.textBaseline = 'top';
        ctx.fillText('x (last iterates)', 0, -4);
        ctx.restore();

        ctx.save();
        ctx.beginPath();
        ctx.rect(pr.x, pr.y, pr.w, pr.h);
        ctx.clip();
        if (plotCache.current) ctx.drawImage(plotCache.current, pr.x, pr.y, pr.w, pr.h);

        const toX = (rv: number) => pr.x + ((rv - win.r0) / (win.r1 - win.r0)) * pr.w;
        const toY = (xv: number) => pr.y + ((win.x1 - xv) / (win.x1 - win.x0)) * pr.h;
        if (overlays) {
          ctx.setLineDash([5, 4]);
          ctx.lineWidth = 1.25;
          ctx.strokeStyle = col.s1.alpha(0.9);
          ctx.beginPath();
          let pen = false;
          for (let px = 0; px <= pr.w; px += 2) {
            const rv = win.r0 + (px / pr.w) * (win.r1 - win.r0);
            if (rv <= 1) continue;
            const y = toY(fixedPoint(rv));
            if (!pen) ctx.moveTo(pr.x + px, y);
            else ctx.lineTo(pr.x + px, y);
            pen = true;
          }
          ctx.stroke();
          ctx.strokeStyle = col.s2.alpha(0.9);
          for (const sign of [0, 1] as const) {
            ctx.beginPath();
            pen = false;
            for (let px = 0; px <= pr.w; px += 2) {
              const rv = win.r0 + (px / pr.w) * (win.r1 - win.r0);
              if (rv <= 3) continue;
              const y = toY(period2(rv)[sign]);
              if (!pen) ctx.moveTo(pr.x + px, y);
              else ctx.lineTo(pr.x + px, y);
              pen = true;
            }
            ctx.stroke();
          }
          // Feigenbaum points
          ctx.setLineDash([2, 4]);
          ctx.strokeStyle = col.muted.alpha(0.7);
          ctx.fillStyle = col.muted.css;
          ctx.font = '12px Inter, system-ui, sans-serif';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'top';
          const marks: [number, string][] = PERIOD_DOUBLING.slice(0, 4).map((v, i) => [v, `r${'₁₂₃₄'[i]}`]);
          marks.push([ACCUMULATION_POINT, 'r∞']);
          let lastLabel = -100;
          for (const [v, label] of marks) {
            if (v < win.r0 || v > win.r1) continue;
            const x = Math.round(toX(v)) + 0.5;
            ctx.beginPath();
            ctx.moveTo(x, pr.y);
            ctx.lineTo(x, pr.y + pr.h);
            ctx.stroke();
            if (x - lastLabel > 22) {
              ctx.fillText(label, x + 3, pr.y + 3);
              lastLabel = x;
            }
          }
          ctx.setLineDash([]);
        }
        // cursor: line and the orbit's last iterates in that column
        if (r >= win.r0 && r <= win.r1) {
          const x = Math.round(toX(r)) + 0.5;
          ctx.strokeStyle = col.s3.css;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(x, pr.y);
          ctx.lineTo(x, pr.y + pr.h);
          ctx.stroke();
          ctx.fillStyle = col.s3.css;
          for (const xv of orbitTail(r, start, iterations, Math.min(keep, 60))) {
            ctx.beginPath();
            ctx.arc(x - 0.5, toY(xv), 2.4, 0, 2 * Math.PI);
            ctx.fill();
          }
        }
        if (rect) {
          ctx.setLineDash([4, 3]);
          ctx.lineWidth = 1.5;
          ctx.strokeStyle = col.ink.css;
          ctx.fillStyle = col.ink.alpha(0.08);
          const x = Math.min(rect.x0, rect.x1);
          const y = Math.min(rect.y0, rect.y1);
          ctx.fillRect(x, y, Math.abs(rect.x1 - rect.x0), Math.abs(rect.y1 - rect.y0));
          ctx.strokeRect(x, y, Math.abs(rect.x1 - rect.x0), Math.abs(rect.y1 - rect.y0));
        }
        ctx.restore();
        ctx.strokeStyle = col.muted.alpha(0.5);
        ctx.lineWidth = 1;
        ctx.strokeRect(pr.x + 0.5, pr.y + 0.5, pr.w, pr.h);
      }
    }
    // ---- Lyapunov exponent
    {
      const m = lyap.metricsRef.current;
      const ctx = lyap.get2d();
      if (ctx && m.width > 0) {
        const pr = chartRect(m.width, m.height);
        ctx.clearRect(0, 0, m.width, m.height);
        const toY = (v: number) => pr.y + ((LY_RANGE[1] - v) / (LY_RANGE[1] - LY_RANGE[0])) * pr.h;
        ctx.font = '12px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = col.cmuted.css;
        ctx.strokeStyle = col.cgrid.css;
        ctx.lineWidth = 1;
        for (const v of [-1, 0]) {
          const y = Math.round(toY(v)) + 0.5;
          ctx.beginPath();
          ctx.moveTo(pr.x, y);
          ctx.lineTo(pr.x + pr.w, y);
          ctx.stroke();
          ctx.fillText(v.toString(), pr.x - 6, y);
        }
        ctx.save();
        ctx.beginPath();
        ctx.rect(pr.x, pr.y, pr.w, pr.h);
        ctx.clip();
        const data = lyapData.current;
        const zero = toY(0);
        ctx.fillStyle = col.s1.alpha(0.22);
        ctx.beginPath();
        let open = false;
        const cols = data.length;
        for (let i = 0; i < cols; i++) {
          const x = pr.x + ((i + 0.5) / cols) * pr.w;
          const y = toY(Math.max(0, clamp(data[i]!, LY_RANGE[0], LY_RANGE[1])));
          if (data[i]! > 0) {
            if (!open) {
              ctx.moveTo(x, zero);
              open = true;
            }
            ctx.lineTo(x, y);
          } else if (open) {
            ctx.lineTo(x, zero);
            ctx.closePath();
            open = false;
          }
        }
        if (open) {
          ctx.lineTo(pr.x + pr.w, zero);
          ctx.closePath();
        }
        ctx.fill();
        ctx.strokeStyle = col.s0.css;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        for (let i = 0; i < cols; i++) {
          const x = pr.x + ((i + 0.5) / cols) * pr.w;
          const y = toY(clamp(data[i]!, LY_RANGE[0], LY_RANGE[1]));
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
        if (r >= win.r0 && r <= win.r1) {
          const x = Math.round(pr.x + ((r - win.r0) / (win.r1 - win.r0)) * pr.w) + 0.5;
          ctx.strokeStyle = col.s3.css;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(x, pr.y);
          ctx.lineTo(x, pr.y + pr.h);
          ctx.stroke();
        }
        ctx.restore();
        ctx.fillStyle = col.cmuted.css;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.font = '12px Inter, system-ui, sans-serif';
        ctx.fillText('λ > 0: chaos', pr.x + 6, pr.y + 3);
        ctx.font = '12px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.textAlign = 'left';
        ctx.fillText(win.r0.toFixed(decimalsFor((win.r1 - win.r0) / 4)), pr.x, pr.y + pr.h + 5);
        ctx.textAlign = 'right';
        ctx.fillText(win.r1.toFixed(decimalsFor((win.r1 - win.r0) / 4)), pr.x + pr.w, pr.y + pr.h + 5);
        ctx.textAlign = 'center';
        ctx.fillText('r', pr.x + pr.w / 2, pr.y + pr.h + 5);
      }
    }
    // ---- cobweb
    {
      const m = cob.metricsRef.current;
      const ctx = cob.get2d();
      if (ctx && m.width > 0) {
        ctx.clearRect(0, 0, m.width, m.height);
        const size = Math.min(m.width, m.height);
        const pad = 34;
        const ox = (m.width - size) / 2;
        const side = size - 2 * pad;
        const toX = (v: number) => ox + pad + v * side;
        const toY = (v: number) => pad + (1 - v) * side;
        ctx.font = '12px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillStyle = col.cmuted.css;
        ctx.strokeStyle = col.cgrid.css;
        ctx.lineWidth = 1;
        ctx.strokeRect(toX(0) + 0.5, toY(1) + 0.5, side, side);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        for (const v of [0, 0.5, 1]) {
          ctx.fillText(v.toString(), toX(v), toY(0) + 5);
        }
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        for (const v of [0, 0.5, 1]) ctx.fillText(v.toString(), toX(0) - 5, toY(v));
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillText('xₙ', toX(0.5), m.height - 1);
        ctx.save();
        ctx.translate(ox + 4, toY(0.5));
        ctx.rotate(-Math.PI / 2);
        ctx.textBaseline = 'top';
        ctx.fillText('xₙ₊₁', 0, -6);
        ctx.restore();
        // diagonal and parabola
        ctx.strokeStyle = col.cmuted.css;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(toX(0), toY(0));
        ctx.lineTo(toX(1), toY(1));
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.strokeStyle = col.s0.css;
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let i = 0; i <= 80; i++) {
          const v = i / 80;
          const y = clamp(r * v * (1 - v), 0, 1.0);
          if (i === 0) ctx.moveTo(toX(v), toY(y));
          else ctx.lineTo(toX(v), toY(y));
        }
        ctx.stroke();
        // cobweb
        const pts = cobweb(r, start, cobSteps);
        ctx.strokeStyle = col.s3.css;
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        for (let i = 0; i < pts.length / 2; i++) {
          const x = toX(clamp(pts[2 * i]!, 0, 1));
          const y = toY(clamp(pts[2 * i + 1]!, 0, 1));
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
        // fixed point
        if (r > 1) {
          const f = fixedPoint(r);
          ctx.fillStyle = col.s1.css;
          ctx.beginPath();
          ctx.arc(toX(f), toY(f), 3.5, 0, 2 * Math.PI);
          ctx.fill();
        }
      }
    }
  }, [win, r, start, iterations, keep, overlays, cobSteps, rect, diagram, lyap, cob, ins.top, ins.bottom]);

  const requestDraw = useCallback(() => {
    if (drawQueued.current) return;
    drawQueued.current = requestAnimationFrame(() => {
      drawQueued.current = 0;
      drawAll();
    });
  }, [drawAll]);
  useEffect(() => () => cancelAnimationFrame(drawQueued.current), []);

  useEffect(() => {
    rebuild();
    requestDraw();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rebuild, theme.scheme, theme.ready, diagram.metrics, lyap.metrics, ins.top, ins.bottom]);
  useEffect(() => {
    requestDraw();
  }, [requestDraw, cob.metrics, theme.colors]);

  // ---- pointer and keyboard ------------------------------------------------------------------------
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const local = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const b = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - b.left, y: e.clientY - b.top, w: b.width, h: b.height };
  };
  const clampWindow = (w: DiagramWindow): DiagramWindow => {
    const r0 = clamp(w.r0, 0, 4 - 1e-9);
    const r1 = clamp(w.r1, r0 + 1e-7, 4);
    const x0 = clamp(w.x0, 0, 1 - 1e-6);
    const x1 = clamp(w.x1, x0 + 1e-6, 1);
    return { r0, r1, x0, x1 };
  };
  const zoom = useCallback(
    (factor: number, cr?: number, cx?: number) => {
      const centreR = cr ?? (win.r0 + win.r1) / 2;
      const centreX = cx ?? (win.x0 + win.x1) / 2;
      setPreset(null);
      setWin((w) =>
        clampWindow({
          r0: centreR - (centreR - w.r0) * factor,
          r1: centreR + (w.r1 - centreR) * factor,
          x0: centreX - (centreX - w.x0) * factor,
          x1: centreX + (w.x1 - centreX) * factor,
        }),
      );
    },
    [win],
  );

  const onPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = local(e);
    drag.current = { x: p.x, y: p.y, moved: false };
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const p = local(e);
    const d = drag.current;
    if (d) {
      if (Math.hypot(p.x - d.x, p.y - d.y) > 6) d.moved = true;
      if (d.moved) setRect({ x0: d.x, y0: d.y, x1: p.x, y1: p.y });
      return;
    }
    if (e.pointerType === 'mouse') setR(clamp(pxToR(p.x, p.w), win.r0, win.r1));
  };
  const onPointerUp = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const p = local(e);
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.moved) {
      const pr = plotRect(p.w, p.h, insRef.current);
      const rOf = (x: number) => win.r0 + ((x - pr.x) / pr.w) * (win.r1 - win.r0);
      const xOf = (y: number) => win.x1 - ((y - pr.y) / pr.h) * (win.x1 - win.x0);
      const ra = rOf(Math.min(d.x, p.x));
      const rb = rOf(Math.max(d.x, p.x));
      const xa = xOf(Math.max(d.y, p.y));
      const xb = xOf(Math.min(d.y, p.y));
      if (rb - ra > 1e-7 && xb - xa > 1e-6) {
        setPreset(null);
        setWin(clampWindow({ r0: ra, r1: rb, x0: xa, x1: xb }));
        setR(clamp((ra + rb) / 2, 0, 4));
      }
    } else {
      setR(clamp(pxToR(p.x, p.w), win.r0, win.r1));
    }
    setRect(null);
  };
  const onPointerCancel = () => {
    drag.current = null;
    setRect(null);
  };

  useEffect(() => {
    const el = diagram.ref.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const b = el.getBoundingClientRect();
      const pr = plotRect(b.width, b.height, insRef.current);
      const rv = win.r0 + ((e.clientX - b.left - pr.x) / pr.w) * (win.r1 - win.r0);
      const xv = win.x1 - ((e.clientY - b.top - pr.y) / pr.h) * (win.x1 - win.x0);
      zoom(Math.exp(e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), clamp(rv, win.r0, win.r1), clamp(xv, win.x0, win.x1));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [diagram.ref, win, zoom]);

  const reset = () => {
    setWin(FULL);
    setPreset('full');
    setR(3.74);
  };
  const onKeyDown = (e: ReactKeyboardEvent<HTMLCanvasElement>) => {
    const step = ((win.r1 - win.r0) / 200) * (e.shiftKey ? 10 : 1);
    const table: Record<string, () => void> = {
      ArrowLeft: () => setR((v) => clamp(v - step, win.r0, win.r1)),
      ArrowRight: () => setR((v) => clamp(v + step, win.r0, win.r1)),
      '+': () => zoom(0.6, r, (win.x0 + win.x1) / 2),
      '=': () => zoom(0.6, r, (win.x0 + win.x1) / 2),
      '-': () => zoom(1 / 0.6, r, (win.x0 + win.x1) / 2),
      '0': reset,
    };
    const h = table[e.key];
    if (h) {
      e.preventDefault();
      h();
    }
  };

  const applyPreset = (id: string) => {
    const p = WINDOWS.find((x) => x.id === id)!;
    setWin(p.win);
    setPreset(p.id);
    setR(p.r);
    setNote(`Showing: ${p.name}.`);
  };

  // ---- readouts -------------------------------------------------------------------------------------
  const info = useMemo(() => {
    const period = attractorPeriod(r, start);
    const lam = lyapunov(r, start, 500, 4000);
    return { period, lam };
  }, [r, start]);
  const periodText = r <= 1 ? 'extinction, x = 0' : info.period === 0 ? (info.lam > 0 ? 'chaotic: no period' : 'period above 64') : info.period === 1 ? 'a fixed point' : `${/^(8|11|18)/.test(String(info.period)) ? 'an' : 'a'} ${info.period}-cycle`;
  const span = win.r1 - win.r0;
  const rDecimals = Math.max(3, decimalsFor(span / 2000) + 1);

  const hudShown = ins.hud;
  const lambdaNote = info.lam > 0.002 ? 'positive: sensitive dependence, chaos' : info.lam < -0.002 ? 'negative: nearby orbits converge' : 'about zero: at a bifurcation';

  return (
    <ExplorerFrame
      title={title}
      summary={summary}
      actions={switcher}
      stage={
        <Stage
          label="Bifurcation diagram of the logistic map"
          containerRef={stageRef}
          aspect="4 / 3"
          narrowAspect="1 / 1"
          snapshotName="logistic-bifurcation"
        >
          <canvas
            ref={diagram.ref}
            className={`${shared.canvas} ${shared.crosshair}`}
            role="img"
            tabIndex={0}
            aria-label={`Bifurcation diagram of the logistic map for r from ${win.r0.toFixed(rDecimals)} to ${win.r1.toFixed(rDecimals)}. Move the pointer or use the arrow keys to choose r, drag to zoom to a rectangle, scroll or plus and minus to zoom.`}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerCancel}
            onDoubleClick={reset}
            onKeyDown={onKeyDown}
          />
        </Stage>
      }
      hud={
        hudShown
          ? [
              { label: 'Growth rate', value: r, decimals: rDecimals },
              { label: 'Lyapunov exponent', value: info.lam, decimals: 3 },
            ]
          : undefined
      }
      formulas={<Formula tex={String.raw`x_{n+1} = r\,x_n(1 - x_n),\qquad \lambda(r) = \lim_{N\to\infty} \dfrac1N \sum_{n<N} \ln\lvert r\,(1 - 2x_n)\rvert`} />}
      legend={
        <Legend
          label="Diagram"
          items={[
            { color: `var(${SERIES[0]})`, label: 'Last iterates', shape: 'dot' },
            ...(overlays
              ? ([
                  { color: `var(${SERIES[1]})`, label: 'Fixed point', shape: 'dashed' },
                  { color: `var(${SERIES[2]})`, label: '2-cycle', shape: 'dashed' },
                  { color: 'var(--stage-ink-muted)', label: 'Period doublings', shape: 'dashed' },
                ] as const)
              : []),
            { color: `var(${SERIES[3]})`, label: 'Chosen r', shape: 'line' },
          ]}
        />
      }
      controls={
        <>
          <Presets label="Diagram windows" items={WINDOWS.map(({ id, name, note }) => ({ id, label: name, hint: note }))} value={preset} onChange={applyPreset} />
          <PanelSection title="Cursor">
            <Slider label="Growth rate r" tex="r" value={clamp(r, win.r0, win.r1)} onChange={(v) => setR(v)} min={win.r0} max={win.r1} step={span / 1000} decimals={rDecimals} />
          </PanelSection>
          <PanelSection title="Window" defaultOpen={false} summary={`r ${win.r0.toFixed(2)} to ${win.r1.toFixed(2)}`}>
            <ButtonRow>
              <Button size="sm" icon="zoom-in" label="Zoom in" onClick={() => zoom(0.5, r, (win.x0 + win.x1) / 2)} />
              <Button size="sm" icon="zoom-out" label="Zoom out" onClick={() => zoom(2, r, (win.x0 + win.x1) / 2)} />
              <Button size="sm" icon="reset" label="Reset the window" onClick={reset} />
            </ButtonRow>
            <p role="status" aria-live="polite" className={shared.note}>
              {note || `r from ${win.r0.toFixed(rDecimals)} to ${win.r1.toFixed(rDecimals)}, x from ${win.x0.toFixed(3)} to ${win.x1.toFixed(3)}`}
            </p>
          </PanelSection>
          <PanelSection title="Computation" defaultOpen={false} summary={`${iterations} iterations`}>
            <Slider label="Starting value" tex="x_0" value={start} onChange={setStart} min={0.01} max={0.99} step={0.01} />
            <Slider label="Iterations per r" value={iterations} onChange={(v) => setIterations(Math.round(v))} min={250} max={3000} step={1} decimals={0} />
            <Slider label="Iterates plotted" value={keep} onChange={(v) => setKeep(Math.round(v))} min={20} max={240} step={1} decimals={0} />
            <Slider label="Cobweb steps" value={cobSteps} onChange={(v) => setCobSteps(Math.round(v))} min={1} max={120} step={1} decimals={0} />
            <Toggle label="Fixed point, 2-cycle and r_k lines" checked={overlays} onChange={setOverlays} />
          </PanelSection>
        </>
      }
      readouts={
        <>
          <Readouts label="The map at the chosen r">
            {!hudShown && <Readout label="Growth rate" tex="r" value={r} decimals={rDecimals} />}
            {!hudShown && <Readout label="Lyapunov exponent" tex="\lambda" value={info.lam} decimals={3} note={lambdaNote} />}
            <Readout label="Attractor" value={periodText} />
            <Readout label="Fixed point" tex="1 - 1/r" value={r > 1 ? fixedPoint(r) : '–'} decimals={4} note={r > 3 ? 'unstable beyond r = 3' : undefined} />
          </Readouts>
          <figure className={shared.chartBlock}>
            <figcaption className={shared.chartTitle}>Lyapunov exponent against r, shaded where positive</figcaption>
            <div style={{ blockSize: '7.5rem' }}>
              <canvas ref={lyap.ref} className={shared.chartCanvas} role="img" aria-label={`Lyapunov exponent of the logistic map for r from ${win.r0.toFixed(rDecimals)} to ${win.r1.toFixed(rDecimals)}. It is ${info.lam.toFixed(3)} at r = ${r.toFixed(rDecimals)}.`} />
            </div>
          </figure>
          <figure className={shared.chartBlock}>
            <figcaption className={shared.chartTitle}>
              Cobweb at r = {r.toFixed(rDecimals)}: x₀ = {start.toFixed(2)}, {cobSteps} steps
            </figcaption>
            <div style={{ blockSize: '15rem' }}>
              <canvas ref={cob.ref} className={shared.chartCanvas} role="img" aria-label={`Cobweb plot of the logistic map at r = ${r.toFixed(rDecimals)}: the parabola, the diagonal and the path of the iteration. ${periodText}.`} />
            </div>
          </figure>
        </>
      }
      model={
        <>
          <p className={shared.formulaCaption}>Fixed points of the logistic map.</p>
          <div className={shared.formulaRow} role="group" aria-label="Fixed points" tabIndex={0}>
            <Formula tex={String.raw`x^* = 1 - \tfrac{1}{r}\ (1 < r < 3),\qquad x_{\pm} = \dfrac{r + 1 \pm \sqrt{(r+1)(r-3)}}{2r}\ (r > 3)`} />
          </div>
          <p className={shared.formulaCaption}>Period doubling: the gaps shrink by Feigenbaum&rsquo;s constant.</p>
          <div className={shared.formulaRow} role="group" aria-label="Feigenbaum constant" tabIndex={0}>
            <Formula tex={String.raw`\delta = \lim_{k\to\infty} \dfrac{r_k - r_{k-1}}{r_{k+1} - r_k} = ${FEIGENBAUM_DELTA.toFixed(4)}\ldots,\qquad r_\infty \approx ${ACCUMULATION_POINT.toFixed(4)}`} />
          </div>
        </>
      }
      about="Each column of the diagram is one value of r: the map is iterated from one start and only the last iterates are drawn, so the picture shows where orbits settle. The first doublings happen at r = 3, 1 + √6, 3.5441 and 3.5644, each gap about 4.669 times smaller than the last. Where the Lyapunov exponent is positive the orbit is chaotic."
      keys={[
        { keys: ['Pointer', 'Tap'], action: 'Choose r' },
        { keys: ['←', '→'], action: 'Move r (Shift: larger steps)' },
        { keys: 'Drag', action: 'Zoom to a rectangle' },
        { keys: ['Scroll', '+', '-'], action: 'Zoom' },
        { keys: ['Double-click', '0'], action: 'Reset the window' },
        { keys: 'F', action: 'Full screen' },
      ]}
    />
  );
}
