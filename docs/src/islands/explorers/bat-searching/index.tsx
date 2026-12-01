/**
 * Cooperative bat search explorer: a two-objective problem with the swarms in decision space and
 * the archive on the Pareto front in objective space side by side, the true front overlaid, and IGD,
 * GD and hypervolume readouts. The algorithm is Many_Objective_Cooperative_Bat_Searching (mobat.py).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Button,
  ButtonRow,
  ControlGroup,
  ExplorerFrame,
  Formula,
  Legend,
  Readout,
  Readouts,
  SERIES,
  Select,
  Slider,
  Stage,
  Transport,
  useAnimationLoop,
  usePlayback,
  useReducedMotion,
  useSampler,
  type ExplorerMeta,
  type ExplorerProps,
} from '../../kit';
import algo from '../_algo/algo.module.css';
import { LineChart, type ChartSeries } from '../_algo/LineChart';
import { ChartBlock } from '../_algo/Segmented';
import { useDrawn } from '../_algo/useDrawn';
import styles from './bat.module.css';
import { BatSearch, DEFAULT_BAT_PARAMS, type BatParams } from './mobat';
import { PROBLEMS, problemById, type Problem2, type ProblemId } from './problems';
import { Scroller } from '../_algo/Scroller';

export const meta: ExplorerMeta = {
  title: 'Cooperative bat search',
  summary:
    'Swarms of bats share an archive of non-dominated solutions. The decision space with the swarms is on the left, the archive on the Pareto front of a two-objective problem on the right, with the true front overlaid and the IGD, GD and hypervolume measured live.',
  aspect: '4 / 3',
};

const SPEC = {
  ink: '--stage-ink',
  muted: '--stage-ink-muted',
  edge: '--stage-edge',
  grid: '--stage-grid',
  s0: SERIES[0],
  s1: SERIES[1],
  s2: SERIES[2],
  s3: SERIES[3],
  s4: SERIES[4],
  s5: SERIES[5],
  s6: SERIES[6],
  s7: SERIES[7],
  front: '--color-accent',
} as const;
const SWARM_KEYS = ['s0', 's1', 's2', 's3', 's4', 's5', 's6', 's7'] as const;
const ITER_INDEX = Float64Array.from({ length: 2002 }, (_, i) => i);
/** Iterations per second at speed 1. */
const RATE = 8;

function frame(w: number, h: number, left: number, right: number, top: number, bottom: number) {
  return { x: left, y: top, w: w - left - right, h: h - top - bottom };
}

