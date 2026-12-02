/**
 * The Lorenz system integrated by forward Euler and by Runge-Kutta 4 with the same step, drawn as the
 * XY, YZ and XZ projections of the project's scripts, with the distance of each from a fine RK4
 * reference as a function of time.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ExplorerFrame, Formula, Legend, PanelSection, Presets, Readout, Readouts, SERIES, Slider, Stage, Transport, useAnimationLoop, useHiDPICanvas, usePlayback, useThemeColors } from '../../kit';
import shared from '../_dynamics/shared.module.css';
import { niceTicks, decimalsFor, overlayInsets, type Rect } from './plot';
import { CLASSIC, PROJECT_START, firstExceeding, integrate, separation, type LorenzParams } from './theories';
import { useDocked } from './useDocked';

const SPEC = { ink: '--stage-ink', muted: '--stage-ink-muted', grid: '--stage-grid', edge: '--stage-edge', rk: SERIES[0], eu: SERIES[1], ref: SERIES[2] } as const;
const REFINE = 10;
const THRESHOLD = 1;

interface Preset {
  id: string;
  name: string;
  note: string;
  params: LorenzParams;
  dt: number;
  steps: number;
}

const PRESETS: Preset[] = [
  { id: 'project', name: 'Project script', note: 'dt = 0.01, 10 000 steps from (0, 1, 1.05), classic parameters.', params: CLASSIC, dt: 0.01, steps: 10000 },
  { id: 'coarse', name: 'Coarse step', note: 'dt = 0.025: Euler is visibly wrong within a few time units.', params: CLASSIC, dt: 0.025, steps: 4000 },
  { id: 'fine', name: 'Fine step', note: 'dt = 0.001: Euler follows the attractor much longer.', params: CLASSIC, dt: 0.001, steps: 30000 },
  { id: 'periodic', name: 'Periodic', note: 'ρ = 100.5: a stable limit cycle, so both methods stay close.', params: { sigma: 10, rho: 100.5, beta: 8 / 3 }, dt: 0.01, steps: 10000 },
];

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function range(values: Float64Array, offset: number, pad = 0.06): [number, number] {
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = offset; i < values.length; i += 3) {
    const v = values[i]!;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  const p = (hi - lo) * pad || 1;
  return [lo - p, hi + p];
}

export function LorenzView({ switcher, title, summary }: { switcher: ReactNode; title: string; summary: string }) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const { ref: canvasRef, get2d, metricsRef, metrics } = useHiDPICanvas();
  const docked = useDocked(stageRef);
  const ins = overlayInsets(metrics.width, true, docked);
  const insRef = useRef(ins);
  insRef.current = ins;
  const theme = useThemeColors(SPEC);
  const themeRef = useRef(theme);
  themeRef.current = theme;
  const playback = usePlayback({ autoplay: true });

  const first = PRESETS[0]!;
  const [params, setParams] = useState<LorenzParams>(first.params);
  const [dt, setDt] = useState(first.dt);
  const [steps, setSteps] = useState(first.steps);
  const [preset, setPreset] = useState<string | null>('project');
  const progress = useRef(playback.playing ? 0 : 1);
  const [nonce, setNonce] = useState(0);

  const data = useMemo(() => {
    const euler = integrate('euler', PROJECT_START, dt, steps, params);
    const rk4 = integrate('rk4', PROJECT_START, dt, steps, params);
    const ref = integrate('rk4', PROJECT_START, dt / REFINE, steps * REFINE, params);
    const eulerErr = separation(euler, ref, REFINE);
    const rkErr = separation(rk4, ref, REFINE);
    const spread = separation(euler, rk4);
    return {
      euler,
      rk4,
      eulerErr,
      rkErr,
      spread,
      rx: range(rk4, 0),
      ry: range(rk4, 1),
      rz: range(rk4, 2),
      eulerLeaves: firstExceeding(eulerErr, THRESHOLD),
      rkLeaves: firstExceeding(rkErr, THRESHOLD),
    };
  }, [dt, steps, params]);
  const dataRef = useRef(data);
  dataRef.current = data;

  const draw = useCallback(() => {
    const t = themeRef.current;
    const ctx = get2d();
    const m = metricsRef.current;
    const d = dataRef.current;
    if (!ctx || !t.ready || m.width === 0) return;
    const c = t.colors;
    const W = m.width;
    const H = m.height;
    ctx.clearRect(0, 0, W, H);
    const total = d.euler.length / 3 - 1;
    const upto = Math.round(progress.current * total);
    const stack = W / H < 0.95;
    const gap = 10;
    // The HUD (top) and the transport bar (bottom) float over the stage: the charts stay clear of them.
    const top = insRef.current.top;
    const free = H - top - insRef.current.bottom;
    const cell = stack ? { w: W, h: (free - 3 * gap) / 4 } : { w: (W - gap) / 2, h: (free - gap) / 2 };
    const panelRect = (i: number): Rect => (stack ? { x: 0, y: top + i * (cell.h + gap), w: cell.w, h: cell.h } : { x: (i % 2) * (cell.w + gap), y: top + Math.floor(i / 2) * (cell.h + gap), w: cell.w, h: cell.h });
    const font = '12px ui-monospace, SFMono-Regular, Menlo, monospace';
    const sans = '600 12px Inter, system-ui, sans-serif';
    const stride = Math.max(1, Math.floor(upto / 2500));

    const projection = (i: number, title: string, a: number, b: number, ra: [number, number], rb: [number, number], la: string, lb: string) => {
      const R = panelRect(i);
      const left = 40;
      const bottom = 24;
      const top = 20;
      const pr: Rect = { x: R.x + left, y: R.y + top, w: R.w - left - 16, h: R.h - top - bottom };
      ctx.save();
      ctx.font = font;
      ctx.fillStyle = c.muted.css;
      ctx.strokeStyle = c.grid.css;
      ctx.lineWidth = 1;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      const toX = (v: number) => pr.x + ((v - ra[0]) / (ra[1] - ra[0])) * pr.w;
      const toY = (v: number) => pr.y + ((rb[1] - v) / (rb[1] - rb[0])) * pr.h;
      const tx = niceTicks(ra[0], ra[1], Math.max(3, Math.floor(pr.w / 70)));
      const txStep = tx.length > 1 ? tx[1]! - tx[0]! : 1;
      for (const v of tx) {
        const x = Math.round(toX(v)) + 0.5;
        ctx.beginPath();
        ctx.moveTo(x, pr.y);
        ctx.lineTo(x, pr.y + pr.h);
        ctx.stroke();
        ctx.fillText(v.toFixed(decimalsFor(txStep)), x, pr.y + pr.h + 4);
      }
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      const ty = niceTicks(rb[0], rb[1], Math.max(3, Math.floor(pr.h / 40)));
      const tyStep = ty.length > 1 ? ty[1]! - ty[0]! : 1;
      for (const v of ty) {
        const y = Math.round(toY(v)) + 0.5;
        ctx.beginPath();
        ctx.moveTo(pr.x, y);
        ctx.lineTo(pr.x + pr.w, y);
        ctx.stroke();
        ctx.fillText(v.toFixed(decimalsFor(tyStep)), pr.x - 5, y);
      }
      ctx.fillStyle = c.ink.css;
      ctx.font = sans;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(`${title}: ${la} across, ${lb} up`, pr.x, R.y + 2);
      ctx.beginPath();
      ctx.rect(pr.x, pr.y, pr.w, pr.h);
      ctx.clip();
      const trace = (arr: Float64Array, colour: string, width: number) => {
        ctx.strokeStyle = colour;
        ctx.lineWidth = width;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        for (let k = 0; k <= upto; k += stride) {
          const x = toX(arr[3 * k + a]!);
          const y = toY(arr[3 * k + b]!);
          if (k === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
        ctx.fillStyle = colour;
        ctx.beginPath();
        ctx.arc(toX(arr[3 * upto + a]!), toY(arr[3 * upto + b]!), 3.2, 0, 2 * Math.PI);
        ctx.fill();
      };
      trace(d.rk4, c.rk.alpha(0.85), 1.1);
      trace(d.euler, c.eu.alpha(0.85), 1.1);
      ctx.restore();
    };
    projection(0, 'XY projection', 0, 1, d.rx, d.ry, 'x', 'y');
    projection(1, 'YZ projection', 1, 2, d.ry, d.rz, 'y', 'z');
    projection(2, 'XZ projection', 0, 2, d.rx, d.rz, 'x', 'z');

    // ---- error chart: log10 of the distance to the reference against time
    {
      const R = panelRect(3);
      const left = 40;
      const bottom = 24;
      const top = 20;
      const pr: Rect = { x: R.x + left, y: R.y + top, w: R.w - left - 16, h: R.h - top - bottom };
      const T = total * dt;
      const lo = -8;
      const hi = 2;
      const toX = (tv: number) => pr.x + (tv / T) * pr.w;
      const toY = (e: number) => pr.y + ((hi - clamp(Math.log10(Math.max(e, 1e-12)), lo, hi)) / (hi - lo)) * pr.h;
      ctx.save();
      ctx.font = font;
      ctx.fillStyle = c.muted.css;
      ctx.strokeStyle = c.grid.css;
      ctx.lineWidth = 1;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      for (let e = lo; e <= hi; e += 2) {
        const y = Math.round(toY(10 ** e)) + 0.5;
        ctx.beginPath();
        ctx.moveTo(pr.x, y);
        ctx.lineTo(pr.x + pr.w, y);
        ctx.stroke();
        ctx.fillText(`1e${e}`, pr.x - 5, y);
      }
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      const tt = niceTicks(0, T, Math.max(3, Math.floor(pr.w / 70)));
      const ttStep = tt.length > 1 ? tt[1]! - tt[0]! : 1;
      for (const v of tt) {
        const x = Math.round(toX(v)) + 0.5;
        ctx.beginPath();
        ctx.moveTo(x, pr.y);
        ctx.lineTo(x, pr.y + pr.h);
        ctx.stroke();
        ctx.fillText(v.toFixed(decimalsFor(ttStep)), x, pr.y + pr.h + 4);
      }
      ctx.fillStyle = c.ink.css;
      ctx.font = sans;
      ctx.textAlign = 'left';
      ctx.fillText('Distance to the fine RK4 reference (log scale)', pr.x, R.y + 2);
      ctx.fillStyle = c.muted.css;
      ctx.font = font;
      ctx.textAlign = 'right';
      ctx.fillText('t', pr.x + pr.w + 12, pr.y + pr.h + 4);
      ctx.beginPath();
      ctx.rect(pr.x, pr.y, pr.w, pr.h);
      ctx.clip();
      // distance 1 (the threshold of the readouts)
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = c.muted.alpha(0.8);
      ctx.beginPath();
      ctx.moveTo(pr.x, toY(THRESHOLD));
      ctx.lineTo(pr.x + pr.w, toY(THRESHOLD));
      ctx.stroke();
      ctx.setLineDash([]);
      const curve = (err: Float64Array, colour: string) => {
        ctx.strokeStyle = colour;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        for (let k = 0; k <= upto; k += stride) {
          const x = toX(k * dt);
          const y = toY(err[k]!);
          if (k === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      };
      curve(d.rkErr, c.rk.css);
      curve(d.eulerErr, c.eu.css);
      ctx.restore();
    }
  }, [get2d, metricsRef, dt, ins.top, ins.bottom]);

  const queued = useRef(0);
  const requestDraw = useCallback(() => {
    if (queued.current) return;
    queued.current = requestAnimationFrame(() => {
      queued.current = 0;
      draw();
    });
  }, [draw]);
  useEffect(() => () => cancelAnimationFrame(queued.current), []);

  const total = steps;
  const ticking = useAnimationLoop(
    ({ dt: frame }) => {
      progress.current = Math.min(1, progress.current + (frame * playback.speedRef.current) / 8);
      if (progress.current >= 1) playback.setPlaying(false);
      draw();
    },
    { running: playback.playing, target: stageRef },
  );

  useEffect(() => {
    if (!ticking) requestDraw();
  }, [ticking, requestDraw, data, metrics, theme.colors, nonce]);

  const sampleIndex = Math.round(progress.current * total);
  // Readouts follow the animation through the nonce, refreshed a few times a second while it runs.
  const [, force] = useState(0);
  useEffect(() => {
    if (!ticking) return;
    const id = window.setInterval(() => force((n) => n + 1), 150);
    return () => window.clearInterval(id);
  }, [ticking]);

  const apply = (p: Preset) => {
    setPreset(p.id);
    setParams(p.params);
    setDt(p.dt);
    setSteps(p.steps);
    progress.current = playback.playing ? 0 : 1;
    setNonce((n) => n + 1);
  };
  const edit = <T,>(setter: (v: T) => void) => (v: T) => {
    setPreset(null);
    setter(v);
  };
  const restart = () => {
    progress.current = 0;
    playback.setPlaying(true);
    setNonce((n) => n + 1);
  };
  const T = steps * dt;
  const err = (arr: Float64Array) => arr[Math.min(sampleIndex, arr.length - 1)]!;
  const hudShown = ins.hud;
  const eulerNow = err(data.eulerErr);
  const rkNow = err(data.rkErr);
  const eulerNote = data.eulerLeaves < 0 ? 'stays below 1 for the whole run' : `passes 1 at t = ${(data.eulerLeaves * dt).toFixed(2)}`;
  const rkNote = data.rkLeaves < 0 ? 'stays below 1 for the whole run' : `passes 1 at t = ${(data.rkLeaves * dt).toFixed(2)}`;

  return (
    <ExplorerFrame
      title={title}
      summary={summary}
      stage={
        <Stage label="Lorenz attractor integrated by Euler and by Runge-Kutta 4: three projections and the error against time" containerRef={stageRef} aspect="1 / 1" narrowAspect="3 / 5" snapshotName="lorenz-euler-rk4">
          <canvas
            ref={canvasRef}
            className={shared.canvas}
            role="img"
            aria-label={`Euler and RK4 trajectories of the Lorenz system, step ${dt}, shown as XY, YZ and XZ projections, and the distance of each from a fine RK4 reference against time. Euler first differs from the reference by more than 1 ${data.eulerLeaves < 0 ? 'never' : `at t = ${(data.eulerLeaves * dt).toFixed(2)}`}; RK4 ${data.rkLeaves < 0 ? 'never' : `at t = ${(data.rkLeaves * dt).toFixed(2)}`}.`}
          />
        </Stage>
      }
      transport={
        <Transport
          playing={playback.playing}
          onPlayPause={() => {
            if (progress.current >= 1) progress.current = 0;
            playback.toggle();
          }}
          onReset={restart}
          speed={playback.speed}
          onSpeedChange={playback.setSpeed}
          subject="integration"
        />
      }
      hud={
        hudShown
          ? [
              { label: 'Time', value: sampleIndex * dt, decimals: 2, unit: `of ${T.toFixed(0)}` },
              { label: 'Euler error', value: eulerNow, decimals: 4 },
            ]
          : undefined
      }
      formulas={<Formula tex={String.raw`\text{Euler: } \mathbf y_{k+1} = \mathbf y_k + h\,\mathbf f(\mathbf y_k),\qquad \text{RK4: } \mathbf y_{k+1} = \mathbf y_k + \tfrac{h}{6}(\mathbf k_1 + 2\mathbf k_2 + 2\mathbf k_3 + \mathbf k_4)`} />}
      legend={
        <Legend
          label="Integrators"
          items={[
            { color: `var(${SERIES[0]})`, label: 'RK4' },
            { color: `var(${SERIES[1]})`, label: 'Euler' },
            { color: 'var(--stage-ink-muted)', label: 'Distance 1', shape: 'dashed' },
          ]}
        />
      }
      controls={
        <>
          {switcher}
          <Presets label="Presets" items={PRESETS.map(({ id, name, note }) => ({ id, label: name, hint: note }))} value={preset} onChange={(id) => apply(PRESETS.find((p) => p.id === id)!)} />
          <PanelSection title="Integration" summary={`h = ${dt.toFixed(3)}`}>
            <Slider label="Step size" tex="h" value={dt} onChange={edit(setDt)} min={0.001} max={0.03} step={0.001} log decimals={3} unit="time units" hint="The reference uses a tenth of it." />
            <Slider label="Number of steps" value={steps} onChange={(v) => edit(setSteps)(Math.round(v))} min={1000} max={30000} step={500} decimals={0} hint={`Total time T = ${T.toFixed(1)}.`} />
          </PanelSection>
          <PanelSection title="Parameters" defaultOpen={false} summary={`σ ${params.sigma}, ρ ${params.rho}`}>
            <Slider label="Prandtl number" tex="\sigma" value={params.sigma} onChange={(v) => edit(setParams)({ ...params, sigma: v })} min={0.5} max={30} step={0.01} />
            <Slider label="Rayleigh number" tex="\rho" value={params.rho} onChange={(v) => edit(setParams)({ ...params, rho: v })} min={0} max={150} step={0.01} />
            <Slider label="Geometry factor" tex="\beta" value={params.beta} onChange={(v) => edit(setParams)({ ...params, beta: v })} min={0.2} max={8} step={0.01} />
          </PanelSection>
        </>
      }
      readouts={
        <Readouts label="Live values">
          {!hudShown && <Readout label="Time" tex="t" value={sampleIndex * dt} decimals={2} unit={`of ${T.toFixed(0)}`} />}
          <Readout label="Euler against RK4" value={data.spread[Math.min(sampleIndex, data.spread.length - 1)]!} decimals={3} note="distance of the two trajectories now" />
          <Readout label="Euler error" value={eulerNow} decimals={4} note={eulerNote} />
          <Readout label="RK4 error" value={rkNow} decimals={6} note={rkNote} />
        </Readouts>
      }
      model={
        <>
          <p className={shared.formulaCaption}>The Lorenz system.</p>
          <div className={shared.formulaRow} role="group" aria-label="Lorenz system" tabIndex={0}>
            <Formula tex={String.raw`\begin{aligned}\dot x &= \sigma(y - x)\\ \dot y &= x(\rho - z) - y\\ \dot z &= xy - \beta z\end{aligned}`} display />
          </div>
          <p className={shared.formulaCaption}>Forward Euler has error O(h), RK4 has error O(h⁴).</p>
        </>
      }
      about="Start (0, 1, 1.05) as in the project script. Both methods use the same step; a ten times finer RK4 is the reference. Errors are Euclidean distances, and since the system is chaotic they grow roughly like e^(0.9 t) until they reach the size of the attractor."
      keys={[
        { keys: 'Space', action: 'Play or pause' },
        { keys: 'F', action: 'Full screen' },
      ]}
    />
  );
}
