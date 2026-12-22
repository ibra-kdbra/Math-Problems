/**
 * Linear map explorer: drag the images of the two basis vectors and watch the grid, the unit circle and the
 * directions the map keeps. A second view runs power iteration on the same matrix. The mathematics is that of
 * Linear_Algebra/Linear_Maps.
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
  useReducedMotion,
  useThemeColors,
  type ExplorerMeta,
  type ExplorerProps,
} from '../../kit';
import { Segmented } from '../_dynamics/Segmented';
import shared from '../_dynamics/shared.module.css';
import { between, degrees, describe, determinant, eigen, lineAngle, norm, polar, powerIteration, short, singularValues, trace, type Mat, type Vec } from './linear';
import { drawMap, drawPowers, planeView, toPlane, toScreen } from './scene';

export const meta: ExplorerMeta = {
  title: 'Linear map explorer',
  summary: 'Drag the two basis vectors and watch a 2 × 2 matrix move the whole plane, with the directions it keeps.',
  aspect: '4 / 3',
};

type View = 'map' | 'power';
type PresetId = 'shear' | 'rotation' | 'symmetric' | 'reflection' | 'projection' | 'fibonacci' | 'spiral' | 'saddle';

/** The named maps of the project (linear_map.hpp), in the same order. */
export const PRESETS: { id: PresetId; label: string; hint: string; matrix: Mat }[] = [
  { id: 'shear', label: 'Shear', hint: 'One kept direction only: the horizontal.', matrix: { a: 1, b: 1, c: 0, d: 1 } },
  { id: 'rotation', label: 'Rotation', hint: 'A quarter turn: no direction is kept.', matrix: { a: 0, b: -1, c: 1, d: 0 } },
  { id: 'symmetric', label: 'Symmetric', hint: 'The kept directions are perpendicular; eigenvalues 3 and 1.', matrix: { a: 2, b: 1, c: 1, d: 2 } },
  { id: 'reflection', label: 'Reflection', hint: 'Swaps x and y: the plane is turned over.', matrix: { a: 0, b: 1, c: 1, d: 0 } },
  { id: 'projection', label: 'Projection', hint: 'Everything lands on the line y = x.', matrix: { a: 0.5, b: 0.5, c: 0.5, d: 0.5 } },
  { id: 'fibonacci', label: 'Fibonacci', hint: 'Its larger eigenvalue is the golden ratio.', matrix: { a: 1, b: 1, c: 1, d: 0 } },
  { id: 'spiral', label: 'Spiral', hint: 'Turns by 36.87° and shrinks to 0.9.', matrix: { a: 0.72, b: -0.54, c: 0.54, d: 0.72 } },
  { id: 'saddle', label: 'Saddle', hint: 'Stretches one axis, squeezes the other; areas stay the same.', matrix: { a: 2, b: 0, c: 0, d: 0.5 } },
];

const COLOURS = {
  ink: '--stage-ink',
  muted: '--stage-ink-muted',
  grid: '--stage-grid',
  background: '--stage-bg',
  mapped: SERIES[0],
  ring: SERIES[0],
  i: SERIES[1],
  j: SERIES[2],
  kept: SERIES[3],
} as const;
const SPEEDS = [0.25, 0.5, 1, 2] as const;
const LIMIT = 3;
const MAX_STEPS = 40;
const SECONDS = 1.6;
const PER_STEP = 0.7;
const MOUSE_REACH = 24;
const TOUCH_REACH = 40;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const snap = (v: number) => clamp(Math.round(v * 20) / 20, -LIMIT, LIMIT) + 0;
const ease = (t: number) => t * t * (3 - 2 * t);
const vector = (v: Vec) => `(${short(v.x, 3)}, ${short(v.y, 3)})`;

