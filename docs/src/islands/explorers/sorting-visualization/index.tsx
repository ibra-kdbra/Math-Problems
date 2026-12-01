/**
 * Sorting race: the ten algorithms of Sorting_algorithms_Visualization on the same input, side by
 * side, with the project's counters (comparisons, swaps, array accesses) and a chart of how the
 * operation counts grow with n against the n log n and n^2 reference curves.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Button,
  ButtonRow,
  ControlGroup,
  ExplorerFrame,
  Formula,
  Select,
  Slider,
  Stage,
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
import { LineChart, type ChartSeries } from '../_algo/LineChart';
import { ChartBlock, Segmented } from '../_algo/Segmented';
import { ramp } from '../_algo/ramp';
import { Rng } from '../_algo/rng';
import algo from '../_algo/algo.module.css';
import styles from './sorting.module.css';
import { Scroller } from '../_algo/Scroller';
import {
  ALGORITHMS,
  CHART_SIZES,
  ORDERS,
  Replay,
  inversions,
  makeColumns,
  nLogN,
  nSquared,
  recordTrace,
  scalingData,
  type AlgorithmId,
  type OrderId,
} from './sortvis';

export const meta: ExplorerMeta = {
  title: 'Sorting race',
  summary:
    'Ten sorting algorithms on the same input, side by side. Pick the initial order, step through the comparisons and swaps, and watch the counters grow against n log n and n squared.',
  aspect: '4 / 3',
};

/** Comparison steps per second per algorithm at speed 1. */
const BASE_RATE = 90;
const SPEEDS = [0.25, 0.5, 1, 2, 4, 8, 16, 32] as const;
const SPEC = {
  ink: '--stage-ink',
  muted: '--stage-ink-muted',
  edge: '--stage-edge',
  compare: '--domain-4',
  swap: '--domain-8',
  done: '--color-success',
} as const;
/** Chart colour of each algorithm (the first ten domain colours). */
const COLOURS = ['--domain-1', '--domain-2', '--domain-3', '--domain-5', '--domain-7', '--domain-4', '--domain-9', '--domain-8', '--domain-10', '--domain-11'] as const;
const RAMP = Array.from({ length: 32 }, (_, k) => {
  const [r, g, b] = ramp(0.1 + (0.9 * k) / 31);
  return `rgb(${r | 0} ${g | 0} ${b | 0})`;
});

type Metric = 'comparisons' | 'swaps' | 'accesses';
const METRICS: readonly { value: Metric; label: string }[] = [
  { value: 'comparisons', label: 'Comparisons' },
  { value: 'swaps', label: 'Swaps' },
  { value: 'accesses', label: 'Array accesses' },
];

interface Setup {
  input: number[];
  replays: Replay[];
}

function build(order: OrderId, n: number, seed: number, preroll: boolean): Setup {
  const input = makeColumns(order, n, new Rng(seed));
  const replays = ALGORITHMS.map((a) => new Replay(a.id, input, recordTrace(a.id, input)));
  if (preroll) for (const r of replays) r.advance(Math.floor(r.length * 0.3));
  return { input, replays };
}

interface DrawArgs {
  ctx: CanvasRenderingContext2D;
  w: number;
  h: number;
  replays: readonly Replay[];
  view: 'race' | AlgorithmId;
  colors: { ink: string; muted: string; edge: string; compare: string; swap: string; done: string };
  dt: number;
  caption: string;
}

