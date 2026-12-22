/**
 * Double pendulum explorer: pendulums that start almost alike and drift apart, and the flip map, a picture of how long
 * every start takes to swing over the top. The mathematics is that of Math_Chaos/Double_Pendulum.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import {
  ExplorerFrame,
  Formula,
  Legend,
  PanelSection,
  Presets,
  Readout,
  Readouts,
  SERIES,
  Select,
  Slider,
  Stage,
  Toggle,
  Transport,
  useAnimationLoop,
  useHiDPICanvas,
  usePlayback,
  useSampler,
  useThemeColors,
  useWorker,
  type ExplorerMeta,
  type ExplorerProps,
} from '../../kit';
import { Segmented } from '../_dynamics/Segmented';
import shared from '../_dynamics/shared.module.css';
import type { Job, MapRows } from './pendulum.worker';
import {
  atRest,
  CHART_SECONDS,
  coarseStep,
  degrees,
  elbow,
  firstFlip,
  flipColour,
  GAP_STEPS,
  MAP_SECONDS,
  MAP_SIZE,
  mapAngle,
  NEVER_FLIPS,
  periods,
  PRESETS,
  radians,
  Run,
  STEP,
  tip,
  type Point,
  type PresetId,
  type System,
} from './pendulum';
import { anglesAt, drawMap, drawRun, mapSquare, planeView, toScreen } from './scene';

export const meta: ExplorerMeta = {
  title: 'Double pendulum explorer',
  summary: 'Let go of pendulums that start almost alike and watch them drift apart, or pick a start from the flip map.',
  aspect: '4 / 3',
};

type View = 'swing' | 'map';
interface Angles {
  upper: number;
  lower: number;
}

const COLOURS = { ink: '--stage-ink', muted: '--stage-ink-muted', first: SERIES[1], last: SERIES[0] } as const;
const SPEEDS = [0.25, 0.5, 1, 2, 4] as const;
const DIFFERENCES = [
  { value: 1, label: '1°' },
  { value: 0.1, label: '0.1°' },
  { value: 0.001, label: '0.001°' },
  { value: 0.000001, label: 'a millionth of a degree' },
  { value: 0.000000001, label: 'a billionth of a degree' },
] as const;
/** Pictures shown without motion start this many steps in, when the two pendulums have parted. */
const OPENING_STEPS = 8600;
const MOUSE_REACH = 28;
const TOUCH_REACH = 44;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
/** Degrees in (-180, 180], to a tenth. */
const wrap = (d: number) => {
  const turned = Math.round((d - 360 * Math.round(d / 360)) * 10) / 10 + 0;
  return turned === -180 ? 180 : turned;
};
const minus = (text: string) => text.replace('-', '−');
/** A length with a unit that keeps it readable from nanometres to metres. */
export function length(metres: number): { value: string; unit: string } {
  const [scale, unit] = metres >= 0.1 ? [1, 'm'] : metres >= 1e-4 ? [1e3, 'mm'] : metres >= 1e-7 ? [1e6, 'µm'] : [1e9, 'nm'];
  const v = metres * (scale as number);
  return { value: v.toFixed(v < 1 ? 3 : v < 10 ? 2 : 1), unit: unit as string };
}
const flipText = (seconds: number) => (seconds === NEVER_FLIPS ? 'never' : seconds < 0 ? `not within ${MAP_SECONDS} s` : `${seconds.toFixed(2)} s`);

