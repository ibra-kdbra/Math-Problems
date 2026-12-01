/**
 * Sparse matrix explorer: the 2D Poisson problem on a grid, the sparsity pattern of its matrix, and
 * Jacobi, Gauss-Seidel, CG and preconditioned CG iterating side by side, with the solution heat map
 * and the residual convergence chart on a log scale. The solvers follow Sparse_Matrix/include/smm.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, ButtonRow, ControlGroup, ExplorerFrame, Formula, Select, Slider, Stage, Transport, useAnimationLoop, useHiDPICanvas, usePlayback, useReducedMotion, useSampler, useThemeColors, type ExplorerMeta, type ExplorerProps } from '../../kit';
import algo from '../_algo/algo.module.css';
import { LineChart, type ChartSeries } from '../_algo/LineChart';
import { ChartBlock } from '../_algo/Segmented';
import { ramp } from '../_algo/ramp';
import styles from './sparse.module.css';
import { Scroller } from '../_algo/Scroller';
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
  title: 'Sparse linear solvers on the Poisson problem',
  summary:
    'The five-point Poisson matrix on a grid and its sparsity pattern, solved live by Jacobi, Gauss-Seidel, conjugate gradients and preconditioned conjugate gradients, with the heat map of the solution and the residual on a log scale.',
  aspect: '4 / 3',
};

const SOLVERS: readonly { id: SolverId; label: string; colour: string }[] = [
  { id: 'jacobi', label: 'Jacobi', colour: '--domain-2' },
  { id: 'gauss-seidel', label: 'Gauss-Seidel', colour: '--domain-4' },
  { id: 'cg', label: 'CG', colour: '--domain-1' },
  { id: 'pcg', label: 'PCG', colour: '--domain-3' },
];

const PROBLEMS: readonly { value: ProblemKind; label: string }[] = [
  { value: 'point', label: 'Point source in the centre' },
  { value: 'dipole', label: 'Source and sink' },
  { value: 'uniform', label: 'Uniform load f = 1' },
  { value: 'smooth', label: 'Smooth: u = sin(πx) sin(πy)' },
];

const TOLERANCES = [1e-4, 1e-6, 1e-8, 1e-10] as const;
/** Iterations per second at speed 1. */
const BASE_RATE = 40;
const MAX_ITERATIONS = 40000;
const ITER_INDEX = Float64Array.from({ length: MAX_ITERATIONS + 2 }, (_, i) => i);
const SPEC = { ink: '--stage-ink', muted: '--stage-ink-muted', edge: '--stage-edge', accent: '--color-accent', grid: '--stage-grid' } as const;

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