function drawTile(a: DrawArgs, replay: Replay, title: string, x: number, y: number, w: number, h: number, big: boolean) {
  const { ctx, colors } = a;
  const titleH = big ? 24 : 18;
  ctx.fillStyle = colors.ink;
  ctx.font = `${big ? 600 : 600} ${big ? 13 : 11}px Inter Variable, system-ui, sans-serif`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, x + 4, y + titleH / 2);
  if (replay.done) {
    ctx.fillStyle = colors.done;
    ctx.textAlign = 'right';
    ctx.fillText('sorted', x + w - 4, y + titleH / 2);
  }
  const top = y + titleH;
  const ph = h - titleH - 2;
  const n = replay.n;
  const bw = (w - 2) / n;
  const gap = bw > 4 ? 1 : 0;
  const sweepEnd = replay.done ? replay.sweep * n : -1;
  let last = '';
  for (let i = 0; i < n; i++) {
    const v = replay.values[i]!;
    const bh = Math.max(1, v * ph);
    let fill: string;
    if (i < sweepEnd) fill = colors.done;
    else if (replay.swapHeat[i]! > 0.05) fill = colors.swap;
    else if (replay.cmpHeat[i]! > 0.05) fill = colors.compare;
    else fill = RAMP[Math.min(31, Math.floor(v * 31.999))]!;
    if (fill !== last) {
      ctx.fillStyle = fill;
      last = fill;
    }
    ctx.fillRect(x + 1 + i * bw, top + ph - bh, Math.max(1, bw - gap), bh);
  }
  ctx.strokeStyle = colors.edge;
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
}

function drawAll(a: DrawArgs) {
  const { ctx, w, h, replays, view, dt } = a;
  ctx.clearRect(0, 0, w, h);
  for (const r of replays) {
    for (let i = 0; i < r.n; i++) {
      r.cmpHeat[i] = Math.max(0, r.cmpHeat[i]! - dt * 7);
      r.swapHeat[i] = Math.max(0, r.swapHeat[i]! - dt * 6);
    }
    if (r.done && r.sweep < 1) r.sweep = Math.min(1, r.sweep + dt / 0.9);
  }
  const pad = 6;
  const head = 40;
  ctx.fillStyle = a.colors.muted;
  ctx.font = '11px Inter Variable, system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(a.caption, pad + 4, head / 2);
  if (view !== 'race') {
    const idx = ALGORITHMS.findIndex((x) => x.id === view);
    drawTile(a, replays[idx]!, ALGORITHMS[idx]!.title, pad, head, w - 2 * pad, h - head - pad, true);
    return;
  }
  const cols = w < 560 ? 2 : 5;
  const rows = Math.ceil(ALGORITHMS.length / cols);
  const tw = (w - pad * (cols + 1)) / cols;
  const th = (h - head - pad * rows) / rows;
  replays.forEach((r, k) => {
    const c = k % cols;
    const row = Math.floor(k / cols);
    drawTile(a, r, ALGORITHMS[k]!.title, pad + c * (tw + pad), head + row * (th + pad), tw, th, false);
  });
}

