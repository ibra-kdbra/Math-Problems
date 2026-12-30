/**
 * Random walks explorer: a crowd of random walkers, a Galton board that builds a bell curve, and averages that settle
 * down (or do not). The mathematics is that of Probability/Random_Walks.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import {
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
  useShareState,
  useThemeColors,
  type ExplorerMeta,
  type ExplorerProps,
} from '../../kit';
import { Segmented } from '../_dynamics/Segmented';
import shared from '../_dynamics/shared.module.css';
import { drawBoard, drawFan, drawWalk, sizeAt } from './scene';
import {
  Averages,
  Balls,
  boardDeviation,
  boardMean,
  chanceHome,
  checkpointOf,
  expectedReach,
  halfRadius,
  meanSquare,
  MOST_ROWS,
  MOST_STEPS,
  PEOPLE,
  SIZES,
  sourceOf,
  SOURCES,
  STEPS,
  Walk,
  type SourceId,
  type StepId,
} from './walks';

export const meta: ExplorerMeta = {
  title: 'Random walks explorer',
  summary: 'Send off a crowd of random walkers, let balls fall into a bell curve, and see averages settle down.',
  aspect: '4 / 3',
};

type View = 'walkers' | 'board' | 'averages';
const VIEWS: readonly { value: View; label: string }[] = [
  { value: 'walkers', label: 'Walkers' },
  { value: 'board', label: 'Board' },
  { value: 'averages', label: 'Averages' },
];
const BOARDS = [
  { id: 'fair', label: 'Fair', hint: 'Left or right with the same chance.', rows: 12, right: 0.5 },
  { id: 'lopsided', label: 'Lopsided', hint: 'Right only once in five times.', rows: 12, right: 0.2 },
  { id: 'tall', label: '50 rows', hint: 'So many rows that the bins follow the bell curve closely.', rows: 50, right: 0.5 },
  { id: 'rare', label: 'Rare', hint: 'Right once in fifty times: far from a bell curve.', rows: 50, right: 0.02 },
] as const;
type BoardId = (typeof BOARDS)[number]['id'];

const COLOURS = {
  ink: '--stage-ink',
  muted: '--stage-ink-muted',
  grid: '--stage-grid',
  bg: '--stage-bg',
  crowd: SERIES[0],
  mark: SERIES[1],
  t1: '--domain-3',
  t2: '--domain-4',
  t3: '--domain-5',
  t4: '--domain-6',
  t5: '--domain-7',
} as const;
/** A picture without motion starts with this many steps or balls done; large crowds get fewer, to stay quick. */
const HEAD_START = 1000;
const headStart = (walkers: number) => Math.min(HEAD_START, Math.floor(3e6 / walkers));
/** Milliseconds of every frame that the walkers may take. */
const FRAME_WORK = 9;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const whole = (n: number) => n.toLocaleString('en-GB');
const percent = (share: number, digits = 1) => `${(100 * share).toFixed(digits)}%`;
const three = (v: number) => Number(v.toPrecision(3)).toString();

let homeTable: Float64Array | null = null;
/** The chance of having been back at the start of the square grid by now. */
const home = (steps: number) => (homeTable ??= chanceHome(MOST_STEPS))[Math.floor(steps / 2)]!;