export default function DoublePendulumExplorer(_props: ExplorerProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const { ref: canvasRef, metrics, metricsRef, get2d } = useHiDPICanvas();
  const theme = useThemeColors(COLOURS);
  const playback = usePlayback({ autoplay: true });
  const { setPlaying } = playback;
  const [animated] = useState(playback.playing);

  const [view, setView] = useState<View>('swing');
  const [preset, setPreset] = useState<PresetId | null>('classic');
  const [system, setSystem] = useState<System>(PRESETS[0]!.system);
  const [start, setStart] = useState<Angles>({ upper: PRESETS[0]!.upper, lower: PRESETS[0]!.lower });
  const [count, setCount] = useState(2);
  const [difference, setDifference] = useState<number>(0.001);
  const [trails, setTrails] = useState(true);
  const [round, setRound] = useState(0);
  const [moves, setMoves] = useState(0);
  const [rate, setRate] = useState<number | null>(null);
  const held = useRef<'upper' | 'lower' | null>(null);
  const owed = useRef(0);
  const opening = useRef(!animated);

  const run = useMemo(() => {
    const next = new Run(system, atRest(start.upper, start.lower), count, radians(difference));
    if (opening.current) next.step(OPENING_STEPS);
    return next;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [system, start, count, difference, round]);
  useEffect(() => {
    opening.current = false;
    owed.current = 0;
  }, [run]);

  // ---- flip map --------------------------------------------------------------------------------------
  const map = useRef<{ job: number; system: System | null; done: Uint8Array; picture: HTMLCanvasElement | null }>({ job: 0, system: null, done: new Uint8Array(MAP_SIZE), picture: null });
  const [mapped, setMapped] = useState(0);
  const [hover, setHover] = useState<Angles | null>(null);
  const takeRows = useCallback(({ job, rows, seconds }: MapRows) => {
    const { current: m } = map;
    const ctx = m.picture?.getContext('2d');
    if (job !== m.job || !ctx) return;
    const line = ctx.createImageData(MAP_SIZE, 1);
    const paint = (row: number, value: (x: number) => number, towards: 1 | -1) => {
      for (let x = 0; x < MAP_SIZE; x++) line.data.set([...flipColour(value(x)), 255], 4 * x);
      m.done[row] = 1;
      // Rows that are still missing next to this one look like it until they arrive.
      for (let r = row; r === row || (r >= 0 && r < MAP_SIZE && r !== MAP_SIZE / 2 - (towards < 0 ? 1 : 0) && !m.done[r]); r += towards) ctx.putImageData(line, 0, MAP_SIZE - 1 - r);
    };
    rows.forEach((row, i) => {
      paint(row, (x) => seconds[i * MAP_SIZE + x]!, 1);
      // A pendulum and its mirror image flip at the same moment.
      paint(MAP_SIZE - 1 - row, (x) => seconds[(i + 1) * MAP_SIZE - 1 - x]!, -1);
    });
    setMapped((n) => n + 2 * rows.length);
  }, []);
  const { post, request, ready } = useWorker<Job, MapRows>(() => new Worker(new URL('./pendulum.worker.ts', import.meta.url), { type: 'module' }), takeRows);
  // The rate at which starts part takes a moment to work out, so it waits until a drag or a slider rests.
  useEffect(() => {
    setRate(null);
    if (!ready) return;
    let wanted = true;
    const id = window.setTimeout(() => {
      request<number>({ type: 'rate', system, start: atRest(start.upper, start.lower) }).then(
        (value) => wanted && setRate(value),
        () => undefined, // the page was left
      );
    }, 250);
    return () => {
      wanted = false;
      window.clearTimeout(id);
    };
  }, [ready, request, system, start]);
  useEffect(() => {
    const { current: m } = map;
    if (view !== 'map' || !ready || m.system === system) return;
    if (!m.picture) {
      m.picture = document.createElement('canvas');
      m.picture.width = m.picture.height = MAP_SIZE;
    }
    m.system = system;
    m.job++;
    m.done.fill(0);
    setMapped(0);
    post({ type: 'map', job: m.job, system });
  }, [view, ready, system, post]);

  // ---- picture ---------------------------------------------------------------------------------------
  const render = useCallback(() => {
    const ctx = get2d();
    const { width, height } = metricsRef.current;
    if (!ctx || !theme.ready || width === 0) return;
    if (view === 'swing') drawRun(ctx, width, height, run, trails, theme.colors);
    else if (map.current.picture) drawMap(ctx, width, height, map.current.picture, start, theme.colors);
  }, [get2d, metricsRef, theme, view, run, trails, start]);
  useEffect(render, [render, metrics, mapped]);

  useAnimationLoop(
    ({ dt }) => {
      if (held.current) return;
      owed.current += dt * playback.speedRef.current;
      const steps = Math.floor(owed.current / STEP);
      owed.current -= steps * STEP;
      run.step(steps);
      render();
    },
    { running: playback.playing && view === 'swing', target: stageRef },
  );
  const now = useSampler(() => ({ time: run.time, gap: run.gap(), flipped: run.flipped, error: run.energyError(), values: run.gaps.length }), { active: playback.playing && view === 'swing', deps: [run, moves] });

  // ---- changes ---------------------------------------------------------------------------------------
  const begin = useCallback((next: Partial<Angles>) => {
    setPreset(null);
    setStart((old) => ({ upper: wrap(next.upper ?? old.upper), lower: wrap(next.lower ?? old.lower) }));
  }, []);
  const change = (part: Partial<System>) => {
    setPreset(null);
    setSystem((old) => ({ ...old, ...part }));
  };
  const choose = (id: PresetId) => {
    const p = PRESETS.find((q) => q.id === id)!;
    setPreset(id);
    setSystem(p.system);
    setStart({ upper: p.upper, lower: p.lower });
    if (animated) setPlaying(true);
  };
  const restart = () => setRound((n) => n + 1);
  const step = () => {
    run.step(50);
    setMoves((n) => n + 1);
    render();
  };

  // ---- pointer and keys ------------------------------------------------------------------------------
  const place = (event: { clientX: number; clientY: number }, el: HTMLElement) => {
    const box = el.getBoundingClientRect();
    return { box, x: event.clientX - box.left, y: event.clientY - box.top };
  };
  /** The mass of the first pendulum within `reach` pixels of the event, if any. */
  const nearest = (event: { clientX: number; clientY: number }, el: HTMLElement, reach: number): 'upper' | 'lower' | null => {
    const { box, x, y } = place(event, el);
    const v = planeView(box.width, box.height, system);
    const from = (p: Point) => {
      const [sx, sy] = toScreen(v, p);
      return Math.hypot(sx - x, sy - y);
    };
    const upper = from(elbow(system, run.states));
    const lower = from(tip(system, run.states));
    return Math.min(upper, lower) > reach ? null : upper < lower ? 'upper' : 'lower';
  };
  // A finger on a mass drags it; anywhere else it scrolls the page as usual.
  const grabs = useRef<(touch: Touch, el: HTMLElement) => boolean>(() => false);
  grabs.current = (touch, el) => view === 'swing' && nearest(touch, el, TOUCH_REACH) !== null;
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const touch = (event: TouchEvent) => {
      if (event.touches.length === 1 && grabs.current(event.touches[0]!, canvas)) event.preventDefault();
    };
    canvas.addEventListener('touchstart', touch, { passive: false });
    return () => canvas.removeEventListener('touchstart', touch);
  }, [canvasRef]);
  /** The cell of the flip map under the event: its angles, or null outside the map. */
  const cellAt = (event: { clientX: number; clientY: number }, el: HTMLElement): Angles | null => {
    const { box, x, y } = place(event, el);
    const a = anglesAt(mapSquare(box.width, box.height), x, y);
    const centre = (d: number) => degrees(mapAngle(clamp(Math.floor(((d + 180) / 360) * MAP_SIZE), 0, MAP_SIZE - 1)));
    return a && { upper: centre(a.upper), lower: centre(a.lower) };
  };
  const onPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (view !== 'swing' || event.button !== 0 || !event.isPrimary) return;
    held.current = nearest(event, event.currentTarget, event.pointerType === 'mouse' ? MOUSE_REACH : TOUCH_REACH);
    if (!held.current) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    begin({ upper: degrees(run.states[0]!), lower: degrees(run.states[1]!) });
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const el = event.currentTarget;
    if (view === 'map') {
      const cell = cellAt(event, el);
      el.style.cursor = cell ? 'crosshair' : '';
      setHover((old) => (old && cell && old.upper === cell.upper && old.lower === cell.lower ? old : cell));
      return;
    }
    if (!held.current) {
      el.style.cursor = nearest(event, el, MOUSE_REACH) ? 'grab' : '';
      return;
    }
    const { box, x, y } = place(event, el);
    const v = planeView(box.width, box.height, system);
    const [fx, fy] = toScreen(v, held.current === 'upper' ? { x: 0, y: 0 } : elbow(system, run.start));
    begin({ [held.current]: degrees(Math.atan2(x - fx, y - fy)) });
  };
  const onPointerUp = () => {
    held.current = null;
  };
  const onClick = (event: ReactMouseEvent<HTMLCanvasElement>) => {
    const cell = view === 'map' ? cellAt(event, event.currentTarget) : null;
    if (!cell) return;
    begin(cell);
    changeView('swing');
  };
  const changeView = (next: View) => {
    setView(next);
    setHover(null);
    if (next === 'swing' && animated) setPlaying(true);
  };
  const onKeyDown = (event: ReactKeyboardEvent<HTMLCanvasElement>) => {
    const d = event.shiftKey ? 10 : 1;
    const table: Record<string, () => void> = {
      ArrowLeft: () => begin({ upper: start.upper - d }),
      ArrowRight: () => begin({ upper: start.upper + d }),
      ArrowDown: () => begin({ lower: start.lower - d }),
      ArrowUp: () => begin({ lower: start.lower + d }),
      ...(view === 'map' ? { Enter: () => changeView('swing') } : { ' ': playback.toggle, r: restart }),
      m: () => changeView(view === 'map' ? 'swing' : 'map'),
    };
    const action = table[event.key];
    if (action) {
      event.preventDefault();
      action();
    }
  };

  // ---- text ------------------------------------------------------------------------------------------
  const swing = view === 'swing';
  const shown = hover ?? start;
  const shownFlip = useMemo(() => (swing ? 0 : firstFlip(system, atRest(shown.upper, shown.lower), MAP_SECONDS, coarseStep(system))), [swing, system, shown]);
  const never = useMemo(() => firstFlip(system, atRest(start.upper, start.lower), STEP, STEP) === NEVER_FLIPS, [system, start]);
  const small = periods(system);
  const gap = length(now.gap);
  const chaotic = rate !== null && rate > 0.1;
  const angle = (d: number) => minus(d.toFixed(1));

  return (
    <ExplorerFrame
      title={meta.title}
      summary={meta.summary}
      stage={
        <Stage label={swing ? 'Double pendulums in motion' : 'Flip map'} containerRef={stageRef} aspect="4 / 3" narrowAspect="1 / 1" snapshotName={swing ? 'double-pendulum' : 'flip-map'}>
          <canvas
            ref={canvasRef}
            className={shared.canvas}
            role="img"
            tabIndex={0}
            aria-label={
              swing
                ? `${count === 1 ? 'A double pendulum' : `${count} double pendulums`} let go with the upper rod at ${start.upper} and the lower rod at ${start.lower} degrees. Drag a mass to set the start; the left and right arrow keys turn the upper rod, up and down the lower one.`
                : `The time until an arm first swings over the top, for every start. The upper rod is at ${start.upper} and the lower rod at ${start.lower} degrees. Arrow keys move the start, Enter lets go.`
            }
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onPointerLeave={() => setHover(null)}
            onClick={onClick}
            onKeyDown={onKeyDown}
          />
        </Stage>
      }
      transport={swing ? <Transport playing={playback.playing} onPlayPause={playback.toggle} onStep={step} onReset={restart} speed={playback.speed} onSpeedChange={playback.setSpeed} speeds={SPEEDS} subject="pendulum" /> : undefined}
      hud={
        swing
          ? [
              { label: 'Time', value: now.time.toFixed(1), unit: 's' },
              ...(count > 1 ? [{ label: 'Distance', value: gap.value, unit: gap.unit }] : []),
              { label: 'First flip', value: never ? 'never' : now.flipped < 0 ? 'not yet' : `${now.flipped.toFixed(2)} s` },
            ]
          : [
              { label: 'Upper rod', value: angle(shown.upper), unit: '°' },
              { label: 'Lower rod', value: angle(shown.lower), unit: '°' },
              { label: 'First flip', value: flipText(shownFlip) },
            ]
      }
      formulas={
        swing ? (
          <Formula tex={String.raw`\lvert\delta(t)\rvert \approx \lvert\delta_0\rvert\, e^{\lambda t}`} />
        ) : (
          <Formula tex={String.raw`\text{a flip needs}\quad (m_1 + m_2)\, l_1 \cos\theta_1 + m_2\, l_2 \cos\theta_2 \le \lvert (m_1 + m_2)\, l_1 - m_2\, l_2 \rvert`} />
        )
      }
      legend={
        <Legend
          items={
            swing
              ? [{ label: 'first pendulum', color: `var(${SERIES[1]})` }, ...(count > 1 ? [{ label: count > 2 ? 'last pendulum' : 'second pendulum', color: `var(${SERIES[0]})` }] : [])]
              : [0.5, 2, 5, 15, -1, NEVER_FLIPS].map((t) => ({ label: t === NEVER_FLIPS ? 'never: too little energy' : t < 0 ? `not within ${MAP_SECONDS} s` : `${t} s`, color: `rgb(${flipColour(t).join(' ')})` }))
          }
        />
      }
      controls={
        <>
          <div className={shared.switcher}>
            <Segmented
              label="View"
              hideLabel
              value={view}
              options={[
                { value: 'swing', label: 'Pendulums' },
                { value: 'map', label: 'Flip map' },
              ]}
              onChange={changeView}
            />
          </div>
          <Presets items={PRESETS} value={preset} onChange={choose} label="Starts" />
          {preset === null && <p className={shared.presetNote}>{swing ? 'Your own start. Drag a mass to change it.' : 'Your own start, marked on the map.'}</p>}
          <PanelSection title="Start">
            <Slider label="Angle of the upper rod" tex={String.raw`\theta_1`} value={start.upper} onChange={(upper) => begin({ upper })} min={-180} max={180} step={0.1} unit="°" />
            <Slider label="Angle of the lower rod" tex={String.raw`\theta_2`} value={start.lower} onChange={(lower) => begin({ lower })} min={-180} max={180} step={0.1} unit="°" />
            {!swing && <p className={shared.note}>{mapped < MAP_SIZE ? `Computing the map: ${Math.round((100 * mapped) / MAP_SIZE)}%` : 'Click the map to let go from there.'}</p>}
          </PanelSection>
          {swing && (
            <PanelSection key="pendulums" title="Drifting apart">
              <Slider label="Pendulums" value={count} onChange={(n) => setCount(Math.round(n))} min={1} max={200} step={1} decimals={0} log />
              <Select label="First and last start differ by" value={difference} options={DIFFERENCES} onChange={setDifference} />
              {count > 1 && <Divergence gaps={run.gaps} values={now.values} rate={chaotic ? rate : null} />}
              <Toggle label="Trails" checked={trails} onChange={setTrails} />
            </PanelSection>
          )}
          <PanelSection key="system" title="Masses and rods" defaultOpen={false} summary={`${system.m1} and ${system.m2} kg`}>
            <Slider label="Upper mass" tex="m_1" value={system.m1} onChange={(m1) => change({ m1 })} min={0.2} max={5} step={0.1} log unit="kg" decimals={2} />
            <Slider label="Lower mass" tex="m_2" value={system.m2} onChange={(m2) => change({ m2 })} min={0.2} max={5} step={0.1} log unit="kg" decimals={2} />
            <Slider label="Upper length" tex="l_1" value={system.l1} onChange={(l1) => change({ l1 })} min={0.3} max={2} step={0.05} unit="m" />
            <Slider label="Lower length" tex="l_2" value={system.l2} onChange={(l2) => change({ l2 })} min={0.3} max={2} step={0.05} unit="m" />
            <Slider label="Gravity" tex="g" value={system.g} onChange={(g) => change({ g })} min={1} max={25} step={0.01} unit="m/s²" />
          </PanelSection>
        </>
      }
      readouts={
        <Readouts label="Properties of the start">
          <Readout label="Tenfold apart every" value={rate === null ? '…' : chaotic ? (Math.LN10 / rate).toFixed(1) : '–'} unit={chaotic ? 's' : undefined} note={rate === null ? undefined : chaotic ? `on average; λ ≈ ${rate.toFixed(1)} per second` : 'regular: starts stay together'} />
          <Readout label="Small swing together" value={small.slow} decimals={2} unit="s" />
          <Readout label="Small swing opposed" value={small.fast} decimals={2} unit="s" />
          <Readout label="Energy error" value={now.error < 1e-12 ? '< 1e-12' : now.error.toExponential(0)} note="of the energy at rest" />
        </Readouts>
      }
      model={
        <>
          <p className={shared.formulaCaption}>Two masses on weightless rods, no friction. θ is measured from hanging straight down.</p>
          <div className={shared.formulaRow} role="group" aria-label="Equations of motion" tabIndex={0}>
            <Formula
              tex={String.raw`\begin{aligned} 0 ={}& (m_1 + m_2)(l_1 \ddot\theta_1 + g \sin\theta_1) \\ &+ m_2 l_2 (\ddot\theta_2 \cos\Delta + \dot\theta_2^2 \sin\Delta) \\ 0 ={}& l_2 \ddot\theta_2 + g \sin\theta_2 \\ &+ l_1 (\ddot\theta_1 \cos\Delta - \dot\theta_1^2 \sin\Delta) \\ \Delta ={}& \theta_1 - \theta_2 \end{aligned}`}
            />
          </div>
        </>
      }
      about="The motion follows exactly from the start, yet a tiny difference grows about tenfold every two or three seconds, so after a while no measurement is good enough to predict it. With little energy the pendulum is regular instead. In the flip map every point is a start at rest; neighbouring points with very different colours are the sensitive ones."
      keys={[
        { keys: 'Pointer', action: 'Drag a mass, or pick a start on the map' },
        { keys: ['←', '→'], action: 'Turn the upper rod (Shift: by 10°)' },
        { keys: ['↑', '↓'], action: 'Turn the lower rod' },
        { keys: 'Space', action: 'Play or pause' },
        { keys: 'R', action: 'Let go again' },
        { keys: 'M', action: 'Pendulums or flip map' },
        { keys: 'F', action: 'Full screen' },
      ]}
    />
  );
}