export default function LinearMapExplorer(_props: ExplorerProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const { ref: canvasRef, metrics, get2d } = useHiDPICanvas();
  const theme = useThemeColors(COLOURS);
  const reduced = useReducedMotion();
  const playback = usePlayback({ autoplay: true });

  const [view, setView] = useState<View>('map');
  const [preset, setPreset] = useState<PresetId | null>('symmetric');
  const [m, setM] = useState<Mat>(PRESETS[2]!.matrix);
  const [progress, setProgress] = useState(() => (playback.playing ? 0 : 1));
  const [steps, setSteps] = useState(0);
  const [startAngle, setStartAngle] = useState(-20);
  const [kept, setKept] = useState(true);
  const [ring, setRing] = useState(true);
  const [square, setSquare] = useState(false);
  const [plain, setPlain] = useState(true);
  const held = useRef<'i' | 'j' | null>(null);
  const wait = useRef(0);

  const e = useMemo(() => eigen(m), [m]);
  const singular = useMemo(() => singularValues(m), [m]);
  const turn = useMemo(() => polar(m), [m]);
  const now = useMemo(() => between(m, ease(progress)), [m, progress]);
  const powers = useMemo(() => {
    const a = (startAngle * Math.PI) / 180;
    return powerIteration(m, { x: Math.cos(a), y: Math.sin(a) }, steps);
  }, [m, startAngle, steps]);

  // ---- picture ---------------------------------------------------------------------------------------
  useEffect(() => {
    const ctx = get2d();
    if (!ctx || !theme.ready || metrics.width === 0) return;
    const p = planeView(metrics.width, metrics.height);
    if (view === 'map') drawMap(ctx, p, m, now, { kept, ring, plain, square }, theme.colors, theme.colors.background.css);
    else drawPowers(ctx, p, m, powers, theme.colors, theme.colors.background.css);
  }, [get2d, metrics, theme, view, m, now, powers, kept, ring, plain, square]);

  // ---- playing ---------------------------------------------------------------------------------------
  const { setPlaying } = playback;
  useAnimationLoop(
    ({ dt }) => {
      const step = dt * playback.speedRef.current;
      if (view === 'map') {
        const next = progress + step / SECONDS;
        setProgress(Math.min(1, next));
        if (next >= 1) setPlaying(false);
        return;
      }
      wait.current += step;
      if (wait.current < PER_STEP) return;
      wait.current = 0;
      setSteps((n) => Math.min(MAX_STEPS, n + 1));
      if (steps + 1 >= MAX_STEPS) setPlaying(false);
    },
    { running: playback.playing, target: stageRef },
  );

  const restart = useCallback(
    (play: boolean) => {
      wait.current = 0;
      setSteps(0);
      setProgress(play && !reduced ? 0 : 1);
      setPlaying(play && !reduced);
    },
    [reduced, setPlaying],
  );
  const toggle = () => {
    if (!playback.playing && view === 'map' && progress >= 1) setProgress(0);
    if (!playback.playing && view === 'power' && steps >= MAX_STEPS) setSteps(0);
    wait.current = 0;
    playback.toggle();
  };
  const advance = () => {
    if (view === 'map') setProgress((t) => (t >= 1 ? 0.1 : Math.min(1, t + 0.1)));
    else setSteps((n) => Math.min(MAX_STEPS, n + 1));
  };

  const choose = (id: PresetId) => {
    setPreset(id);
    setM(PRESETS.find((p) => p.id === id)!.matrix);
    restart(true);
  };
  const change = useCallback(
    (part: Partial<Mat>) => {
      setPreset(null);
      setM((old) => ({ ...old, ...part }));
      setProgress(1);
      setSteps(0);
      setPlaying(false);
    },
    [setPlaying],
  );
  const changeView = (next: View) => {
    setView(next);
    setSteps(0);
    wait.current = 0;
    setProgress(1);
    setPlaying(next === 'power' && !reduced);
  };

  // ---- pointer and keys ------------------------------------------------------------------------------
  const place = (event: { clientX: number; clientY: number }, el: HTMLElement) => {
    const box = el.getBoundingClientRect();
    return { p: planeView(box.width, box.height), x: event.clientX - box.left, y: event.clientY - box.top };
  };
  /** The arrow whose tip is within `reach` pixels of the event, if any. */
  const nearest = (event: { clientX: number; clientY: number }, el: HTMLElement, reach: number): 'i' | 'j' | null => {
    const { p, x, y } = place(event, el);
    const distance = (v: Vec) => {
      const [sx, sy] = toScreen(p, v);
      return Math.hypot(sx - x, sy - y);
    };
    const di = distance({ x: now.a, y: now.c });
    const dj = distance({ x: now.b, y: now.d });
    return Math.min(di, dj) > reach ? null : di <= dj ? 'i' : 'j';
  };
  // A finger on the tip of an arrow drags it; anywhere else it scrolls the page as usual.
  const grabs = useRef<(touch: Touch, el: HTMLElement) => boolean>(() => false);
  grabs.current = (touch, el) => view === 'map' && nearest(touch, el, TOUCH_REACH) !== null;
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const start = (event: TouchEvent) => {
      if (event.touches.length === 1 && grabs.current(event.touches[0]!, canvas)) event.preventDefault();
    };
    canvas.addEventListener('touchstart', start, { passive: false });
    return () => canvas.removeEventListener('touchstart', start);
  }, [canvasRef]);
  const drag = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const { p, x, y } = place(event, event.currentTarget);
    const at = toPlane(p, x, y);
    change(held.current === 'i' ? { a: snap(at.x), c: snap(at.y) } : { b: snap(at.x), d: snap(at.y) });
  };
  const onPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (view !== 'map') return;
    held.current = nearest(event, event.currentTarget, event.pointerType === 'mouse' ? MOUSE_REACH : TOUCH_REACH);
    if (held.current) event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (held.current) drag(event);
    else event.currentTarget.style.cursor = view === 'map' && nearest(event, event.currentTarget, MOUSE_REACH) ? 'grab' : '';
  };
  const onPointerUp = () => {
    held.current = null;
  };
  const onKeyDown = (event: ReactKeyboardEvent<HTMLCanvasElement>) => {
    const d = 0.1;
    const moveI = (x: number, y: number) => change({ a: snap(m.a + x), c: snap(m.c + y) });
    const moveJ = (x: number, y: number) => change({ b: snap(m.b + x), d: snap(m.d + y) });
    const move = event.shiftKey ? moveJ : moveI;
    const table: Record<string, () => void> = {
      ArrowLeft: () => move(-d, 0),
      ArrowRight: () => move(d, 0),
      ArrowUp: () => move(0, d),
      ArrowDown: () => move(0, -d),
      ' ': toggle,
      r: () => restart(true),
    };
    const run = table[event.key];
    if (run) {
      event.preventDefault();
      run();
    }
  };

  // ---- text ------------------------------------------------------------------------------------------
  const sentence = describe(m);
  const eigenvalues = e.kind === 'complex' ? `${short(e.values[0])} ± ${short(e.imaginary)}i` : e.kind === 'real' ? `${short(e.values[0])}, ${short(e.values[1])}` : `${short(e.values[0])} twice`;
  const latest = powers[powers.length - 1];
  const target = e.vectors[0];
  const off = latest && target && e.kind === 'real' ? lineAngle(latest.v, target) : null;
  const tex = (v: number) => short(v, 3).replace('−', '-');
  const matrixTex = String.raw`A = \begin{pmatrix} ${tex(m.a)} & ${tex(m.b)} \\ ${tex(m.c)} & ${tex(m.d)} \end{pmatrix}`;
  const rate = e.kind === 'real' ? Math.abs(e.values[1] / e.values[0]) : null;

  return (
    <ExplorerFrame
      title={meta.title}
      summary={meta.summary}
      stage={
        <Stage label="The plane under a linear map" containerRef={stageRef} aspect="4 / 3" snapshotName="linear-map">
          <canvas
            ref={canvasRef}
            className={shared.canvas}
            role="img"
            tabIndex={0}
            aria-label={
              view === 'map'
                ? `The plane after the map with columns ${vector({ x: m.a, y: m.c })} and ${vector({ x: m.b, y: m.d })}. ${sentence} Arrow keys move i; with Shift they move j.`
                : `Power iteration: ${powers.length - 1} steps from a unit vector at ${startAngle} degrees. The current direction is ${latest ? vector(latest.v) : 'undefined'}.`
            }
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onKeyDown={onKeyDown}
          />
        </Stage>
      }
      transport={<Transport playing={playback.playing} onPlayPause={toggle} onStep={advance} onReset={() => restart(false)} speed={playback.speed} onSpeedChange={playback.setSpeed} speeds={SPEEDS} subject={view === 'map' ? 'map' : 'iteration'} />}
      hud={
        view === 'map'
          ? [
              { label: 'Determinant', value: short(determinant(now)) },
              { label: 'Eigenvalues', value: eigenvalues },
            ]
          : [
              { label: 'Step', value: String(powers.length - 1) },
              { label: 'Estimate', value: latest ? latest.rayleigh.toFixed(6) : '–' },
              ...(off === null ? [] : [{ label: 'Off by', value: off < 0.0001 ? '< 0.0001' : off.toFixed(4), unit: '°' }]),
            ]
      }
      formulas={view === 'map' ? <Formula tex={matrixTex} /> : <Formula tex={String.raw`v_{k+1} = \dfrac{A v_k}{\lVert A v_k \rVert},\qquad \lambda \approx v_k \cdot A v_k`} />}
      legend={
        <Legend
          items={
            view === 'map'
              ? [
                  { label: 'image of i', color: `var(${SERIES[1]})` },
                  { label: 'image of j', color: `var(${SERIES[2]})` },
                  { label: 'grid and unit circle', color: `var(${SERIES[0]})` },
                  { label: 'kept directions (eigenvectors)', color: `var(${SERIES[3]})`, shape: 'dashed' },
                ]
              : [
                  { label: 'current vector', color: `var(${SERIES[1]})` },
                  { label: 'earlier vectors', color: `var(${SERIES[0]})` },
                  { label: 'eigenvectors', color: `var(${SERIES[3]})`, shape: 'dashed' },
                ]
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
                { value: 'map', label: 'The map' },
                { value: 'power', label: 'Power iteration' },
              ]}
              onChange={changeView}
            />
          </div>
          <Presets items={PRESETS} value={preset} onChange={choose} />
          <PanelSection title="Matrix">
            <p className={shared.note} aria-live="polite">
              {sentence}
            </p>
            <Slider label="Top left" tex="a" value={m.a} onChange={(a) => change({ a })} min={-LIMIT} max={LIMIT} step={0.05} />
            <Slider label="Top right" tex="b" value={m.b} onChange={(b) => change({ b })} min={-LIMIT} max={LIMIT} step={0.05} />
            <Slider label="Bottom left" tex="c" value={m.c} onChange={(c) => change({ c })} min={-LIMIT} max={LIMIT} step={0.05} />
            <Slider label="Bottom right" tex="d" value={m.d} onChange={(d) => change({ d })} min={-LIMIT} max={LIMIT} step={0.05} />
          </PanelSection>
          {view === 'map' ? (
            <PanelSection key="show" title="Show" defaultOpen={false} summary={kept ? 'eigenvectors on' : 'eigenvectors off'}>
              <Slider
                label="From the identity to the map"
                value={progress}
                onChange={(t) => {
                  setPlaying(false);
                  setProgress(t);
                }}
                min={0}
                max={1}
                step={0.01}
              />
              <Toggle label="Kept directions" checked={kept} onChange={setKept} />
              <Toggle label="Unit circle" checked={ring} onChange={setRing} />
              <Toggle label="Unit square" checked={square} onChange={setSquare} />
              <Toggle label="Original grid" checked={plain} onChange={setPlain} />
            </PanelSection>
          ) : (
            <PanelSection key="start" title="Start">
              <Slider
                label="Angle of the first vector"
                value={startAngle}
                onChange={(v) => {
                  setStartAngle(v);
                  setSteps(0);
                }}
                min={-90}
                max={90}
                step={1}
                unit="°"
              />
              <p className={shared.note}>
                {e.kind === 'complex'
                  ? 'Complex eigenvalues: the vector keeps turning and never settles.'
                  : rate === null
                    ? 'A double eigenvalue: the vector settles slowly, or at once.'
                    : rate > 0.9999
                      ? 'Two eigenvalues of equal size: neither direction wins.'
                      : `The error shrinks to about ${short(rate, 3)} of its size each step.`}
              </p>
            </PanelSection>
          )}
        </>
      }
      readouts={
        <Readouts label="Properties of the map">
          <Readout label="Trace" value={short(trace(m))} />
          <Readout label="Ellipse half-axes" value={`${short(singular[0])}, ${short(singular[1])}`} note="the singular values" />
          <Readout label="Condition number" value={singular[1] > 1e-12 * singular[0] ? short(singular[0] / singular[1]) : '∞'} />
          <Readout label="Turn" value={turn && norm({ x: m.a + m.d, y: m.c - m.b }) > 1e-12 ? short(degrees(turn.angle)) : '–'} unit={turn ? '°' : undefined} note={turn ? 'after a symmetric stretch' : 'the map flips the plane'} />
        </Readouts>
      }
      model={
        <>
          <p className={shared.formulaCaption}>A direction v is kept when the map only scales it. The factors solve a quadratic.</p>
          <div className={shared.formulaRow} role="group" aria-label="Eigenvalue equation" tabIndex={0}>
            <Formula tex={String.raw`A v = \lambda v, \qquad \lambda^2 - (a + d)\,\lambda + (ad - bc) = 0`} />
          </div>
        </>
      }
      about="The columns of the matrix are the places where i = (1, 0) and j = (0, 1) land, and everything else follows from them. The determinant is the factor by which areas grow; it is negative when the plane is turned over. While it plays, a map that keeps orientation turns and stretches at a steady rate; one that flips has to pass through a flat plane."
      keys={[
        { keys: 'Pointer', action: 'Drag the tip of i or j' },
        { keys: ['←', '→', '↑', '↓'], action: 'Move i (with Shift: j)' },
        { keys: 'Space', action: 'Play or pause' },
        { keys: 'R', action: 'Play from the start' },
        { keys: 'F', action: 'Full screen' },
      ]}
    />
  );
}