export default function RandomWalksExplorer(_props: ExplorerProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const { ref: canvasRef, metrics, metricsRef, get2d } = useHiDPICanvas();
  const theme = useThemeColors(COLOURS);
  const playback = usePlayback({ autoplay: true });
  const { setPlaying, playingRef } = playback;
  const [animated] = useState(playback.playing);

  const [view, setView] = useState<View>('walkers');
  const [seed, setSeed] = useState(1);
  const [kind, setKind] = useState<StepId>('square');
  const [walkers, setWalkers] = useState(3000);
  const [preset, setPreset] = useState<BoardId | null>('fair');
  const [rows, setRows] = useState<number>(BOARDS[0].rows);
  const [right, setRight] = useState<number>(BOARDS[0].right);
  const [sourceId, setSourceId] = useState<SourceId>('waiting');
  const [marked, setMarked] = useState(() => checkpointOf(30));
  const [zoom, setZoom] = useState(false);
  const [moves, setMoves] = useState(0);
  useShareState(
    'run',
    () => (seed === 1 ? null : String(seed)),
    (text) => /^\d{1,6}$/.test(text) && setSeed(Number(text)),
  );

  // A new crowd or board starts empty and fills; while paused it is shown some way on, because an empty one says nothing.
  const walk = useMemo(() => {
    const next = new Walk(kind, walkers, seed);
    if (!playingRef.current) next.step(headStart(walkers));
    return next;
  }, [kind, walkers, seed, playingRef]);
  const balls = useMemo(() => {
    const next = new Balls(rows, right, seed);
    if (!playingRef.current) next.board.drop(HEAD_START);
    return next;
  }, [rows, right, seed, playingRef]);
  const source = sourceOf(sourceId);
  const wanted = view === 'averages';
  const averages = useMemo(() => (wanted ? new Averages(source, seed) : null), [wanted, source, seed]);
  const size = SIZES[marked]!;
  const last = SIZES.length - 1;

  // ---- picture ---------------------------------------------------------------------------------------
  const render = useCallback(() => {
    const ctx = get2d();
    const { width, height } = metricsRef.current;
    if (!ctx || !theme.ready || width === 0) return;
    if (view === 'walkers') drawWalk(ctx, width, height, walk, theme.colors);
    else if (view === 'board') drawBoard(ctx, width, height, balls, theme.colors);
    else if (averages) drawFan(ctx, width, height, averages, marked, zoom, theme.colors);
  }, [get2d, metricsRef, theme, view, walk, balls, averages, marked, zoom]);
  useEffect(render, [render, metrics, moves]);

  const sweep = useRef(0);
  useAnimationLoop(
    ({ dt }) => {
      const passed = dt * playback.speedRef.current;
      if (view === 'averages') {
        sweep.current += 12 * passed;
        const steps = Math.floor(sweep.current);
        sweep.current -= steps;
        if (steps > 0) setMarked((k) => Math.min(k + steps, last));
        if (marked >= last) setPlaying(false);
        return;
      }
      if (view === 'walkers') {
        // A large crowd at full speed takes longer than a frame has: then it walks a little slower instead of stuttering.
        const until = performance.now() + FRAME_WORK;
        for (let due = walk.pace.due(passed, walk.crowd.steps, 5); due > 0 && performance.now() < until; due--) walk.step();
        if (walk.finished) setPlaying(false);
      } else {
        balls.release(balls.pace.due(passed, balls.board.balls, 3));
        balls.fall(dt * Math.max(1, playback.speedRef.current));
        if (balls.finished) setPlaying(false);
      }
      render();
    },
    { running: playback.playing, target: stageRef },
  );
  const { crowd } = walk;
  const { board } = balls;
  const now = useSampler(
    () => ({
      steps: crowd.steps,
      distance: crowd.spread(),
      within: crowd.within(halfRadius(kind, crowd.steps)),
      back: crowd.beenBack(),
      record: walk.record.length,
      balls: board.balls,
      mean: board.mean(),
      deviation: board.deviation(),
    }),
    { active: playback.playing && view !== 'averages', deps: [walk, balls, moves] },
  );

  // ---- changes ---------------------------------------------------------------------------------------
  const again = () => {
    if (animated && view !== 'averages') setPlaying(true);
    setSeed((n) => n + 1);
  };
  const changeView = (next: View) => {
    setView(next);
    setPlaying(animated && next !== 'averages');
  };
  const playOrPause = () => {
    if (!playback.playing) {
      if (view === 'averages' && marked >= last) setMarked(0);
      if ((view === 'walkers' && walk.finished) || (view === 'board' && balls.finished)) setSeed((n) => n + 1);
    }
    setPlaying(!playback.playing);
  };
  const step = () => {
    if (view === 'averages') return setMarked((k) => Math.min(k + 1, last));
    if (view === 'walkers') walk.step();
    else board.drop(1);
    setMoves((n) => n + 1);
  };
  const chooseKind = (id: StepId) => {
    if (animated) setPlaying(true);
    setKind(id);
  };
  const chooseBoard = (id: BoardId) => {
    const b = BOARDS.find((q) => q.id === id)!;
    if (animated) setPlaying(true);
    setPreset(id);
    setRows(b.rows);
    setRight(b.right);
  };
  const ownBoard = (next: { rows?: number; right?: number }) => {
    setPreset(null);
    if (next.rows !== undefined) setRows(clamp(Math.round(next.rows), 1, MOST_ROWS));
    if (next.right !== undefined) setRight(clamp(Math.round(next.right * 100) / 100, 0, 1));
  };
  const mark = (k: number) => {
    setPlaying(false);
    setMarked(clamp(k, 0, last));
  };

  // ---- pointer and keys ------------------------------------------------------------------------------
  const dragging = useRef(false);
  const pick = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    mark(checkpointOf(sizeAt(box.width, box.height, event.clientX - box.left)));
  };
  const onPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (view !== 'averages' || event.button !== 0 || !event.isPrimary) return;
    dragging.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    pick(event);
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (dragging.current) pick(event);
  };
  const onPointerUp = () => {
    dragging.current = false;
  };
  const onKeyDown = (event: ReactKeyboardEvent<HTMLCanvasElement>) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const across = (d: 1 | -1) => () => {
      if (view === 'walkers') setWalkers((n) => clamp(Math.round(n * 2 ** d), 5, 10_000));
      else if (view === 'board') ownBoard({ right: right + 0.05 * d });
      else mark(marked + d);
    };
    const table: Record<string, () => void> = {
      ArrowLeft: across(-1),
      ArrowRight: across(1),
      ...(view === 'board' && { ArrowUp: () => ownBoard({ rows: rows + 1 }), ArrowDown: () => ownBoard({ rows: rows - 1 }) }),
      ...(view === 'averages' && { z: () => setZoom((on) => !on) }),
      ' ': playOrPause,
      r: again,
      v: () => changeView(VIEWS[(VIEWS.findIndex((o) => o.value === view) + 1) % VIEWS.length]!.value),
    };
    const kinds = view === 'walkers' ? STEPS.map((s) => () => chooseKind(s.id)) : view === 'board' ? BOARDS.map((b) => () => chooseBoard(b.id)) : SOURCES.map((s) => () => setSourceId(s.id));
    kinds.forEach((choose, i) => (table[String(i + 1)] = choose));
    const action = table[event.key];
    if (action) {
      event.preventDefault();
      action();
    }
  };

  // ---- text ------------------------------------------------------------------------------------------
  const stepKind = STEPS.find((s) => s.id === kind)!;
  const expected = kind === 'levy' ? null : Math.sqrt(meanSquare(kind, now.steps));
  const reach = expectedReach(source, size);
  const there = averages ? averages.within(marked, reach) : 0;
  const settles = sourceId !== 'cauchy';

  return (
    <ExplorerFrame
      title={meta.title}
      summary={meta.summary}
      stage={
        <Stage label={view === 'walkers' ? 'Random walkers' : view === 'board' ? 'Galton board' : 'Averages of random numbers'} containerRef={stageRef} aspect="4 / 3" narrowAspect="1 / 1" snapshotName={view === 'walkers' ? 'random-walk' : view === 'board' ? 'galton-board' : 'averages'}>
          <canvas
            ref={canvasRef}
            className={shared.canvas}
            style={view === 'averages' ? { cursor: 'ew-resize' } : undefined}
            role="img"
            tabIndex={0}
            aria-label={
              view === 'walkers'
                ? `${whole(walkers)} random walkers around their common start, and a circle that holds half of them. ${stepKind.label}. The left and right arrow keys halve or double the crowd.`
                : view === 'board'
                  ? `A Galton board with ${rows} rows of pegs and a chance of ${right} to go right, above bins that count the balls. The left and right arrow keys change the chance, up and down the rows.`
                  : `The averages that ${whole(PEOPLE)} people get, from single numbers to averages of 1000, and how the averages of ${size} are spread. ${source.label}. Drag, or use the left and right arrow keys, to choose how many numbers.`
            }
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onKeyDown={onKeyDown}
          />
        </Stage>
      }
      transport={<Transport playing={playback.playing} onPlayPause={playOrPause} onStep={step} onReset={again} speed={playback.speed} onSpeedChange={playback.setSpeed} subject={view === 'walkers' ? 'walk' : view === 'board' ? 'board' : 'averages'} />}
      hud={
        view === 'walkers'
          ? [
              { label: 'Steps', value: whole(now.steps) },
              { label: 'Distance (rms)', value: now.distance.toFixed(1) },
              { label: 'Expected', value: expected === null ? 'no limit' : expected.toFixed(1) },
            ]
          : view === 'board'
            ? [
                { label: 'Balls', value: whole(now.balls) },
                { label: 'Average bin', value: now.mean.toFixed(2) },
                { label: 'Deviation', value: now.deviation.toFixed(2) },
              ]
            : [
                { label: 'Numbers each', value: whole(size) },
                { label: '95% expected', value: `${source.mean} ± ${three(reach)}` },
                { label: 'There now', value: percent(there) },
              ]
      }
      formulas={
        view === 'walkers' ? (
          kind === 'levy' ? (
            <Formula tex={String.raw`P(\text{step} > L) = L^{-3/2}`} />
          ) : (
            <Formula tex={kind === 'forward' ? String.raw`\mathbb{E}\,\lvert X_1 + \dots + X_n \rvert^2 \approx 2n` : String.raw`\mathbb{E}\,\lvert X_1 + \dots + X_n \rvert^2 = n`} />
          )
        ) : view === 'board' ? (
          <Formula tex={String.raw`P(k) = \binom nk\, p^k (1 - p)^{n - k}`} />
        ) : settles ? (
          <Formula tex={String.raw`\text{error of an average} \approx \frac{\sigma}{\sqrt n}`} />
        ) : (
          <Formula tex={String.raw`f(x) = \frac{1}{\pi (1 + x^2)}`} />
        )
      }
      legend={
        <Legend
          items={
            view === 'walkers'
              ? [
                  { label: 'walkers', color: `var(${COLOURS.crowd})`, shape: 'square' },
                  { label: 'the ways of five', color: `var(${COLOURS.t1})` },
                  { label: 'holds half of the walkers', color: 'var(--stage-ink)' },
                ]
              : view === 'board'
                ? [
                    { label: 'balls in the bin', color: `var(${COLOURS.crowd})`, shape: 'square' },
                    { label: 'exact chance', color: 'var(--stage-ink)' },
                    { label: 'bell curve', color: `var(${COLOURS.mark})` },
                  ]
                : [
                    { label: 'half of the people, and 95%', color: `var(${COLOURS.crowd})`, shape: 'square' },
                    { label: '95% expected', color: 'var(--stage-ink)' },
                    { label: settles ? 'bell curve' : 'curve of a single number', color: `var(${COLOURS.mark})` },
                  ]
          }
        />
      }
      controls={
        <>
          <div className={shared.switcher}>
            <Segmented label="View" hideLabel value={view} options={VIEWS} onChange={changeView} />
          </div>
          {view === 'walkers' && (
            <>
              <Presets key="steps" items={STEPS} value={kind} onChange={chooseKind} label="Steps" />
              <PanelSection key="crowd" title="Crowd">
                <Slider label="Walkers" value={walkers} onChange={(n) => setWalkers(Math.round(n))} min={5} max={10_000} step={1} decimals={0} log />
                <Growth record={walk.record.slice(0, now.record)} kind={kind} />
              </PanelSection>
            </>
          )}
          {view === 'board' && (
            <>
              <Presets key="boards" items={BOARDS} value={preset} onChange={chooseBoard} label="Boards" />
              {preset === null && <p className={shared.presetNote}>Your own board.</p>}
              <PanelSection key="board" title="Board">
                <Slider label="Rows of pegs" tex="n" value={rows} onChange={(n) => ownBoard({ rows: n })} min={1} max={MOST_ROWS} step={1} decimals={0} />
                <Slider label="Chance to go right" tex="p" value={right} onChange={(p) => ownBoard({ right: p })} min={0} max={1} step={0.01} />
              </PanelSection>
            </>
          )}
          {view === 'averages' && (
            <>
              <Presets key="numbers" items={SOURCES} value={sourceId} onChange={setSourceId} label="Numbers" />
              <PanelSection key="averages" title="Averages">
                <Slider label="Numbers in every average" tex="n" value={size} onChange={(n) => mark(checkpointOf(n))} min={1} max={1000} step={1} decimals={0} log />
                {settles && <Toggle label="Zoom in" checked={zoom} onChange={setZoom} />}
                <p className={shared.note}>{settles ? 'Four times as many numbers halve the error.' : 'These numbers have no mean. Taking more of them does not help.'}</p>
              </PanelSection>
            </>
          )}
        </>
      }
      readouts={
        view === 'walkers' ? (
          <Readouts label="The crowd">
            <Readout label="Inside the circle" value={percent(now.within, 0)} note="50% expected after many steps" />
            {kind === 'square' && <Readout label="Been back home" value={percent(now.back)} note={`${percent(home(now.steps))} expected`} />}
          </Readouts>
        ) : view === 'board' ? (
          <Readouts label="What to expect">
            <Readout label="Expected average" value={boardMean(rows, right)} decimals={2} note="n · p" />
            <Readout label="Expected deviation" value={boardDeviation(rows, right)} decimals={2} note="√(n · p · (1 − p))" />
          </Readouts>
        ) : (
          <Readouts label="A single number">
            <Readout label="Mean" value={settles ? String(source.mean) : 'none'} />
            <Readout label="Deviation" value={settles ? source.deviation.toFixed(2) : 'none'} />
          </Readouts>
        )
      }
      model={
        view === 'walkers' ? (
          <p className={shared.formulaCaption}>If the steps know nothing of each other, their squares add up, so the typical distance after n steps is √n. On a grid in the plane every walker comes home sooner or later; in space 66% never do.</p>
        ) : view === 'board' ? (
          <p className={shared.formulaCaption}>Bin k counts the balls that went right k times. There are as many ways to it as ways to choose k of the n rows.</p>
        ) : (
          <p className={shared.formulaCaption}>
            {whole(PEOPLE)} people each average their own numbers. {settles ? 'Whatever a single number looks like, the averages follow a bell curve in the end.' : 'Now and then a number is so large that it spoils every average before it.'}
          </p>
        )
      }
      about="One random walker, one ball or one number cannot be predicted, but a crowd of them can. The distance of a walker grows like the square root of the number of steps, sums of many small random effects follow a bell curve, and averages settle down. Rare but huge values break all three: see the Lévy flight and the numbers without an average."
      keys={[
        { keys: ['←', '→'], action: 'Walkers, chance to go right, or numbers in an average' },
        { keys: ['↑', '↓'], action: 'Rows of the board' },
        { keys: ['1', '5'], action: 'The kinds of steps, boards and numbers' },
        { keys: 'Pointer', action: 'On the averages: choose how many numbers' },
        { keys: 'V', action: 'Next view' },
        { keys: 'Z', action: 'Zoom in on the averages' },
        { keys: 'Space', action: 'Play or pause' },
        { keys: 'R', action: 'Again, with other random numbers' },
        { keys: 'F', action: 'Full screen' },
      ]}
    />
  );
}