/** Distance between the lower ends of the first and the last pendulum, on a logarithmic scale. */
function Divergence({ gaps, values, rate }: { gaps: readonly number[]; values: number; rate: number | null }) {
  const width = 260;
  const height = 112;
  const [lowest, highest] = [-11, 1];
  const y = (metres: number) => ((highest - clamp(Math.log10(Math.max(metres, 1e-20)), lowest, highest)) / (highest - lowest)) * height;
  const x = (seconds: number) => (seconds / CHART_SECONDS) * width;
  const line = gaps.slice(0, values).map((g, i) => `${x(i * GAP_STEPS * STEP).toFixed(1)},${y(g).toFixed(1)}`);
  // The average growth from the first distance up to one metre.
  const end = rate === null ? 0 : Math.min(CHART_SECONDS, Math.max(0, -Math.log(gaps[0]!)) / rate);
  return (
    <figure className={shared.chartBlock}>
      <figcaption className={shared.chartTitle}>Distance over {CHART_SECONDS} seconds, logarithmic{rate !== null && '; dashed: average growth'}</figcaption>
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Line chart of the distance between the first and the last pendulum over ${CHART_SECONDS} seconds, on a logarithmic scale.`}>
        {(
          [
            [1, '1 m'],
            [1e-3, '1 mm'],
            [1e-6, '1 µm'],
            [1e-9, '1 nm'],
          ] as const
        ).map(([metres, label]) => (
          <g key={label}>
            <line x1="0" x2={width} y1={y(metres)} y2={y(metres)} stroke="var(--color-border)" />
            <text x={width} y={y(metres) + 13} fontSize="12" textAnchor="end" fill="var(--color-fg-muted)">
              {label}
            </text>
          </g>
        ))}
        {rate !== null && <line x1="0" y1={y(gaps[0]!)} x2={x(end)} y2={y(gaps[0]! * Math.exp(rate * end))} stroke="var(--color-fg-muted)" strokeWidth="1.5" strokeDasharray="5 4" />}
        <polyline points={line.join(' ')} fill="none" stroke="var(--domain-1)" strokeWidth="2" strokeLinejoin="round" />
      </svg>
    </figure>
  );
}

// ---- static picture shown before the explorer loads (rendered on the server) --------------------

/** The classic start after 8.6 seconds, when the two pendulums have just parted. */
export function Fallback() {
  const p = PRESETS[0]!;
  const run = new Run(p.system, atRest(p.upper, p.lower), 2, radians(0.001));
  run.step(OPENING_STEPS);
  const at = (q: Point) => `${q.x.toFixed(3)},${(-q.y).toFixed(3)}`;
  const every = (trail: readonly Point[]) => trail.filter((_, i) => i % 3 === 0 || i === trail.length - 1).map(at).join(' ');
  const pendulum = (i: number, colour: string) => {
    const e = elbow(p.system, run.states, 4 * i);
    const t = tip(p.system, run.states, 4 * i);
    return (
      <g key={i}>
        <polyline points={`0,0 ${at(e)} ${at(t)}`} stroke="var(--stage-ink)" strokeOpacity="0.85" strokeWidth="0.025" fill="none" />
        <circle cx={e.x.toFixed(3)} cy={(-e.y).toFixed(3)} r="0.11" fill={colour} />
        <circle cx={t.x.toFixed(3)} cy={(-t.y).toFixed(3)} r="0.11" fill={colour} />
      </g>
    );
  };
  return (
    <svg className={shared.fallbackSvg} viewBox="-3 -2.15 6 4.5" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Two double pendulums, one orange and one blue, whose looping trails begin together and then part">
      <circle r="2" fill="none" stroke="var(--stage-ink-muted)" strokeOpacity="0.35" strokeWidth="0.01" />
      <g fill="none" strokeWidth="0.02" strokeOpacity="0.7" strokeLinejoin="round">
        <polyline points={every(run.last)} stroke="var(--domain-1)" />
        <polyline points={every(run.first)} stroke="var(--domain-2)" />
      </g>
      {pendulum(1, 'var(--domain-1)')}
      {pendulum(0, 'var(--domain-2)')}
      <circle r="0.04" fill="var(--stage-ink-muted)" />
    </svg>
  );
}