export default function SortingExplorer(_props: ExplorerProps) {
  const reduced = useReducedMotion();
  const [order, setOrder] = useState<OrderId>('random');
  const [n, setN] = useState(64);
  const [seed, setSeed] = useState(2026);
  const [view, setView] = useState<'race' | AlgorithmId>('race');
  const [metric, setMetric] = useState<Metric>('comparisons');
  const [nonce, setNonce] = useState(0);
  const playback = usePlayback({ autoplay: true });

  const setup = useMemo(() => build(order, n, seed, reduced), [order, n, seed]); // eslint-disable-line react-hooks/exhaustive-deps
  const setupRef = useRef(setup);
  setupRef.current = setup;
  const scaling = useMemo(() => scalingData(order, seed), [order, seed]);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const { ref: canvasRef, get2d, metricsRef, metrics } = useHiDPICanvas();
  const theme = useThemeColors(SPEC);
  const themeRef = useRef(theme);
  themeRef.current = theme;
  const viewRef = useRef(view);
  viewRef.current = view;
  const acc = useRef(0);
  const captionRef = useRef('');

  const draw = useCallback(
    (dt: number) => {
      const ctx = get2d();
      const t = themeRef.current;
      const { width, height } = metricsRef.current;
      if (!ctx || !t.ready || width === 0) return;
      const c = t.colors;
      drawAll({
        ctx,
        w: width,
        h: height,
        replays: setupRef.current.replays,
        view: viewRef.current,
        colors: { ink: c.ink.css, muted: c.muted.css, edge: c.edge.css, compare: c.compare.css, swap: c.swap.css, done: c.done.css },
        dt,
        caption: captionRef.current,
      });
    },
    [get2d, metricsRef],
  );

  const ticking = useAnimationLoop(
    ({ dt }) => {
      acc.current += BASE_RATE * playback.speedRef.current * dt;
      const steps = Math.floor(acc.current);
      acc.current -= steps;
      const { replays } = setupRef.current;
      if (steps > 0) for (const r of replays) r.advance(steps);
      draw(dt);
      if (replays.every((r) => r.done && r.sweep >= 1)) playback.setPlaying(false);
    },
    { running: playback.playing, target: stageRef, maxDt: 0.05 },
  );

  // Redraw after anything that changes the picture while nothing animates (a static frame: no fading).
  useEffect(() => {
    if (ticking) return;
    for (const r of setup.replays) if (r.done) r.sweep = 1;
    const id = requestAnimationFrame(() => draw(0));
    return () => cancelAnimationFrame(id);
  }, [ticking, draw, setup, view, theme.colors, metrics, nonce]);

  const restart = useCallback(() => {
    for (const r of setupRef.current.replays) r.reset();
    acc.current = 0;
    setNonce((x) => x + 1);
  }, []);
  const stepOnce = () => {
    for (const r of setupRef.current.replays) r.step();
    setNonce((x) => x + 1);
  };
  const finishAll = () => {
    for (const r of setupRef.current.replays) {
      r.finish();
      r.sweep = 1;
    }
    playback.setPlaying(false);
    setNonce((x) => x + 1);
  };
  const reshuffle = () => {
    setSeed((s) => s + 1);
    acc.current = 0;
    playback.setPlaying(!reduced);
  };

  const rows = useSampler(
    () =>
      setupRef.current.replays.map((r) => ({ id: r.id, c: r.comparisons, s: r.swaps, a: r.accesses, done: r.done, progress: r.progress, sorted: r.isSorted() })),
    { hz: 8, active: ticking, deps: [nonce, setup] },
  );
  const inv = useMemo(() => inversions(setup.input), [setup]);

  // ---- chart --------------------------------------------------------------------------------
  const series: ChartSeries[] = useMemo(() => {
    const sizes = [...scaling.sizes];
    const out: ChartSeries[] = ALGORITHMS.map((a, k) => ({
      id: a.id,
      label: a.title,
      color: COLOURS[k]!,
      xs: sizes,
      ys: scaling.counts[a.id].map((c) => c[metric]),
      width: view === a.id ? 3.4 : 1.6,
    }));
    ALGORITHMS.forEach((a, k) => {
      const row = rows[k];
      out.push({ id: `${a.id}-now`, label: `${a.title} now`, color: COLOURS[k]!, xs: [n], ys: [row ? row[metric === 'comparisons' ? 'c' : metric === 'swaps' ? 's' : 'a'] : 0], dots: true, noLine: true });
    });
    const scale = metric === 'comparisons' ? 1 : metric === 'swaps' ? 1 : 2;
    out.push({ id: 'nlogn', label: 'n log₂ n', color: '--stage-ink-muted', xs: sizes, ys: sizes.map((s) => scale * nLogN(s)), dashed: true, width: 1.4 });
    out.push({ id: 'n2', label: 'n²', color: '--stage-ink', xs: sizes, ys: sizes.map((s) => scale * nSquared(s)), dashed: true, width: 1.4 });
    return out;
  }, [scaling, metric, view, rows, n]);

  const info = view === 'race' ? null : ALGORITHMS.find((a) => a.id === view)!;
  const orderSummary = ORDERS.find((o) => o.id === order)!.title;
  captionRef.current = `${orderSummary} order, n = ${n}, seed ${seed}`;

  return (
    <ExplorerFrame
      title={meta.title}
      summary={meta.summary}
      formulas={
        <>
          <Scroller className={algo.formulaStack} label="Formula, scrollable">
            <p className={algo.formulaCaption}>Inversions and neighbour swaps</p>
            <Formula tex={String.raw`\mathbb{E}[\operatorname{inv}(\pi)]=\frac{n(n-1)}{4}`} display />
            <p className={algo.note}>
              This input has <strong>{inv}</strong> inversions (n = {n}, {orderSummary.toLowerCase()}). Bubble, recursive bubble, cocktail, gnome and insertion sort exchange only neighbours, so each makes exactly this many swaps.
            </p>
          </Scroller>
          <Scroller className={algo.formulaStack} label="Formula, scrollable">
            <p className={algo.formulaCaption}>{info ? `${info.title}: comparisons` : 'Comparisons of each algorithm'}</p>
            {info ? (
              <>
                <Formula tex={`C_{\\text{${info.title}}} = ${info.comparisons}`} display />
                <p className={algo.note}>{info.summary}</p>
              </>
            ) : (
              <p className={algo.note}>
                Quick sort needs <Formula tex={String.raw`2(n+1)H_n-4n\approx 1.39\,n\log_2 n`} /> comparisons on average and <Formula tex={String.raw`\tfrac{n(n-1)}{2}`} /> on sorted input; selection sort always <Formula tex={String.raw`\tfrac{n(n-1)}{2}`} /> but at most n - 1 swaps. Choose one algorithm in the controls for its bound.
              </p>
            )}
          </Scroller>
        </>
      }
      stage={
        <Stage
          label="Sorting race: columns of the ten algorithms being sorted side by side"
          containerRef={stageRef}
          aspect="16 / 9"
          narrowAspect="3 / 5"
          snapshotName="sorting-race"
          overlay={!playback.playing && !ticking ? 'Paused: press Play to continue.' : undefined}
        >
          <canvas ref={canvasRef} className={algo.canvas} role="img" aria-label="Columns being sorted by the ten algorithms. Amber marks a comparison, red a swap, green a finished sort." />
        </Stage>
      }
      transport={
        <Transport
          playing={playback.playing}
          onPlayPause={playback.toggle}
          onStep={stepOnce}
          onReset={restart}
          speed={playback.speed}
          onSpeedChange={playback.setSpeed}
          speeds={SPEEDS}
          subject="race"
        />
      }
      legend={
        <ul className={styles.key} aria-label="Colour key">
          <li><span className={styles.dot} style={{ background: 'var(--domain-4)' }} aria-hidden="true" /> compared</li>
          <li><span className={styles.dot} style={{ background: 'var(--domain-8)' }} aria-hidden="true" /> swapped</li>
          <li><span className={styles.dot} style={{ background: 'var(--color-success)' }} aria-hidden="true" /> sorted</li>
          <li>Column height: low to high on a purple to yellow ramp</li>
        </ul>
      }
      readouts={
        <>
          <Scroller className={algo.tableWrap} label="Table, scrollable">
            <table className={algo.table} data-testid="counters">
              <caption>Counters (comparisons, swaps, array accesses = 2 per comparison + 4 per swap)</caption>
              <thead>
                <tr>
                  <th scope="col">Algorithm</th>
                  <th scope="col">Comparisons</th>
                  <th scope="col">Swaps</th>
                  <th scope="col">Accesses</th>
                  <th scope="col" className={styles.progress}>Progress</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, k) => (
                  <tr key={r.id} data-algorithm={r.id} data-done={r.done} data-sorted={r.sorted}>
                    <th scope="row">
                      <span className={styles.dot} style={{ background: `var(${COLOURS[k]})` }} aria-hidden="true" /> {ALGORITHMS[k]!.title}
                    </th>
                    <td data-col="comparisons">{r.c}</td>
                    <td data-col="swaps">{r.s}</td>
                    <td data-col="accesses">{r.a}</td>
                    <td className={styles.progress}>{r.done ? 'sorted' : `${Math.round(r.progress * 100)}%`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Scroller>
          <ChartBlock title={`Operations against n at the chosen input order, log-log: dots show this run (n = ${n}); dashed lines are n log₂ n and n²`}>
            <div className={styles.metric}>
              <Segmented label="Operation counted" value={metric} options={METRICS} onChange={setMetric} />
            </div>
            <LineChart
              series={series}
              xLabel="number of columns n"
              yLabel={METRICS.find((m) => m.value === metric)!.label.toLowerCase()}
              xScale="log"
              yScale="log"
              xDomain={[CHART_SIZES[0], CHART_SIZES[CHART_SIZES.length - 1]!]}
              xTicks={CHART_SIZES}
              ariaLabel="Chart of the operations of each sorting algorithm against n on logarithmic axes, with the n log n and n squared curves"
              height="17rem"
              formatX={(v) => String(Math.round(v))}
            />
            <ul className={styles.key} aria-label="Chart legend">
              {ALGORITHMS.map((a, k) => (
                <li key={a.id}><span className={styles.line} style={{ background: `var(${COLOURS[k]})` }} aria-hidden="true" /> {a.title}</li>
              ))}
              <li><span className={`${styles.line} ${styles.dashed}`} style={{ color: 'var(--stage-ink-muted)' }} aria-hidden="true" /> n log₂ n</li>
              <li><span className={`${styles.line} ${styles.dashed}`} style={{ color: 'var(--stage-ink)' }} aria-hidden="true" /> n²</li>
            </ul>
          </ChartBlock>
        </>
      }
      controls={
        <>
          <ControlGroup title="Input">
            <Select label="Initial order" value={order} options={ORDERS.map((o) => ({ value: o.id, label: o.title }))} onChange={(v) => setOrder(v)} />
            <Slider label="Columns" tex="n" value={n} onChange={(v) => setN(Math.round(v))} min={8} max={256} step={1} decimals={0} hint="Bubble sort makes n(n-1) comparisons: large n takes a while at speed 1." />
            <ButtonRow>
              <Button size="sm" onClick={reshuffle}>New input (seed {seed})</Button>
              <Button size="sm" onClick={finishAll}>Finish all</Button>
            </ButtonRow>
          </ControlGroup>
          <ControlGroup title="View">
            <Select
              label="Show"
              value={view}
              options={[{ value: 'race' as const, label: 'All ten (race)' }, ...ALGORITHMS.map((a) => ({ value: a.id as 'race' | AlgorithmId, label: `${a.title} (large)` }))]}
              onChange={(v) => setView(v)}
            />
            <p className={algo.note}>Every algorithm advances by the same number of comparisons per second, so the race is fair; the counters keep running whichever view is shown.</p>
          </ControlGroup>
        </>
      }
      footer={
        <p>
          The algorithms are the project&rsquo;s own (<code>sort_algorithms.hpp</code>) run through the same observer: each comparison and each exchange of two positions is recorded and replayed. Heights are the staircase <Formula tex={String.raw`h_k=k/n`} /> in the chosen order; &ldquo;Few unique heights&rdquo; uses five levels.
        </p>
      }
    />
  );
}

export function Fallback() {
  const heights = [0.35, 0.8, 0.2, 0.95, 0.55, 0.1, 0.7, 0.45, 0.9, 0.3, 0.6, 0.15, 0.85, 0.5, 0.25, 0.75];
  return (
    <svg className={algo.fallbackSvg} viewBox="0 0 160 90" role="img" aria-label="Columns of different heights waiting to be sorted" preserveAspectRatio="xMidYMid meet">
      {heights.map((h, i) => (
        <rect key={i} x={8 + i * 9} y={84 - h * 70} width={7} height={h * 70} rx={1} fill="var(--domain-1)" fillOpacity={0.35 + 0.65 * h} />
      ))}
    </svg>
  );
}
