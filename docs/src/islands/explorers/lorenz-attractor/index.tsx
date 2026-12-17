/**
 * Lorenz attractor explorer: the same system and integrator as Math_Chaos/Lorenz-Attractor (classical
 * RK4), with several trajectories started a hair apart so that sensitivity to initial conditions
 * can be watched, and the distance between the two closest ones measured.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import {
  Button,
  ExplorerFrame,
  Formula,
  Legend,
  PanelSection,
  Presets,
  Readout,
  Readouts,
  SERIES,
  Slider,
  Stage,
  Toggle,
  Transport,
  useAnimationLoop,
  useHiDPICanvas,
  usePlayback,
  useSampler,
  useThemeColors,
  type ExplorerMeta,
  type ExplorerProps,
} from '../../kit';
import {
  CLASSIC,
  LorenzSim,
  MAX_TRAJECTORIES,
  divergence,
  equilibria,
  hopfRho,
  integrate,
  type LorenzParams,
} from './lorenz';
import styles from './lorenz.module.css';
import { DEFAULT_VIEW, drawScene, type View } from './scene';
import { SeparationChart } from './SeparationChart';

export const meta: ExplorerMeta = {
  title: 'Lorenz explorer',
  summary: 'Start trajectories a hair apart and watch them separate: sensitive dependence on initial conditions, in 3D.',
  aspect: '4 / 3',
};

interface Preset {
  id: string;
  name: string;
  /** One short sentence shown under the chips while the preset is selected. */
  hint: string;
  params: LorenzParams;
  start: [number, number, number];
  spread: number;
  trail: number;
}

const PRESETS: Preset[] = [
  {
    id: 'classic',
    name: 'Classic',
    hint: 'The strange attractor: σ = 10, ρ = 28, β = 8/3.',
    params: CLASSIC,
    start: [1, 1, 1],
    spread: 0.001,
    trail: 12,
  },
  {
    id: 'periodic',
    name: 'Periodic',
    hint: 'ρ = 100.5: a stable periodic orbit inside the chaotic range.',
    params: { sigma: 10, rho: 100.5, beta: 8 / 3 },
    start: [1, 1, 1],
    spread: 0.001,
    trail: 6,
  },
  {
    id: 'transient',
    name: 'Transient',
    hint: 'ρ = 21: chaotic for about 70 time units, then it settles.',
    params: { sigma: 10, rho: 21, beta: 8 / 3 },
    start: [1, 1, 1],
    spread: 0.01,
    trail: 20,
  },
];

const SPEC = {
  ink: '--stage-ink',
  inkMuted: '--stage-ink-muted',
  grid: '--stage-grid',
  s0: SERIES[0],
  s1: SERIES[1],
  s2: SERIES[2],
  s3: SERIES[3],
  s4: SERIES[4],
  s5: SERIES[5],
  s6: SERIES[6],
  s7: SERIES[7],
} as const;

/** Simulated time units per second at speed 1. */
const BASE_RATE = 4;
/** Simulated time shown before the first frame when motion is reduced (a static picture). */
const PREROLL = 14;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const fmt = (v: number, digits = 2) => (Number.isFinite(v) ? v.toFixed(digits) : '–');

/** One short phrase for the Values list (lorenz.ts `regime` has the long form). */
function regimeLabel(p: LorenzParams): string {
  if (p.rho < 1) return 'Decays to O';
  const hopf = hopfRho(p);
  if (Number.isNaN(hopf) || p.rho < hopf) return 'Settles at C±';
  return 'Chaotic or periodic';
}

