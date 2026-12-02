/**
 * Sparse matrix explorer: the 2D Poisson problem on a grid, the sparsity pattern of its matrix, and
 * Jacobi, Gauss-Seidel, CG and preconditioned CG iterating side by side, with the solution heat map
 * and the residual convergence chart on a log scale. The solvers follow Sparse_Matrix/include/smm.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Button,
  ButtonRow,
  ExplorerFrame,
  Formula,
  PanelSection,
  Presets,
  Readout,
  Readouts,
  Select,
  Slider,
  Stage,
  Toggle,
  Transport,
  useAnimationLoop,
  useHiDPICanvas,
  usePlayback,
  useReducedMotion,
  useSampler,
  useThemeColors,
  type ExplorerMeta,
  type ExplorerProps,
} from '../../kit';
import algo from '../_algo/algo.module.css';
import { fitPlot } from '../_algo/layout';
import { LineChart, type ChartSeries } from '../_algo/LineChart';
import { Scroller } from '../_algo/Scroller';
import { Segmented } from '../_algo/Segmented';
import { StageKey, type KeyItem } from '../_algo/StageKey';
import { ramp } from '../_algo/ramp';
import styles from './sparse.module.css';
import {
  PRECONDITIONERS,
  createSolver,
  forEachEntry,
  makeProblem,
  nonZeroCount,
  solve,
  spectrum,
  type IterativeSolver,
  type PreconditionerId,
  type Problem,
  type ProblemKind,
  type SolverId,
} from './poisson';

export const meta: ExplorerMeta = {
  title: 'Sparse solvers',
  summary: 'Jacobi, Gauss-Seidel and conjugate gradients solve the Poisson problem side by side: watch the solution form and the residual fall.',
  aspect: '4 / 3',
};

const SOLVERS: readonly { id: SolverId; label: string; colour: string }[] = [
  { id: 'jacobi', label: 'Jacobi', colour: '--domain-2' },
  { id: 'gauss-seidel', label: 'Gauss-Seidel', colour: '--domain-4' },
  { id: 'cg', label: 'CG', colour: '--domain-1' },
  { id: 'pcg', label: 'PCG', colour: '--domain-3' },
];

const PROBLEMS: readonly { id: ProblemKind; label: string; hint: string }[] = [
  { id: 'point', label: 'Point source', hint: 'A unit source in the centre of the square.' },
  { id: 'dipole', label: 'Source and sink', hint: 'A source and a sink on the diagonal.' },
  { id: 'uniform', label: 'Uniform load', hint: 'The same load f = 1 everywhere.' },
  { id: 'smooth', label: 'Smooth', hint: 'u = sin(πx) sin(πy): the exact error is known.' },
];

const TOLERANCES = [1e-4, 1e-6, 1e-8, 1e-10] as const;
/** Iterations per second at speed 1. */
const BASE_RATE = 40;
const MAX_ITERATIONS = 40000;
const ITER_INDEX = Float64Array.from({ length: MAX_ITERATIONS + 2 }, (_, i) => i);
const SPEC = { ink: '--stage-ink', muted: '--stage-ink-muted', edge: '--stage-edge', accent: '--color-accent', grid: '--stage-grid' } as const;
const SOLUTION_HUD = 3;

interface Setup {
  problem: Problem;
  solvers: IterativeSolver[];
  /** Fixed colour range of the heat map: the range of the converged solution. */
  lo: number;
  hi: number;
}

function build(m: number, kind: ProblemKind, pre: PreconditionerId, tol: number): Setup {
  const problem = makeProblem(m, kind);
  const reference = solve(createSolver('pcg', problem, 1e-13, 'ic0'), 4 * m + 200);
  let umax = 0;
  let umin = 0;
  for (const v of reference.x) {
    umax = Math.max(umax, v);
    umin = Math.min(umin, v);
  }
  const lo = umin < -1e-9 * umax ? -Math.max(umax, -umin) : 0;
  const hi = umin < -1e-9 * umax ? Math.max(umax, -umin) : umax || 1;
  return { problem, solvers: SOLVERS.map((s) => createSolver(s.id, problem, tol, pre)), lo, hi };
}