/** Distance that half of the walkers do not exceed, against the steps; both scales are logarithmic. */
function Growth({ record, kind }: { record: readonly { steps: number; median: number }[]; kind: StepId }) {
  const width = 260;
  const height = 120;
  const highest = kind === 'levy' ? 1000 : 100;
  const x = (steps: number) => (Math.log(steps) / Math.log(MOST_STEPS)) * width;
  const y = (distance: number) => (1 - clamp(Math.log(Math.max(distance, 1)) / Math.log(highest * 2), 0, 1)) * (height - 16);
  return (
    <figure className={shared.chartBlock}>
      <figcaption className={shared.chartTitle}>Half of the walkers are within this distance; dashed: expected</figcaption>
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Line chart of the distance that half of the walkers do not exceed against the number of steps, with logarithmic scales, next to the expected distance.">
        {[1, 10, 100, 1000]
          .filter((d) => d <= highest)
          .map((d) => (
            <g key={d}>
              <line x1="0" x2={width} y1={y(d)} y2={y(d)} stroke="var(--color-border)" />
              {d > 1 && (
                <text x="0" y={y(d) - 4} fontSize="12" fill="var(--color-fg-muted)">
                  {d}
                </text>
              )}
            </g>
          ))}
        {([[1, 'start', '1 step'], [100, 'middle', '100'], [10_000, 'end', '10 000']] as const).map(([steps, anchor, label]) => (
          <text key={steps} x={x(steps)} y={height - 2} fontSize="12" textAnchor={anchor} fill="var(--color-fg-muted)">
            {label}
          </text>
        ))}
        <line x1={x(3)} y1={y(halfRadius(kind, 3))} x2={x(MOST_STEPS)} y2={y(halfRadius(kind, MOST_STEPS))} stroke="var(--color-fg-muted)" strokeWidth="1.5" strokeDasharray="5 4" />
        <polyline points={record.map((r) => `${x(r.steps).toFixed(1)},${y(r.median).toFixed(1)}`).join(' ')} fill="none" stroke="var(--domain-1)" strokeWidth="2" strokeLinejoin="round" />
      </svg>
    </figure>
  );
}