// ---- static picture shown before the explorer loads (rendered on the server) --------------------

/** The symmetric map [2 1; 1 2]: slanted grid, ellipse and the two perpendicular eigenvector lines. */
export function Fallback() {
  const m = PRESETS[2]!.matrix;
  const at = (x: number, y: number) => `${(m.a * x + m.b * y).toFixed(3)},${(-(m.c * x + m.d * y)).toFixed(3)}`;
  const lines = Array.from({ length: 17 }, (_, k) => k - 8);
  const ellipse = Array.from({ length: 73 }, (_, k) => at(Math.cos((k * Math.PI) / 36), Math.sin((k * Math.PI) / 36))).join(' ');
  return (
    <svg className={shared.fallbackSvg} viewBox="-4.2 -3.2 8.4 6.4" preserveAspectRatio="xMidYMid slice" role="img" aria-label="A slanted grid, the unit circle stretched into an ellipse, and two dashed eigenvector lines at right angles">
      <g fill="none" stroke="var(--domain-1)" strokeWidth="0.02" strokeOpacity="0.55">
        {lines.map((k) => (
          <polyline key={`x${k}`} points={`${at(k, -8)} ${at(k, 8)}`} />
        ))}
        {lines.map((k) => (
          <polyline key={`y${k}`} points={`${at(-8, k)} ${at(8, k)}`} />
        ))}
      </g>
      <g stroke="var(--domain-5)" strokeWidth="0.035" strokeDasharray="0.15 0.1">
        <line x1="-6" y1="6" x2="6" y2="-6" />
        <line x1="-6" y1="-6" x2="6" y2="6" />
      </g>
      <polygon points={ellipse} fill="none" stroke="var(--domain-1)" strokeWidth="0.045" />
      <g strokeWidth="0.07" strokeLinecap="round">
        <line x1="0" y1="0" x2="2" y2="-1" stroke="var(--domain-2)" />
        <line x1="0" y1="0" x2="1" y2="-2" stroke="var(--domain-3)" />
      </g>
    </svg>
  );
}