export default function BatExplorer(_props: ExplorerProps) {
  const reduced = useReducedMotion();
  const [problemId, setProblemId] = useState<ProblemId>('zdt1');
  const [params, setParams] = useState<BatParams>(DEFAULT_BAT_PARAMS);
  const [iterations, setIterations] = useState(200);
  const [seed, setSeed] = useState(1);
  const [nonce, setNonce] = useState(0);
  const playback = usePlayback({ autoplay: true });
  const stageRef = useRef<HTMLDivElement | null>(null);
  const problem: Problem2 = problemById(problemId);
  const set = <K extends keyof BatParams>(k: K) => (v: BatParams[K]) => setParams((p) => ({ ...p, [k]: v }));

  const engine = useMemo(() => {
    const e = new BatSearch(problem, params, seed, iterations);
    if (reduced) for (let i = 0; i < Math.min(iterations, 120); i++) e.step();
    return e;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [problem, seed, iterations, params.nBats, params.nSwarms]);
  const engineRef = useRef(engine);
  engineRef.current = engine;
  engine.setParams(params);
  useEffect(() => setNonce((n) => n + 1), [engine]);

  const decision = useDrawn(
    SPEC,
    (ctx, w, h, c) => {
      const e = engineRef.current;
      const pr = e.problem;
      const f = frame(w, h, 40, 12, 30, 34);
      const X = (v: number) => f.x + ((v - pr.viewLower[0]) / (pr.viewUpper[0] - pr.viewLower[0])) * f.w;
      const Y = (v: number) => f.y + (1 - (v - pr.viewLower[1]) / (pr.viewUpper[1] - pr.viewLower[1])) * f.h;
      ctx.fillStyle = c.grid.css;
      ctx.fillRect(f.x, f.y, f.w, f.h);
      ctx.strokeStyle = c.edge.css;
      ctx.strokeRect(f.x + 0.5, f.y + 0.5, f.w, f.h);
      title(ctx, c.ink.css, 'Decision space', f.x, f.y - 14);
      axes(ctx, c.muted.css, pr.viewLower[0], pr.viewUpper[0], pr.viewLower[1], pr.viewUpper[1], pr.viewLabels[0], pr.viewLabels[1], f);
      ctx.save();
      ctx.beginPath();
      ctx.rect(f.x, f.y, f.w, f.h);
      ctx.clip();
      ctx.setLineDash([6, 4]);
      ctx.lineWidth = 2;
      ctx.strokeStyle = c.ink.css;
      ctx.beginPath();
      pr.paretoSet.forEach(([a, b], i) => (i ? ctx.lineTo(X(a), Y(b)) : ctx.moveTo(X(a), Y(b))));
      ctx.stroke();
      ctx.setLineDash([]);
      e.x.forEach((x, i) => {
        const [a, b] = pr.view(x);
        ctx.fillStyle = c[SWARM_KEYS[e.swarmOf[i]! % 8]!].css;
        ctx.beginPath();
        ctx.arc(X(a), Y(b), 3.4, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.fillStyle = c.ink.css;
      for (const x of e.ax) {
        const [a, b] = pr.view(x);
        ctx.fillRect(X(a) - 1.5, Y(b) - 1.5, 3, 3);
      }
      ctx.restore();
    },
    [engine, nonce],
  );

  const objective = useDrawn(
    SPEC,
    (ctx, w, h, c) => {
      const e = engineRef.current;
      const pr = e.problem;
      const f = frame(w, h, 40, 12, 30, 34);
      const X = (v: number) => f.x + ((v - pr.objLower[0]) / (pr.objUpper[0] - pr.objLower[0])) * f.w;
      const Y = (v: number) => f.y + (1 - (v - pr.objLower[1]) / (pr.objUpper[1] - pr.objLower[1])) * f.h;
      ctx.fillStyle = c.grid.css;
      ctx.fillRect(f.x, f.y, f.w, f.h);
      ctx.strokeStyle = c.edge.css;
      ctx.strokeRect(f.x + 0.5, f.y + 0.5, f.w, f.h);
      title(ctx, c.ink.css, 'Objective space', f.x, f.y - 14);
      axes(ctx, c.muted.css, pr.objLower[0], pr.objUpper[0], pr.objLower[1], pr.objUpper[1], 'f₁', 'f₂', f);
      ctx.save();
      ctx.beginPath();
      ctx.rect(f.x, f.y, f.w, f.h);
      ctx.clip();
      // True front.
      const front = e.reference;
      ctx.strokeStyle = c.ink.css;
      ctx.lineWidth = 2.4;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      let prev: [number, number] | null = null;
      const gap = 0.05 * (pr.objUpper[0] - pr.objLower[0]);
      for (const [a, b] of front) {
        if (!prev || Math.abs(a - prev[0]) > gap) ctx.moveTo(X(a), Y(b));
        else ctx.lineTo(X(a), Y(b));
        prev = [a, b];
      }
      ctx.stroke();
      ctx.setLineDash([]);
      // The bats' current objective values, faint.
      e.f.forEach((p, i) => {
        ctx.fillStyle = c[SWARM_KEYS[e.swarmOf[i]! % 8]!].alpha(0.55);
        ctx.beginPath();
        ctx.arc(X(p[0]!), Y(p[1]!), 2.6, 0, Math.PI * 2);
        ctx.fill();
      });
      // The archive.
      ctx.fillStyle = c.front.css;
      ctx.strokeStyle = 'rgba(8,10,16,0.7)';
      ctx.lineWidth = 1;
      for (const p of e.af) {
        ctx.beginPath();
        ctx.arc(X(p[0]!), Y(p[1]!), 3.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    },
    [engine, nonce],
  );

  const redraw = useCallback(() => {
    decision.redraw();
    objective.redraw();
  }, [decision, objective]);

  const clock = useRef(0);
  const ticking = useAnimationLoop(
    ({ dt }) => {
      const e = engineRef.current;
      clock.current += RATE * playback.speedRef.current * dt;
      let k = Math.floor(clock.current);
      clock.current -= k;
      const t0 = performance.now();
      while (k-- > 0 && e.iteration < iterations) {
        e.step();
        if (performance.now() - t0 > 12) break;
      }
      redraw();
      if (e.iteration >= iterations) playback.setPlaying(false);
    },
    { running: playback.playing, target: stageRef },
  );

  const restart = useCallback(() => {
    setSeed((s) => s + 1);
    clock.current = 0;
    playback.setPlaying(!reduced);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduced]);
  const stepOnce = () => {
    if (engineRef.current.iteration < iterations) engineRef.current.step();
    setNonce((n) => n + 1);
  };

  const live = useSampler(
    () => {
      const e = engineRef.current;
      const m = e.metrics();
      return { it: e.iteration, size: e.af.length, nfev: e.nfev, igd: m.igd, gd: m.gd, hv: m.hv, beta: e.balance, loud: e.loud.reduce((s, v) => s + v, 0) / e.loud.length, len: e.igdHistory.length };
    },
    { hz: 8, active: ticking, deps: [nonce, engine] },
  );

  const igdSeries: ChartSeries[] = useMemo(
    () => [{ id: 'igd', label: 'IGD', color: '--domain-1', xs: ITER_INDEX, ys: engine.igdHistory.map((v) => Math.max(v, 1e-9)), count: engine.igdHistory.length, width: 2.2 }],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [engine, live.len],
  );
  const hvSeries: ChartSeries[] = useMemo(
    () => [{ id: 'hv', label: 'relative hypervolume', color: '--domain-3', xs: ITER_INDEX, ys: engine.hvHistory, count: engine.hvHistory.length, width: 2.2 }],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [engine, live.len],
  );
  const reachedEnd = live.it >= iterations;

  return (
    <ExplorerFrame
      title={meta.title}
      summary={meta.summary}
      formulas={
        <>
          <Scroller className={algo.formulaStack} label="Formula, scrollable">
            <p className={algo.formulaCaption}>Bat update</p>
            <Formula tex={String.raw`v_i\leftarrow w v_i+f_i(x^\ast_i-x_i)+c\,b'\Bigl(\tfrac{x_{i-1}+x_{i+1}}{2}-x_i\Bigr)`} display />
            <Formula tex={String.raw`f_i=f_{\min}+(f_{\max}-f_{\min})\,b,\qquad y_i=x_i+v_i`} display />
            <Formula tex={String.raw`A_i\leftarrow\alpha A_i,\qquad r_i=r_0\bigl(1-e^{-\gamma t}\bigr)`} display />
          </Scroller>
          <Scroller className={algo.formulaStack} label="Formula, scrollable">
            <p className={algo.formulaCaption}>Problem: {problem.name}</p>
            <Formula tex={problem.tex} display />
            <p className={algo.note}>{problem.note}</p>
            <Formula tex={String.raw`\mathrm{IGD}=\frac1{|P^\ast|}\sum_{p\in P^\ast}\min_{a\in A}\lVert a-p\rVert,\quad \mathrm{GD}=\frac1{|A|}\sum_{a\in A}\min_{p\in P^\ast}\lVert a-p\rVert`} />
          </Scroller>
        </>
      }
      stage={
        <Stage label="Decision space and objective space of the bat search" containerRef={stageRef} aspect="16 / 9" narrowAspect="4 / 5" snapshotName="bat-search" getSnapshot={() => objective.ref.current} overlay={!playback.playing && !ticking ? (reachedEnd ? 'Finished: press Restart.' : 'Paused: press Play.') : undefined}>
          <div className={styles.split}>
            <canvas ref={decision.ref} className={algo.canvas} role="img" aria-label="Decision space: the bats coloured by swarm, the archive members and the Pareto set" />
            <canvas ref={objective.ref} className={algo.canvas} role="img" aria-label="Objective space: the archive on the Pareto front with the true front overlaid" />
          </div>
        </Stage>
      }
      transport={
        <Transport
          playing={playback.playing}
          onPlayPause={() => {
            if (!playback.playing && engineRef.current.iteration >= iterations) restart();
            else playback.toggle();
          }}
          onStep={stepOnce}
          onReset={restart}
          speed={playback.speed}
          onSpeedChange={playback.setSpeed}
          speeds={[0.25, 0.5, 1, 2, 4, 8, 16]}
          subject="bat search"
        />
      }
      legend={
        <Legend
          label="Stage key"
          items={[
            ...Array.from({ length: params.nSwarms }, (_, s) => ({ color: `var(${SERIES[s % 8]})`, shape: 'dot' as const, label: `swarm ${s + 1}` })),
            { color: 'var(--color-accent)', shape: 'dot', label: 'archive on the front' },
            { color: 'var(--stage-ink)', shape: 'dashed', label: 'true front / Pareto set' },
          ]}
        />
      }
      readouts={
        <>
          <Readouts label="Run">
            <Readout label="Iteration" value={`${live.it} of ${iterations}`} />
            <Readout label="Archive size" value={String(live.size)} note={`capacity ${params.archiveSize}, mutually non-dominated`} />
            <Readout label="IGD" value={live.igd.toPrecision(3)} note="inverted generational distance to 500 points of the true front" />
            <Readout label="GD" value={live.gd.toPrecision(3)} />
            <Readout label="Hypervolume" value={live.hv.toFixed(4)} note="relative to the true front, reference point 1.1 times the nadir" />
            <Readout label="Evaluations" value={String(live.nfev)} />
          </Readouts>
          <div className={styles.charts}>
            <ChartBlock title="IGD against iteration, log scale (lower is better)">
              <LineChart series={igdSeries} version={live.len + nonce} xLabel="iteration" yLabel="IGD" yScale="log" xDomain={[0, Math.max(20, iterations)]} ariaLabel="Chart of the inverted generational distance of the archive against the iteration, on a logarithmic scale" height="12rem" />
            </ChartBlock>
            <ChartBlock title="Hypervolume of the archive relative to the true front (higher is better)">
              <LineChart series={hvSeries} version={live.len + nonce} xLabel="iteration" yLabel="relative hypervolume" xDomain={[0, Math.max(20, iterations)]} yDomain={[0, 1.05]} ariaLabel="Chart of the hypervolume of the archive relative to the true front against the iteration" height="12rem" />
            </ChartBlock>
          </div>
        </>
      }
      controls={
        <>
          <ControlGroup title="Problem">
            <Select label="Test problem" value={problemId} options={PROBLEMS.map((p) => ({ value: p.id, label: p.name }))} onChange={setProblemId} />
            <Slider label="Iterations" value={iterations} onChange={(v) => setIterations(Math.round(v))} min={50} max={500} step={10} decimals={0} hint="The horizon of the run; the BFE balance moves from its first to its last value over it." />
          </ControlGroup>
          <ControlGroup title="Swarms (new run)">
            <Slider label="Bats" value={params.nBats} onChange={(v) => set('nBats')(Math.round(v))} min={8} max={100} step={1} decimals={0} />
            <Slider label="Cooperating swarms" value={params.nSwarms} onChange={(v) => set('nSwarms')(Math.round(v))} min={1} max={8} step={1} decimals={0} hint="Each swarm follows leaders from its own region of the front; one swarm follows the whole archive." />
          </ControlGroup>
          <ControlGroup title="Archive (live)">
            <Slider label="Archive capacity" value={params.archiveSize} onChange={(v) => set('archiveSize')(Math.round(v))} min={10} max={200} step={1} decimals={0} />
            <Select label="Truncation and leader selection" value={params.selection} options={[{ value: 'crowding' as const, label: 'Crowding distance' }, { value: 'bfe' as const, label: 'Balanceable fitness estimation' }]} onChange={set('selection')} />
            <Slider label="BFE balance, first iteration" tex="\beta_0" value={params.balanceStart} onChange={set('balanceStart')} min={0} max={1} step={0.01} disabled={params.selection !== 'bfe'} />
            <Slider label="BFE balance, last iteration" tex="\beta_1" value={params.balanceEnd} onChange={set('balanceEnd')} min={0} max={1} step={0.01} disabled={params.selection !== 'bfe'} />
            <Slider label="Offspring per iteration" value={params.offspring} onChange={(v) => set('offspring')(Math.round(v))} min={0} max={100} step={1} decimals={0} hint="Children from SBX crossover and polynomial mutation of archive members." />
          </ControlGroup>
          <ControlGroup title="Bat dynamics (live)">
            <Slider label="Inertia" tex="w" value={params.inertia} onChange={set('inertia')} min={0} max={1} step={0.01} />
            <Slider label="Cooperation" tex="c" value={params.cooperation} onChange={set('cooperation')} min={0} max={1.5} step={0.01} hint="Pull towards the mean of the two ring neighbours." />
            <Slider label="Loudness decay" tex="\alpha" value={params.alpha} onChange={set('alpha')} min={0.5} max={0.999} step={0.001} decimals={3} />
            <Slider label="Pulse-rate growth" tex="\gamma" value={params.gamma} onChange={set('gamma')} min={0.05} max={3} step={0.01} />
            <Slider label="Final pulse rate" tex="r_0" value={params.pulseRate} onChange={set('pulseRate')} min={0} max={1} step={0.01} />
            <ButtonRow>
              <Button size="sm" onClick={() => setParams(DEFAULT_BAT_PARAMS)}>Reset parameters</Button>
              <Button size="sm" onClick={restart}>New run (seed {seed + 1})</Button>
            </ButtonRow>
          </ControlGroup>
        </>
      }
      footer={
        <p>
          Port of <code>mobat.py</code> for two objectives: bats on a ring inside each swarm, leaders taken from the archive by binary tournament on the crowding distance or the BFE score, one shared archive, ring migration of the best bat every 10 iterations, and an evolutionary step on the archive. Dots in decision space show the first two variables (for WFG4 the first position variable and the first distance variable, normalised).
        </p>
      }
    />
  );
}

function title(ctx: CanvasRenderingContext2D, colour: string, text: string, x: number, y: number) {
  ctx.fillStyle = colour;
  ctx.font = '600 12px Inter Variable, system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y);
}

function axes(ctx: CanvasRenderingContext2D, colour: string, x0: number, x1: number, y0: number, y1: number, lx: string, ly: string, f: { x: number; y: number; w: number; h: number }) {
  const fmt = (v: number) => (Math.abs(v) >= 1000 ? v.toExponential(1).replace('e+', 'e') : String(+v.toPrecision(3)));
  ctx.fillStyle = colour;
  ctx.font = '10px JetBrains Mono Variable, ui-monospace, monospace';
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  ctx.fillText(fmt(x0), f.x, f.y + f.h + 4);
  ctx.textAlign = 'right';
  ctx.fillText(fmt(x1), f.x + f.w, f.y + f.h + 4);
  ctx.textAlign = 'right';
  ctx.textBaseline = 'bottom';
  ctx.fillText(fmt(y0), f.x - 5, f.y + f.h);
  ctx.textBaseline = 'top';
  ctx.fillText(fmt(y1), f.x - 5, f.y);
  ctx.font = 'italic 12px Source Serif 4 Variable, Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText(lx, f.x + f.w / 2, f.y + f.h + 4);
  ctx.textBaseline = 'middle';
  ctx.fillText(ly, f.x - 5, f.y + f.h / 2);
}

export function Fallback() {
  const pts = Array.from({ length: 24 }, (_, i) => {
    const t = i / 23;
    return [14 + t * 72, 14 + (1 - Math.sqrt(t)) * 72] as const;
  });
  return (
    <svg className={algo.fallbackSvg} viewBox="0 0 100 100" role="img" aria-label="A Pareto front: archive points along a convex curve" preserveAspectRatio="xMidYMid meet">
      <polyline points={pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')} fill="none" stroke="var(--stage-ink-muted)" strokeDasharray="3 2" />
      {pts.map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r={2} fill="var(--color-accent)" />
      ))}
    </svg>
  );
}