// ---- static picture shown before the explorer loads (rendered on the server) --------------------

/** Some of the walkers after 400 steps, the ways of three, and the circle that holds half of them. */
export function Fallback() {
  const walk = new Walk('square', 420, 4);
  walk.step(400);
  const { crowd, ways } = walk;
  const dots = Array.from(crowd.x, (x, i) => `M${x} ${-crowd.y[i]!}h0`).join('');
  const line = (way: readonly number[]) => {
    let d = 'M0 0';
    for (let k = 2; k < way.length; k += 2) {
      const dx = way[k]! - way[k - 2]!;
      d += dx !== 0 ? `h${dx}` : `v${way[k - 1]! - way[k + 1]!}`;
    }
    return d;
  };
  return (
    <svg className={shared.fallbackSvg} viewBox="-60 -42 120 90" preserveAspectRatio="xMidYMid meet" role="img" aria-label="A cloud of random walkers around their common start, with the coloured ways of three and a circle that holds half of them">
      <path d={dots} stroke="var(--domain-1)" strokeOpacity="0.7" strokeWidth="0.9" strokeLinecap="round" />
      <g fill="none" strokeWidth="0.35" strokeLinejoin="round">
        {ways.slice(0, 3).map((way, i) => (
          <path key={i} d={line(way)} stroke={`var(--domain-${i + 3})`} />
        ))}
      </g>
      <circle r={halfRadius('square', 400).toFixed(2)} fill="none" stroke="var(--stage-ink)" strokeWidth="0.5" />
      <circle r="0.9" fill="var(--stage-ink)" />
    </svg>
  );
}