const allDone = (solvers: readonly IterativeSolver[]) => solvers.every((s) => s.converged || s.diverged || s.iteration >= MAX_ITERATIONS);

/** Steps every unfinished solver `k` iterations, stopping early after `budgetMs` of work. */
function advance(solvers: readonly IterativeSolver[], k: number, budgetMs: number) {
  const t0 = performance.now();
  for (let i = 0; i < k; i++) {
    let any = false;
    for (const s of solvers) {
      if (s.converged || s.diverged || s.iteration >= MAX_ITERATIONS) continue;
      s.step();
      any = true;
    }
    if (!any || (i % 8 === 7 && performance.now() - t0 > budgetMs)) break;
  }
}

type View = 'solution' | 'pattern' | 'convergence';
const VIEWS: readonly { value: View; label: string }[] = [
  { value: 'solution', label: 'Solution' },
  { value: 'pattern', label: 'Pattern' },
  { value: 'convergence', label: 'Convergence' },
];

export default function SparseExplorer(_props: ExplorerProps) {
  const reduced = useReducedMotion();
  const [m, setM] = useState(32);
  const [kind, setKind] = useState<ProblemKind>('point');
  const [pre, setPre] = useState<PreconditionerId>('ic0');
  const [tol, setTol] = useState<number>(1e-8);
  const [show, setShow] = useState<SolverId>('cg');
  const [view, setView] = useState<View>('solution');
  const [logX, setLogX] = useState(true);
  const [nonce, setNonce] = useState(0);
  const [turbo, setTurbo] = useState(false);
  const playback = usePlayback({ autoplay: true });
  const stageRef = useRef<HTMLDivElement | null>(null);

  const setup = useMemo(() => {
    const s = build(m, kind, pre, tol);
    if (reduced) advance(s.solvers, MAX_ITERATIONS, 600);
    return s;
  }, [m, kind, pre, tol]); // eslint-disable-line react-hooks/exhaustive-deps
  const setupRef = useRef(setup);
  setupRef.current = setup;
  const showRef = useRef(show);
  showRef.current = show;
  useEffect(() => {
    setNonce((n) => n + 1);
    setTurbo(false);
  }, [setup]);

  const heat = useHiDPICanvas();
  const spy = useHiDPICanvas();
  const theme = useThemeColors(SPEC);
  const themeRef = useRef(theme);
  themeRef.current = theme;
  const offscreen = useRef<HTMLCanvasElement | null>(null);

  const drawHeat = useCallback(() => {
    const ctx = heat.get2d();
    const { width: w, height: h } = heat.metricsRef.current;
    const t = themeRef.current;
    const st = setupRef.current;
    if (!ctx || !t.ready || w === 0) return;
    const c = t.colors;
    const { m: mm } = st.problem;
    ctx.clearRect(0, 0, w, h);
    const solver = st.solvers[SOLVERS.findIndex((s) => s.id === showRef.current)]!;
    const box = fitPlot(w, h, 1, { left: 8, right: 8, top: 34, bottom: 38, title: 24, hud: SOLUTION_HUD, dock: false });
    const { x: ox, y: oy, w: side } = box;
    let off = offscreen.current;
    if (!off) off = offscreen.current = document.createElement('canvas');
    if (off.width !== mm) {
      off.width = mm;
      off.height = mm;
    }
    const octx = off.getContext('2d')!;
    const img = octx.createImageData(mm, mm);
    for (let i = 0; i < mm; i++)
      for (let j = 0; j < mm; j++) {
        // Row 0 of the grid is y = h (bottom of the picture).
        const v = (solver.x[i * mm + j]! - st.lo) / (st.hi - st.lo);
        const [r, g, b] = ramp(v);
        const p = 4 * ((mm - 1 - i) * mm + j);
        img.data[p] = r;
        img.data[p + 1] = g;
        img.data[p + 2] = b;
        img.data[p + 3] = 255;
      }
    octx.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = mm >= 24;
    ctx.drawImage(off, ox, oy, side, side);
    ctx.strokeStyle = c.edge.css;
    ctx.strokeRect(ox + 0.5, oy + 0.5, side, side);
    ctx.fillStyle = c.ink.css;
    ctx.font = '600 13px Inter Variable, system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${SOLVERS.find((s) => s.id === showRef.current)!.label}, iteration ${solver.iteration}`, ox, oy - 16);
    // colour bar
    const barY = oy + side + 8;
    const barW = side;
    for (let k = 0; k < barW; k++) {
      const [r, g, b] = ramp(k / (barW - 1));
      ctx.fillStyle = `rgb(${r | 0} ${g | 0} ${b | 0})`;
      ctx.fillRect(ox + k, barY, 1, 8);
    }
    ctx.fillStyle = c.muted.css;
    ctx.font = '12px JetBrains Mono Variable, ui-monospace, monospace';
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    ctx.fillText(st.lo.toPrecision(2), ox, barY + 11);
    ctx.textAlign = 'right';
    ctx.fillText(st.hi.toPrecision(2), ox + barW, barY + 11);
  }, [heat]);

  const drawSpy = useCallback(() => {
    const ctx = spy.get2d();
    const { width: w, height: h } = spy.metricsRef.current;
    const t = themeRef.current;
    const mm = setupRef.current.problem.m;
    if (!ctx || !t.ready || w === 0) return;
    const c = t.colors;
    ctx.clearRect(0, 0, w, h);
    const N = mm * mm;
    const box = fitPlot(w, h, 1, { left: 8, right: 8, top: 34, bottom: 38, title: 24, hud: SOLUTION_HUD, dock: false });
    const { x: ox, y: oy, w: side } = box;
    ctx.fillStyle = c.grid.css;
    ctx.fillRect(ox, oy, side, side);
    const s = side / N;
    const px = Math.max(1, Math.min(side / 40, s));
    ctx.fillStyle = c.ink.css;
    forEachEntry(mm, (r, col) => ctx.fillRect(ox + col * s, oy + r * s, px, px));
    ctx.strokeStyle = c.edge.css;
    ctx.strokeRect(ox + 0.5, oy + 0.5, side, side);
    ctx.fillStyle = c.ink.css;
    ctx.font = '600 13px Inter Variable, system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('Sparsity pattern of A', ox, oy - 16);
    ctx.fillStyle = c.muted.css;
    ctx.font = '12px JetBrains Mono Variable, ui-monospace, monospace';
    ctx.textBaseline = 'top';
    ctx.fillText(`N = ${N}, ${nonZeroCount(mm)} entries`, ox, oy + side + 10);
  }, [spy]);

  useEffect(() => {
    drawHeat();
    drawSpy();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nonce, setup, show, view, heat.metrics, spy.metrics, theme.colors]);

  const clock = useRef(0);
  const ticking = useAnimationLoop(
    ({ dt }) => {
      if (turbo) advance(setupRef.current.solvers, 1e9, 12);
      else {
        clock.current += BASE_RATE * playback.speedRef.current * dt;
        const k = Math.floor(clock.current);
        clock.current -= k;
        if (k > 0) advance(setupRef.current.solvers, k, 10);
      }
      drawHeat();
      if (allDone(setupRef.current.solvers)) {
        playback.setPlaying(false);
        setTurbo(false);
        setNonce((n) => n + 1);
      }
    },
    { running: playback.playing || turbo, target: stageRef },
  );

  const restart = () => {
    const s = build(m, kind, pre, tol);
    // Replace in place so that the memoised setup (and the chart) restart.
    setupRef.current.solvers.splice(0, setupRef.current.solvers.length, ...s.solvers);
    clock.current = 0;
    setTurbo(false);
    setNonce((n) => n + 1);
  };
  const stepOnce = () => {
    advance(setupRef.current.solvers, 1, 50);
    setNonce((n) => n + 1);
  };

  const live = useSampler(
    () =>
      setupRef.current.solvers.map((s, i) => ({
        id: SOLVERS[i]!.id,
        it: s.iteration,
        res: s.history[s.history.length - 1]!,
        err: s.errorVsExact(),
        done: s.converged,
        failed: s.diverged,
        len: s.history.length,
      })),
    { hz: 8, active: ticking, deps: [nonce, setup] },
  );

  const spec = useMemo(() => spectrum(m), [m]);
  const maxIter = Math.max(10, ...live.map((l) => l.it));
  const preLabel = PRECONDITIONERS.find((p) => p.id === pre)!.label;
  const solverLabel = (id: SolverId) => (id === 'pcg' ? `PCG (${preLabel})` : SOLVERS.find((s) => s.id === id)!.label);
  const series: ChartSeries[] = useMemo(() => {
    const out: ChartSeries[] = setup.solvers.map((s, i) => ({
      id: SOLVERS[i]!.id,
      label: solverLabel(SOLVERS[i]!.id),
      color: SOLVERS[i]!.colour,
      xs: ITER_INDEX,
      ys: s.history,
      count: s.history.length,
      width: show === SOLVERS[i]!.id ? 3 : 1.8,
    }));
    const xEnd = Math.max(maxIter * 1.1, 20);
    const samples = Array.from({ length: 60 }, (_, k) => Math.exp((k / 59) * Math.log(xEnd)));
    const rho = spec.jacobiRadius;
    const q = (Math.sqrt(spec.kappa) - 1) / (Math.sqrt(spec.kappa) + 1);
    out.push({ id: 'jacobi-rate', label: 'ρ^k', color: '--stage-ink-muted', xs: samples, ys: samples.map((k) => rho ** k), dashed: true, width: 1.2 });
    out.push({ id: 'cg-bound', label: 'CG bound', color: '--stage-ink', xs: samples, ys: samples.map((k) => Math.min(1, 2 * q ** k)), dashed: true, width: 1.2 });
    out.push({ id: 'tol', label: 'tolerance', color: '--domain-8', xs: [1, xEnd], ys: [tol, tol], dashed: true, width: 1 });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setup, pre, show, spec, tol, maxIter, live]);

  const predictedCg = Math.ceil(0.5 * Math.sqrt(spec.kappa) * Math.log(2 / tol));
  const predictedJacobi = Math.ceil(Math.log(1 / tol) / -Math.log(spec.jacobiRadius));
  const shownRow = live[SOLVERS.findIndex((s) => s.id === show)]!;
  const converged = live.filter((l) => l.done).length;

  const key: KeyItem[] = [
    ...SOLVERS.map((s) => ({ color: `var(${s.colour})`, mark: 'line' as const, label: solverLabel(s.id) })),
    { color: 'var(--stage-ink-muted)', mark: 'dashed', label: 'Jacobi rate ρᵏ' },
    { color: 'var(--stage-ink)', mark: 'dashed', label: 'CG bound' },
    { color: 'var(--domain-8)', mark: 'dashed', label: 'Tolerance' },
  ];

  return (
    <ExplorerFrame
      title={meta.title}
      summary={meta.summary}
      actions={<Segmented label="View" value={view} options={VIEWS} onChange={setView} tight />}
      formulas={<Formula tex={String.raw`4u_{i,j}-\sum_{\text{4 neighbours}}u=h^2 f_{i,j},\qquad h=\tfrac1{${m + 1}},\ N=${m * m}`} />}
      stage={
        <Stage
          label="Heat map of the solution and the sparsity pattern of the matrix, or the residual of each solver"
          containerRef={stageRef}
          aspect="4 / 3"
          narrowAspect="4 / 5"
          snapshotName="poisson-solvers"
          getSnapshot={() => (view === 'pattern' ? spy.ref.current : heat.ref.current)}
          snapshot={view !== 'convergence'}
        >
          <div className={styles.split} data-view={view} aria-hidden={view === 'convergence' || undefined}>
            <canvas ref={heat.ref} className={algo.canvas} role="img" aria-label="Heat map of the current iterate of the Poisson solution on the unit square" />
            <canvas ref={spy.ref} className={algo.canvas} role="img" aria-label="Sparsity pattern of the Poisson matrix: five diagonals" />
          </div>
          {view === 'convergence' && (
            <div className={styles.chartLayer}>
              <LineChart
                series={series}
                version={live.reduce((s, l) => s + l.len, 0)}
                xLabel="iteration"
                yLabel="relative residual"
                xScale={logX ? 'log' : 'linear'}
                yScale="log"
                xDomain={logX ? [1, Math.max(maxIter * 1.1, 20)] : [0, Math.max(maxIter * 1.05, 20)]}
                yDomain={[Math.min(tol / 100, 1e-6), 10]}
                ariaLabel="Chart of the relative residual of each solver against the iteration number on logarithmic axes"
                height="100%"
              />
            </div>
          )}
        </Stage>
      }
      transport={
        <Transport
          playing={playback.playing}
          onPlayPause={() => {
            if (!playback.playing && allDone(setup.solvers)) restart();
            playback.toggle();
          }}
          onStep={stepOnce}
          onReset={restart}
          speed={playback.speed}
          onSpeedChange={playback.setSpeed}
          speeds={[0.25, 0.5, 1, 2, 4, 8, 16, 32]}
          subject="solvers"
        />
      }
      hud={[
        { label: `${SOLVERS.find((s) => s.id === show)!.label} iteration`, value: String(shownRow.it) },
        { label: 'Residual', value: shownRow.res.toExponential(2) },
        { label: 'Converged', value: `${converged} of ${live.length}` },
      ]}
      legend={view === 'convergence' ? <StageKey items={key} label="Chart legend" /> : undefined}
      controls={
        <>
          <Presets label="Right-hand side" items={PROBLEMS} value={kind} onChange={(id) => setKind(id)} />
          <PanelSection title="Problem">
            <Slider label="Grid points" tex="m" value={m} onChange={(v) => setM(Math.round(v))} min={8} max={64} step={1} decimals={0} hint="Jacobi needs about m² iterations, CG about m." />
            <Select label="Tolerance" value={tol} options={TOLERANCES.map((t) => ({ value: t, label: t.toExponential(0) }))} onChange={setTol} />
            <Select label="Heat map shows" value={show} options={SOLVERS.map((s) => ({ value: s.id, label: s.id === 'pcg' ? 'PCG' : s.label }))} onChange={setShow} />
            <ButtonRow>
              <Button size="sm" onClick={() => setTurbo(true)} disabled={allDone(setup.solvers)}>
                Run to convergence
              </Button>
            </ButtonRow>
          </PanelSection>
          <PanelSection title="Advanced" defaultOpen={false} summary={preLabel.replace('Incomplete Cholesky ', '').replace(' (diagonal)', '')}>
            <Select label="PCG preconditioner" value={pre} options={PRECONDITIONERS.map((p) => ({ value: p.id, label: p.label }))} onChange={setPre} hint="Jacobi on a constant diagonal leaves CG unchanged." />
            <Toggle label="Log iteration axis" checked={logX} onChange={setLogX} />
          </PanelSection>
        </>
      }
      readouts={
        <>
          <Scroller className={algo.tableWrap} label="Solvers, scrollable">
            <table className={algo.table} data-testid="solver-table">
              <caption>Relative residual ‖b − Ax‖ / ‖b‖, tolerance {tol.toExponential(0)}</caption>
              <thead>
                <tr>
                  <th scope="col">Solver</th>
                  <th scope="col">Iterations</th>
                  <th scope="col">Residual</th>
                  <th scope="col">{kind === 'smooth' ? 'Error' : 'Status'}</th>
                </tr>
              </thead>
              <tbody>
                {live.map((l, i) => (
                  <tr key={l.id} data-solver={l.id} data-converged={l.done}>
                    <th scope="row" className={algo.wrapName}>
                      <span className={styles.dot} style={{ background: `var(${SOLVERS[i]!.colour})` }} aria-hidden="true" /> {l.id === 'pcg' ? `PCG, ${preLabel}` : SOLVERS[i]!.label}
                    </th>
                    <td data-col="iterations">{l.it}</td>
                    <td data-col="residual">{l.res.toExponential(2)}</td>
                    <td>{kind === 'smooth' ? (l.err ?? 0).toExponential(2) : l.failed ? 'diverged' : l.done ? 'converged' : 'running'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Scroller>
          <Readouts label="The matrix">
            <Readout label="Unknowns" tex="N" value={String(m * m)} />
            <Readout label="Stored entries" value={String(nonZeroCount(m))} />
            <Readout label="Condition number" tex="\kappa" value={spec.kappa.toFixed(1)} />
            <Readout label="CG needs about" value={String(predictedCg)} note="iterations, by the bound ½√κ ln(2/ε)" />
            <Readout label="Jacobi needs about" value={String(predictedJacobi)} note="iterations, from ρᵏ ≤ ε" />
          </Readouts>
        </>
      }
      model={
        <>
          <p className={algo.formulaCaption}>Iterations</p>
          <Scroller className={algo.formulaRow} label="Formula, scrollable">
            <Formula tex={String.raw`\text{Jacobi: } x\leftarrow D^{-1}\bigl(b-(L+U)x\bigr)`} display />
          </Scroller>
          <Scroller className={algo.formulaRow} label="Formula, scrollable">
            <Formula tex={String.raw`\text{Gauss-Seidel: } (D+L)\,x^{+}=b-Ux`} display />
          </Scroller>
          <Scroller className={algo.formulaRow} label="Formula, scrollable">
            <Formula tex={String.raw`\text{CG: } \alpha_k=\frac{(r_k,z_k)}{(p_k,Ap_k)},\ \beta_k=\frac{(r_{k+1},z_{k+1})}{(r_k,z_k)}`} display />
          </Scroller>
          <Scroller className={algo.formulaRow} label="Formula, scrollable">
            <Formula tex={String.raw`\lVert e_k\rVert_A\le 2\Bigl(\tfrac{\sqrt\kappa-1}{\sqrt\kappa+1}\Bigr)^k\lVert e_0\rVert_A`} display />
          </Scroller>
          <Scroller className={algo.formulaRow} label="Formula, scrollable">
            <Formula tex={String.raw`\mathrm{nnz}=5m^2-4m,\quad \kappa=\cot^2\tfrac{\pi h}{2}`} display />
          </Scroller>
        </>
      }
      about="Matrix-free, but the same operator as the library's CSR matrix: row k holds the entries at columns k−m, k−1, k, k+1 and k+m. IC(0) keeps that pattern; symmetric Gauss-Seidel uses D = diag(A)."
      keys={[{ keys: 'F', action: 'Full screen' }]}
    />
  );
}

export function Fallback() {
  const m = 6;
  const cells: [number, number][] = [];
  forEachEntry(m, (r, c) => cells.push([r, c]));
  const N = m * m;
  return (
    <svg className={algo.fallbackSvg} viewBox="0 0 100 100" role="img" aria-label="Sparsity pattern of the Poisson matrix: five diagonals" preserveAspectRatio="xMidYMid meet">
      {cells.map(([r, c], i) => (
        <rect key={i} x={10 + (c / N) * 80} y={10 + (r / N) * 80} width={80 / N} height={80 / N} fill="var(--domain-1)" />
      ))}
    </svg>
  );
}