export default function SparseExplorer(_props: ExplorerProps) {
  const reduced = useReducedMotion();
  const [m, setM] = useState(32);
  const [kind, setKind] = useState<ProblemKind>('point');
  const [pre, setPre] = useState<PreconditionerId>('ic0');
  const [tol, setTol] = useState<number>(1e-8);
  const [show, setShow] = useState<SolverId>('cg');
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
    const top = 30;
    const bottom = 30;
    const side = Math.min(w - 16, h - top - bottom);
    const ox = (w - side) / 2;
    const oy = top;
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
    ctx.imageSmoothingEnabled = mm < 24 ? false : true;
    ctx.drawImage(off, ox, oy, side, side);
    ctx.strokeStyle = c.edge.css;
    ctx.strokeRect(ox + 0.5, oy + 0.5, side, side);
    ctx.fillStyle = c.ink.css;
    ctx.font = '600 12px Inter Variable, system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${SOLVERS.find((s) => s.id === showRef.current)!.label}, iteration ${solver.iteration}`, ox, oy - 14);
    // colour bar
    const barY = oy + side + 8;
    const barW = side;
    for (let k = 0; k < barW; k++) {
      const [r, g, b] = ramp(k / (barW - 1));
      ctx.fillStyle = `rgb(${r | 0} ${g | 0} ${b | 0})`;
      ctx.fillRect(ox + k, barY, 1, 8);
    }
    ctx.fillStyle = c.muted.css;
    ctx.font = '10px JetBrains Mono Variable, ui-monospace, monospace';
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    ctx.fillText(st.lo.toPrecision(2), ox, barY + 10);
    ctx.textAlign = 'right';
    ctx.fillText(st.hi.toPrecision(2), ox + barW, barY + 10);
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
    const top = 30;
    const bottom = 30;
    const side = Math.min(w - 16, h - top - bottom);
    const ox = (w - side) / 2;
    const oy = top;
    ctx.fillStyle = c.grid.css;
    ctx.fillRect(ox, oy, side, side);
    const s = side / N;
    const px = Math.max(1, Math.min(side / 40, s));
    ctx.fillStyle = c.ink.css;
    forEachEntry(mm, (r, col) => ctx.fillRect(ox + col * s, oy + r * s, px, px));
    ctx.strokeStyle = c.edge.css;
    ctx.strokeRect(ox + 0.5, oy + 0.5, side, side);
    ctx.fillStyle = c.ink.css;
    ctx.font = '600 12px Inter Variable, system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('Sparsity pattern of A', ox, oy - 14);
    ctx.fillStyle = c.muted.css;
    ctx.font = '10px JetBrains Mono Variable, ui-monospace, monospace';
    ctx.textBaseline = 'top';
    ctx.fillText(`N = ${N}, ${nonZeroCount(mm)} entries`, ox, oy + side + 8);
  }, [spy]);

  useEffect(() => {
    drawHeat();
    drawSpy();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nonce, setup, show, heat.metrics, spy.metrics, theme.colors]);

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
  const series: ChartSeries[] = useMemo(() => {
    const out: ChartSeries[] = setup.solvers.map((s, i) => ({
      id: SOLVERS[i]!.id,
      label: SOLVERS[i]!.id === 'pcg' ? `PCG (${PRECONDITIONERS.find((p) => p.id === pre)!.label})` : SOLVERS[i]!.label,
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

  return (
    <ExplorerFrame
      title={meta.title}
      summary={meta.summary}
      formulas={
        <>
          <Scroller className={algo.formulaStack} label="Formula, scrollable">
            <p className={algo.formulaCaption}>Five-point Poisson matrix</p>
            <Formula tex={String.raw`4u_{i,j}-\sum_{\text{4 neighbours}}u=h^2 f_{i,j}`} display />
            <p className={algo.note}>
              h = 1/{m + 1}, <Formula tex={`N=${m * m}`} /> unknowns, <Formula tex={String.raw`\mathrm{nnz}=5m^2-4m=${nonZeroCount(m)}`} /> stored entries, condition number <Formula tex={String.raw`\kappa=\cot^2\tfrac{\pi h}{2}\approx ${spec.kappa.toFixed(1)}`} />.
            </p>
          </Scroller>
          <Scroller className={algo.formulaStack} label="Formula, scrollable">
            <p className={algo.formulaCaption}>Iterations</p>
            <Formula tex={String.raw`\text{Jacobi: } x\leftarrow D^{-1}\bigl(b-(L+U)x\bigr)`} />
            <Formula tex={String.raw`\text{Gauss-Seidel: } (D+L)\,x^{+}=b-Ux`} />
            <Formula tex={String.raw`\text{CG: } \alpha_k=\frac{(r_k,z_k)}{(p_k,Ap_k)},\ \beta_k=\frac{(r_{k+1},z_{k+1})}{(r_k,z_k)},\ z=M^{-1}r`} />
            <Formula tex={String.raw`\lVert e_k\rVert_A\le 2\Bigl(\tfrac{\sqrt\kappa-1}{\sqrt\kappa+1}\Bigr)^k\lVert e_0\rVert_A`} />
          </Scroller>
        </>
      }
      stage={
        <Stage label="Heat map of the solution and the sparsity pattern of the matrix" containerRef={stageRef} aspect="16 / 9" narrowAspect="4 / 5" snapshotName="poisson-solvers" getSnapshot={() => heat.ref.current}>
          <div className={styles.split}>
            <canvas ref={heat.ref} className={algo.canvas} role="img" aria-label="Heat map of the current iterate of the Poisson solution on the unit square" />
            <canvas ref={spy.ref} className={algo.canvas} role="img" aria-label="Sparsity pattern of the Poisson matrix: five diagonals" />
          </div>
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
      readouts={
        <>
          <Scroller className={algo.tableWrap} label="Table, scrollable">
            <table className={algo.table} data-testid="solver-table">
              <caption>Solvers in lockstep (relative residual {'‖b − Ax‖ / ‖b‖'}, tolerance {tol.toExponential(0)})</caption>
              <thead>
                <tr>
                  <th scope="col">Solver</th>
                  <th scope="col">Iterations</th>
                  <th scope="col">Residual</th>
                  <th scope="col">{kind === 'smooth' ? 'Max error vs exact' : 'Status'}</th>
                </tr>
              </thead>
              <tbody>
                {live.map((l, i) => (
                  <tr key={l.id} data-solver={l.id} data-converged={l.done}>
                    <th scope="row">
                      <span className={styles.dot} style={{ background: `var(${SOLVERS[i]!.colour})` }} aria-hidden="true" />{' '}
                      {l.id === 'pcg' ? `PCG, ${PRECONDITIONERS.find((p) => p.id === pre)!.label}` : SOLVERS[i]!.label}
                    </th>
                    <td data-col="iterations">{l.it}</td>
                    <td data-col="residual">{l.res.toExponential(2)}</td>
                    <td>{kind === 'smooth' ? (l.err ?? 0).toExponential(2) : l.failed ? 'diverged' : l.done ? 'converged' : 'running'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Scroller>
          <ChartBlock title="Relative residual against iteration: dashed lines are the Jacobi rate ρ^k, the CG bound and the tolerance">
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
              height="17rem"
            />
            <ul className={styles.key} aria-label="Chart legend">
              {SOLVERS.map((s) => (
                <li key={s.id}>
                  <span className={styles.line} style={{ background: `var(${s.colour})` }} aria-hidden="true" /> {s.id === 'pcg' ? `PCG (${PRECONDITIONERS.find((p) => p.id === pre)!.label})` : s.label}
                </li>
              ))}
              <li>
                <span className={`${styles.line} ${styles.dashed}`} style={{ color: 'var(--stage-ink-muted)' }} aria-hidden="true" /> Jacobi rate ρ<sup>k</sup>, ρ = cos πh = {spec.jacobiRadius.toFixed(4)}
              </li>
              <li>
                <span className={`${styles.line} ${styles.dashed}`} style={{ color: 'var(--stage-ink)' }} aria-hidden="true" /> CG bound (energy norm)
              </li>
            </ul>
          </ChartBlock>
          <p className={algo.note}>
            CG needs about <strong>{predictedCg}</strong> iterations for this tolerance by the bound <Formula tex={String.raw`\tfrac12\sqrt\kappa\,\ln\tfrac2\varepsilon`} />; Jacobi about <strong>{Math.ceil(Math.log(1 / tol) / -Math.log(spec.jacobiRadius))}</strong> (<Formula tex={String.raw`\rho^k\le\varepsilon`} />), Gauss-Seidel about half as many for smooth right-hand sides.
          </p>
        </>
      }
      controls={
        <>
          <ControlGroup title="Problem">
            <Select label="Right-hand side" value={kind} options={PROBLEMS} onChange={setKind} />
            <Slider label="Grid points per side" tex="m" value={m} onChange={(v) => setM(Math.round(v))} min={8} max={64} step={1} decimals={0} hint="N = m² unknowns. Jacobi needs about m² iterations; CG needs about m." />
            <Select label="Tolerance" value={tol} options={TOLERANCES.map((t) => ({ value: t, label: t.toExponential(0) }))} onChange={setTol} />
          </ControlGroup>
          <ControlGroup title="Solvers">
            <Select label="Preconditioner of PCG" value={pre} options={PRECONDITIONERS.map((p) => ({ value: p.id, label: p.label }))} onChange={setPre} hint="Jacobi on a constant diagonal leaves CG unchanged; IC(0) and symmetric Gauss-Seidel reduce the iteration count." />
            <Select label="Heat map shows" value={show} options={SOLVERS.map((s) => ({ value: s.id, label: s.id === 'pcg' ? 'PCG' : s.label }))} onChange={setShow} />
            <ButtonRow>
              <Button size="sm" onClick={() => setTurbo(true)} disabled={allDone(setup.solvers)}>Run to convergence</Button>
              <Button size="sm" pressed={logX} onClick={() => setLogX(!logX)}>Log iteration axis</Button>
            </ButtonRow>
          </ControlGroup>
        </>
      }
      footer={
        <p>
          Matrix-free, but the same operator as the library&rsquo;s CSR matrix: row <Formula tex="k" /> holds the entries at columns <Formula tex={String.raw`k-m,\ k-1,\ k,\ k+1,\ k+m`} />. IC(0) keeps that pattern, <Formula tex={String.raw`M=(D+E)D^{-1}(D+E)^{T}`} /> with <Formula tex={String.raw`d_k=a_{kk}-\sum_{j<k}a_{kj}^2/d_j`} />; symmetric Gauss-Seidel uses <Formula tex="D" /> = diag(A).
        </p>
      }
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