export default function LorenzExplorer(_props: ExplorerProps) {
  const first = PRESETS[0]!;
  const [params, setParams] = useState<LorenzParams>(first.params);
  const [dt, setDt] = useState(0.01);
  const [trail, setTrail] = useState(first.trail);
  const [count, setCount] = useState(4);
  const [spread, setSpread] = useState(first.spread);
  const [start, setStart] = useState<[number, number, number]>(first.start);
  const [preset, setPreset] = useState<string | null>('classic');
  const [autoRotate, setAutoRotate] = useState(true);
  const [nonce, setNonce] = useState(0);
  const playback = usePlayback({ autoplay: true });

  const stageRef = useRef<HTMLDivElement | null>(null);
  const { ref: canvasRef, get2d, metricsRef, metrics } = useHiDPICanvas();
  const theme = useThemeColors(SPEC);
  const view = useRef<View>({ ...DEFAULT_VIEW });
  const dragging = useRef(false);
  const accumulator = useRef(0);
  const chartDraw = useRef<() => void>(() => {});

  const simRef = useRef<LorenzSim | null>(null);
  if (!simRef.current) {
    const sim = new LorenzSim({ params: first.params, dt, count, spread, start });
    // Without motion the first frame is a finished picture rather than three points at the start.
    if (!playback.playing) sim.advance(Math.round(PREROLL / dt), first.params, dt);
    simRef.current = sim;
  }

  // Everything the animation callback needs, always current.
  const cfg = useRef({ params, dt, trail, autoRotate });
  cfg.current = { params, dt, trail, autoRotate };
  const paramsRef = useRef(params);
  paramsRef.current = params;
  const themeRef = useRef(theme);
  themeRef.current = theme;

  const draw = useCallback(() => {
    const sim = simRef.current;
    const t = themeRef.current;
    const ctx = get2d();
    const { width, height } = metricsRef.current;
    if (!sim || !ctx || !t.ready || width === 0) return;
    const c = t.colors;
    drawScene(ctx, {
      sim,
      params: cfg.current.params,
      trailTime: cfg.current.trail,
      dt: cfg.current.dt,
      view: view.current,
      width,
      height,
      dark: t.scheme === 'dark',
      colors: { ink: c.ink, inkMuted: c.inkMuted, grid: c.grid, series: [c.s0, c.s1, c.s2, c.s3, c.s4, c.s5, c.s6, c.s7] },
    });
    chartDraw.current();
  }, [get2d, metricsRef]);

  const drawQueued = useRef(0);
  const requestDraw = useCallback(() => {
    if (drawQueued.current) return;
    drawQueued.current = requestAnimationFrame(() => {
      drawQueued.current = 0;
      draw();
    });
  }, [draw]);
  useEffect(() => () => cancelAnimationFrame(drawQueued.current), []);

  const ticking = useAnimationLoop(
    ({ dt: frame }) => {
      const sim = simRef.current!;
      const { params: p, dt: h, autoRotate: rotate } = cfg.current;
      accumulator.current += (BASE_RATE * playback.speedRef.current * frame) / h;
      const steps = Math.floor(accumulator.current);
      accumulator.current -= steps;
      if (steps > 0) sim.advance(steps, p, h);
      if (rotate && !dragging.current) view.current.yaw += 0.16 * frame;
      draw();
    },
    { running: playback.playing, target: stageRef },
  );

  // Redraw after anything that changes the picture while nothing is animating.
  useEffect(() => {
    if (!ticking) requestDraw();
  }, [ticking, requestDraw, params, trail, dt, theme.colors, metrics, nonce, count, spread]);

  // The settings of the last restart, so that two restarts in one update (a shared link that sets the number of
  // trajectories and their separation, say) build on each other instead of the second undoing the first.
  const latest = useRef({ start, count, spread, dt });
  latest.current = { start, count, spread, dt };
  const restart = useCallback((settings?: { start?: [number, number, number]; count?: number; spread?: number }) => {
    const next = { ...latest.current, ...settings };
    latest.current = next;
    simRef.current!.reset(next);
    accumulator.current = 0;
    setNonce((n) => n + 1);
  }, []);

  const applyPreset = (p: Preset) => {
    setPreset(p.id);
    setParams(p.params);
    setTrail(p.trail);
    setSpread(p.spread);
    setStart(p.start);
    restart({ start: p.start, spread: p.spread });
  };

  const stepOnce = () => {
    simRef.current!.advance(Math.max(1, Math.round(0.1 / dt)), params, dt);
    setNonce((n) => n + 1);
  };

  const changeParam = (key: keyof LorenzParams) => (value: number) => {
    setPreset(null);
    setParams((p) => ({ ...p, [key]: value }));
  };

  // ---- Pointer, wheel and keyboard control of the view -------------------------------------
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef(0);
  const nudge = useCallback(
    (dyaw: number, dpitch: number, zoomFactor = 1) => {
      const v = view.current;
      v.yaw += dyaw;
      v.pitch = clamp(v.pitch + dpitch, -1.45, 1.45);
      v.zoom = clamp(v.zoom * zoomFactor, 0.35, 8);
      requestDraw();
    },
    [requestDraw],
  );
  const resetView = useCallback(() => {
    view.current = { ...DEFAULT_VIEW };
    requestDraw();
  }, [requestDraw]);

  const onPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    dragging.current = true;
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()] as [{ x: number; y: number }, { x: number; y: number }];
      pinch.current = Math.hypot(a.x - b.x, a.y - b.y);
    }
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    const next = { x: e.clientX, y: e.clientY };
    pointers.current.set(e.pointerId, next);
    if (pointers.current.size === 1) {
      nudge((next.x - prev.x) * 0.008, (next.y - prev.y) * 0.006);
    } else if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()] as [{ x: number; y: number }, { x: number; y: number }];
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch.current > 0) nudge(0, 0, distance / pinch.current);
      pinch.current = distance;
    }
  };
  const onPointerUp = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    pointers.current.delete(e.pointerId);
    pinch.current = 0;
    if (pointers.current.size === 0) dragging.current = false;
  };

  useEffect(() => {
    // A native, non-passive listener: React's onWheel cannot prevent the page from scrolling.
    const el = canvasRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      nudge(0, 0, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [canvasRef, nudge]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLCanvasElement>) => {
    const handled = {
      ArrowLeft: () => nudge(-0.12, 0),
      ArrowRight: () => nudge(0.12, 0),
      ArrowUp: () => nudge(0, -0.1),
      ArrowDown: () => nudge(0, 0.1),
      '+': () => nudge(0, 0, 1.15),
      '=': () => nudge(0, 0, 1.15),
      '-': () => nudge(0, 0, 1 / 1.15),
      '0': resetView,
      ' ': playback.toggle,
    }[e.key];
    if (handled) {
      e.preventDefault();
      handled();
    }
  };

  // ---- Live values --------------------------------------------------------------------------
  const sample = useSampler(
    () => {
      const sim = simRef.current!;
      const pair = sim.closestPair();
      return {
        t: sim.time,
        x: sim.state[0]!,
        y: sim.state[1]!,
        z: sim.state[2]!,
        d: pair.distance,
        i: pair.i,
        j: pair.j,
      };
    },
    { hz: 8, active: ticking, deps: [nonce] },
  );

  const eq = equilibria(params);
  const hopf = hopfRho(params);
  const div = divergence(params);
  const series = useMemo(() => Array.from({ length: count }, (_, i) => i), [count]);

  const equations = String.raw`\dot x = \sigma\,(y - x),\qquad \dot y = x\,(\rho - z) - y,\qquad \dot z = x y - \beta z`;
  const derived = [
    String.raw`\nabla\!\cdot\!\mathbf f = -(\sigma + 1 + \beta) = ${fmt(div)}`,
    eq
      ? String.raw`C_\pm = \bigl(\pm\sqrt{\beta(\rho-1)},\ \pm\sqrt{\beta(\rho-1)},\ \rho-1\bigr) = (\pm ${fmt(eq[0]![0])},\ \pm ${fmt(eq[0]![1])},\ ${fmt(eq[0]![2])})`
      : String.raw`\rho \le 1:\ \text{the origin is the only equilibrium}`,
    Number.isNaN(hopf)
      ? String.raw`\sigma \le \beta + 1:\ C_\pm\ \text{never lose stability}`
      : String.raw`\rho_H = \dfrac{\sigma(\sigma+\beta+3)}{\sigma-\beta-1} = ${fmt(hopf)}`,
  ];

  return (
    <ExplorerFrame
      title={meta.title}
      summary={meta.summary}
      stage={
        <Stage label="Lorenz attractor, three-dimensional view with several trajectories" containerRef={stageRef} aspect="4 / 3" narrowAspect="1 / 1" snapshotName="lorenz-attractor">
          <canvas
            ref={canvasRef}
            className={styles.canvas}
            role="img"
            tabIndex={0}
            aria-label="Lorenz attractor with several trajectories. Drag or use the arrow keys to rotate, scroll or plus and minus to zoom."
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onDoubleClick={resetView}
            onKeyDown={onKeyDown}
          />
        </Stage>
      }
      transport={
        <Transport
          playing={playback.playing}
          onPlayPause={playback.toggle}
          onStep={stepOnce}
          onReset={() => restart()}
          speed={playback.speed}
          onSpeedChange={playback.setSpeed}
          subject="simulation"
        />
      }
      hud={[
        { label: 'Time', value: sample.t, decimals: 2 },
        { label: 'Separation', value: sample.d, decimals: 4 },
        { label: 'log₁₀ separation', value: Math.log10(sample.d), decimals: 2 },
      ]}
      formulas={<Formula tex={equations} />}
      legend={
        <Legend
          label="Trajectories"
          items={[
            ...series.slice(0, 4).map((i) => ({ color: `var(${SERIES[i]})`, label: i === 0 ? 'Trajectory 1 (reference)' : `Trajectory ${i + 1}` })),
            ...(count > 4 ? [{ color: 'var(--color-fg-muted)', label: `and ${count - 4} more` }] : []),
          ]}
        />
      }
      controls={
        <>
          <Presets
            items={PRESETS.map(({ id, name, hint }) => ({ id, label: name, hint }))}
            value={preset}
            onChange={(id) => applyPreset(PRESETS.find((p) => p.id === id)!)}
          />
          <PanelSection title="Parameters">
            <Slider label="Prandtl number" tex="\sigma" value={params.sigma} onChange={changeParam('sigma')} min={0.5} max={30} step={0.01} />
            <Slider label="Rayleigh number" tex="\rho" value={params.rho} onChange={changeParam('rho')} min={0} max={150} step={0.01} />
            <Slider label="Geometry factor" tex="\beta" value={params.beta} onChange={changeParam('beta')} min={0.2} max={8} step={0.01} />
          </PanelSection>
          <PanelSection title="Trajectories" defaultOpen={false} summary={`${count} × ${spread.toPrecision(1)}`}>
            <Slider
              label="Number of trajectories"
              value={count}
              onChange={(v) => {
                const n = Math.round(v);
                setCount(n);
                restart({ count: n });
              }}
              min={1}
              max={MAX_TRAJECTORIES}
              step={1}
              decimals={0}
            />
            <Slider
              label="Initial separation"
              tex="\delta_0"
              value={spread}
              onChange={(v) => {
                setSpread(v);
                restart({ spread: v });
              }}
              min={0.000001}
              max={1}
              step={0.001}
              log
              decimals={6}
              hint="Changing it restarts the run."
            />
          </PanelSection>
          <PanelSection title="View" defaultOpen={false}>
            <Toggle label="Rotate slowly" checked={autoRotate} onChange={setAutoRotate} />
            <div className={styles.viewPad} role="group" aria-label="Rotate and zoom">
              <Button icon="arrow-left" label="Rotate left" onClick={() => nudge(-0.15, 0)} />
              <Button icon="arrow-right" label="Rotate right" onClick={() => nudge(0.15, 0)} />
              <Button icon="arrow-up" label="Tilt up" onClick={() => nudge(0, -0.12)} />
              <Button icon="arrow-down" label="Tilt down" onClick={() => nudge(0, 0.12)} />
              <Button icon="zoom-in" label="Zoom in" onClick={() => nudge(0, 0, 1.25)} />
              <Button icon="zoom-out" label="Zoom out" onClick={() => nudge(0, 0, 1 / 1.25)} />
              <Button icon="reset" label="Reset the view" onClick={resetView} />
            </div>
          </PanelSection>
          <PanelSection title="Integration" defaultOpen={false} summary={`h = ${dt.toFixed(3)}`}>
            <Slider label="Step size" tex="h" value={dt} onChange={setDt} min={0.001} max={0.05} step={0.001} log decimals={3} unit="time units" hint="Large steps make the trail polygonal and inaccurate." />
            <Slider label="Trail length" value={trail} onChange={setTrail} min={1} max={30} step={0.5} decimals={1} unit="time units" />
          </PanelSection>
        </>
      }
      readouts={
        <>
          <Readouts label="More values">
            <Readout label="Trajectory 1" value={`(${fmt(sample.x, 1)}, ${fmt(sample.y, 1)}, ${fmt(sample.z, 1)})`} />
            <Readout label="Closest pair" value={`${sample.i + 1} and ${sample.j + 1}`} />
            <Readout label="Regime" value={regimeLabel(params)} />
          </Readouts>
          <figure className={styles.chartBlock}>
            <figcaption className={styles.chartTitle}>log₁₀ of the closest separation against time</figcaption>
            <SeparationChart simRef={simRef} paramsRef={paramsRef} drawRef={chartDraw} />
          </figure>
        </>
      }
      model={
        <>
          <div className={styles.formulaRow} role="group" aria-label="Formula" tabIndex={0}>
            <Formula tex={String.raw`\begin{aligned}\dot x &= \sigma\,(y - x)\\ \dot y &= x\,(\rho - z) - y\\ \dot z &= x y - \beta z\end{aligned}`} display />
          </div>
          <p className={styles.formulaCaption}>
            For σ = {fmt(params.sigma)}, ρ = {fmt(params.rho)}, β = {fmt(params.beta, 3)}
          </p>
          {derived.map((tex) => (
            <div key={tex} className={styles.formulaRow} role="group" aria-label="Formula" tabIndex={0}>
              <Formula tex={tex} />
            </div>
          ))}
        </>
      }
      about="Convection in a fluid layer, reduced to three coupled equations. Nearby trajectories separate exponentially, at rate λ ≈ 0.906 for the classic parameters (the dashed line in the chart), until they fill the attractor. The integrator is classical fourth-order Runge-Kutta, as in the C++ project."
      keys={[
        { keys: 'Drag', action: 'Rotate' },
        { keys: ['Scroll', 'Pinch'], action: 'Zoom' },
        { keys: 'Double-click', action: 'Reset the view' },
        { keys: ['←', '→', '↑', '↓'], action: 'Rotate (canvas focused)' },
        { keys: ['+', '-'], action: 'Zoom' },
        { keys: '0', action: 'Reset the view' },
        { keys: 'Space', action: 'Play or pause' },
        { keys: 'F', action: 'Full screen' },
      ]}
    />
  );
}

// ---- Static picture shown before the explorer loads (rendered on the server) ----------------

/** Front view (x against z) of one trajectory, as an SVG. Deterministic, so it needs no JavaScript. */
export function Fallback() {
  const points: [number, number][] = [];
  const state: [number, number, number] = [1, 1, 1];
  let current = state;
  for (let i = 0; i < 4200; i++) {
    current = integrate(current, CLASSIC, 0.01, 1);
    if (i > 80 && i % 2 === 0) points.push([current[0], current[2]]);
  }
  const segments = 14;
  const per = Math.floor(points.length / segments);
  const project = ([x, z]: [number, number]) => `${(50 + x * 1.9).toFixed(1)},${(98 - z * 1.7).toFixed(1)}`;
  return (
    <svg className={styles.fallbackSvg} viewBox="0 0 100 100" preserveAspectRatio="xMidYMid meet" role="img" aria-label="The Lorenz attractor, front view: two wings in the shape of a butterfly">
      <g fill="none" strokeLinecap="round" strokeLinejoin="round">
        {Array.from({ length: segments }, (_, s) => {
          const slice = points.slice(s * per, (s + 1) * per + 1);
          const t = (s + 1) / segments;
          return <polyline key={s} points={slice.map(project).join(' ')} stroke="var(--domain-1)" strokeWidth={0.25 + 0.45 * t} strokeOpacity={0.12 + 0.88 * t * t} />;
        })}
      </g>
    </svg>
  );
}
