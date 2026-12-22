/**
 * Fourier epicycle explorer: draw a closed shape and watch rotating circles rebuild it; choose how many circles
 * to keep. The mathematics is that of Signal_Processing/Fourier_Epicycles.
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
  useShareState,
  useThemeColors,
  type ExplorerMeta,
  type ExplorerProps,
} from '../../kit';
import shared from '../_dynamics/shared.module.css';
import { analyse, arms, circlesFor, decodeCurve, encodeCurve, normalise, perimeter, resample, synthesise, type Point, type Series } from './fourier';
import { drawScene, drawStroke, planeView, toPlane } from './scene';
import { SHAPES, type ShapeId } from './shapes';

export const meta: ExplorerMeta = {
  title: 'Fourier epicycle explorer',
  summary: 'Draw any closed shape and watch circles, each turning on the rim of the one before, draw it again.',
  aspect: '4 / 3',
};

const COLOURS = { ink: '--stage-ink', muted: '--stage-ink-muted', circle: SERIES[0], trace: SERIES[1] } as const;
const SPEEDS = [0.25, 0.5, 1, 2, 4] as const;
const SECONDS = 12;
const MAX_CIRCLES = 500;
const START = 0.12;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const percent = (v: number) => (v < 0.00005 ? '0.00' : (100 * v).toFixed(2));
const samplesOf = (id: ShapeId) => resample(normalise(SHAPES.find((s) => s.id === id)!.points()))!;

export default function EpicycleExplorer(_props: ExplorerProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const { ref: canvasRef, metrics, metricsRef, get2d } = useHiDPICanvas();
  const theme = useThemeColors(COLOURS);
  const playback = usePlayback({ autoplay: true });

  const [shape, setShape] = useState<ShapeId | null>('cat');
  const [samples, setSamples] = useState<Point[]>(() => samplesOf('cat'));
  const [circles, setCircles] = useState(40);
  const [showCircles, setShowCircles] = useState(true);
  const [showOriginal, setShowOriginal] = useState(true);
  const [follow, setFollow] = useState(false);
  const [message, setMessage] = useState('');
  const time = useRef(START);
  const stroke = useRef<Point[] | null>(null);

  const series = useMemo(() => analyse(samples), [samples]);
  const drawn = useMemo(() => synthesise(series, circles), [series, circles]);
  const worst = useMemo(() => samples.reduce((most, p, i) => Math.max(most, Math.hypot(p.x - drawn[i]!.x, p.y - drawn[i]!.y)), 0), [samples, drawn]);

  // ---- picture ---------------------------------------------------------------------------------------
  const render = useCallback(() => {
    const ctx = get2d();
    const { width, height } = metricsRef.current;
    if (!ctx || !theme.ready || width === 0) return;
    if (stroke.current) drawStroke(ctx, width, height, stroke.current, theme.colors);
    else drawScene(ctx, width, height, { series, circles, drawn, original: samples, t: time.current, show: { circles: showCircles, original: showOriginal, follow } }, theme.colors);
  }, [get2d, metricsRef, theme, series, circles, drawn, samples, showCircles, showOriginal, follow]);
  useEffect(render, [render, metrics]);

  useAnimationLoop(
    ({ dt }) => {
      if (stroke.current) return;
      time.current = (time.current + (dt * playback.speedRef.current) / SECONDS) % 1;
      render();
    },
    { running: playback.playing, target: stageRef },
  );

  // ---- curves ----------------------------------------------------------------------------------------
  const choose = (id: ShapeId) => {
    setShape(id);
    setSamples(samplesOf(id));
    setMessage('');
    time.current = START;
  };
  const takeDrawing = useCallback((points: readonly Point[]) => {
    const next = resample(points);
    if (!next) return;
    setShape(null);
    setSamples(next);
    setMessage('');
    time.current = 0;
  }, []);
  useShareState(
    'drawing',
    () => (shape === null ? encodeCurve(samples) : null),
    (text) => {
      const points = decodeCurve(text);
      if (points) takeDrawing(points);
    },
    1,
  );
  const keep = (n: number) => setCircles(clamp(Math.round(n), 1, MAX_CIRCLES));

  // ---- pointer and keys ------------------------------------------------------------------------------
  const at = (event: { clientX: number; clientY: number }, el: HTMLElement): Point => {
    const box = el.getBoundingClientRect();
    const p = toPlane(planeView(box.width, box.height), event.clientX - box.left, event.clientY - box.top);
    return { x: clamp(p.x, -2.5, 2.5), y: clamp(p.y, -1.6, 1.6) };
  };
  const onPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (event.button !== 0 || !event.isPrimary) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    stroke.current = [at(event, event.currentTarget)];
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const line = stroke.current;
    if (!line || !event.isPrimary) return;
    const p = at(event, event.currentTarget);
    const last = line[line.length - 1]!;
    if (Math.hypot(p.x - last.x, p.y - last.y) < 0.008) return;
    line.push(p);
    render();
  };
  const finish = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const line = stroke.current;
    if (!line || !event.isPrimary) return;
    stroke.current = null;
    if (event.type === 'pointerup' && line.length >= 3 && perimeter(line) > 0.4) {
      setFollow(false);
      takeDrawing(normalise(line));
    } else {
      if (event.type === 'pointerup') setMessage('Hold and draw a larger shape; its ends are joined for you.');
      render();
    }
  };
  const restart = () => {
    time.current = 0;
    render();
  };
  const step = () => {
    time.current = (time.current + 0.01) % 1;
    render();
  };
  const onKeyDown = (event: ReactKeyboardEvent<HTMLCanvasElement>) => {
    const table: Record<string, () => void> = { ArrowUp: () => keep(circles + 1), ArrowDown: () => keep(circles - 1), PageUp: () => keep(circles * 2), PageDown: () => keep(circles / 2), ' ': playback.toggle, r: restart };
    const run = table[event.key];
    if (run) {
      event.preventDefault();
      run();
    }
  };

  const left = series.left[circles]!;
  const name = shape ? `the shape “${SHAPES.find((s) => s.id === shape)!.label}”` : 'your drawing';
  return (
    <ExplorerFrame
      title={meta.title}
      summary={meta.summary}
      stage={
        <Stage label="Rotating circles that draw a curve" containerRef={stageRef} aspect="4 / 3" touch="capture" snapshotName="fourier-epicycles">
          <canvas
            ref={canvasRef}
            className={`${shared.canvas} ${shared.crosshair}`}
            role="img"
            tabIndex={0}
            aria-label={`${circles} rotating circles draw ${name} with a typical error of ${percent(left)} percent. Draw a shape with the pointer, or press the up and down arrow keys to change the number of circles.`}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={finish}
            onPointerCancel={finish}
            onKeyDown={onKeyDown}
          />
        </Stage>
      }
      transport={<Transport playing={playback.playing} onPlayPause={playback.toggle} onStep={step} onReset={restart} speed={playback.speed} onSpeedChange={playback.setSpeed} speeds={SPEEDS} subject="drawing" />}
      hud={[
        { label: 'Circles', value: String(circles) },
        { label: 'Typical error', value: percent(left), unit: '%' },
      ]}
      formulas={<Formula tex={String.raw`z(t) = \sum_k c_k\, e^{2\pi i k t}, \qquad c_k = \frac1N \sum_{n=0}^{N-1} z_n\, e^{-2\pi i k n / N}`} />}
      legend={
        <Legend
          items={[
            { label: 'drawn by the circles', color: `var(${SERIES[1]})` },
            { label: 'original', color: 'var(--stage-ink-muted)' },
            { label: 'circles', color: `var(${SERIES[0]})` },
          ]}
        />
      }
      controls={
        <>
          <Presets items={SHAPES} value={shape} onChange={choose} label="Shapes" />
          <p className={shared.presetNote} role="status">
            {message || (shape === null ? 'This is your drawing. Draw again to replace it.' : 'Or draw your own shape on the picture.')}
          </p>
          <PanelSection title="Circles">
            <Slider label="Number of circles" tex="n" value={circles} onChange={keep} min={1} max={MAX_CIRCLES} step={1} decimals={0} log hint="The largest ones are kept." />
          </PanelSection>
          <PanelSection title="Show" defaultOpen={false} summary={follow ? 'following the pen' : 'whole curve'}>
            <Toggle label="Circles" checked={showCircles} onChange={setShowCircles} />
            <Toggle label="Original curve" checked={showOriginal} onChange={setShowOriginal} />
            <Toggle label="Follow the pen, 7 times closer" checked={follow} onChange={setFollow} />
          </PanelSection>
        </>
      }
      readouts={
        <>
          <Readouts label="Accuracy">
            <Readout label="Worst error" value={percent(worst)} unit="%" note="of half the curve’s larger side" />
            <Readout label="For 5% error" value={String(circlesFor(series, 0.05))} unit="circles" />
            <Readout label="For 1% error" value={String(circlesFor(series, 0.01))} unit="circles" />
          </Readouts>
          <Spectrum series={series} circles={circles} />
        </>
      }
      model={
        <>
          <p className={shared.formulaCaption}>Parseval’s theorem: the error is the size of the circles that were left out.</p>
          <div className={shared.formulaRow} role="group" aria-label="Error" tabIndex={0}>
            <Formula tex={String.raw`\text{error}^2 = \frac1N \sum_n \lvert z_n - \tilde z_n \rvert^2 = \sum_{k\ \text{left out}} \lvert c_k \rvert^2`} />
          </div>
        </>
      }
      about="A point of the plane is a complex number, so a closed curve is a periodic complex signal, and its Fourier coefficients are circles: radius |c|, starting angle arg c, k turns per round (negative means clockwise). The curve is first cut into 1,024 equal steps, so the pen moves at a steady speed. Sharp corners need many small, fast circles; smooth curves need few."
      keys={[
        { keys: 'Pointer', action: 'Draw a shape (touch: drag)' },
        { keys: ['↑', '↓'], action: 'One circle more or less' },
        { keys: ['PgUp', 'PgDn'], action: 'Twice or half as many' },
        { keys: 'Space', action: 'Play or pause' },
        { keys: 'R', action: 'Start the curve again' },
        { keys: 'F', action: 'Full screen' },
      ]}
    />
  );
}

/** Radii of the slow circles by their turns, on a logarithmic scale; the ones in use are filled in. */
function Spectrum({ series, circles }: { series: Series; circles: number }) {
  const reach = 16;
  const bars = series.terms.map((t, rank) => ({ ...t, used: rank < circles })).filter((t) => Math.abs(t.turns) <= reach);
  const height = (r: number) => Math.max(0, 60 * (1 + Math.log10(Math.max(r, 1e-9)) / 4));
  return (
    <figure className={shared.chartBlock}>
      <figcaption className={shared.chartTitle}>Radius by turns per round, logarithmic; faint bars are left out</figcaption>
      <svg viewBox="0 0 330 82" role="img" aria-label={`Bar chart of the radii of the circles that turn up to ${reach} times. The largest turns ${series.terms[0]!.turns} times.`}>
        {bars.map((b) => (
          <rect key={b.turns} x={161 + 9.6 * b.turns} y={62 - height(b.radius)} width="7" height={height(b.radius)} fill="var(--domain-1)" fillOpacity={b.used ? 1 : 0.25} />
        ))}
        <line x1="0" x2="330" y1="62.5" y2="62.5" stroke="var(--color-border-strong)" />
        {[-16, -8, 0, 8, 16].map((k) => (
          <text key={k} x={164.5 + 9.6 * k} y="78" fontSize="12" textAnchor="middle" fill="var(--color-fg-muted)">
            {k < 0 ? `−${-k}` : k}
          </text>
        ))}
      </svg>
    </figure>
  );
}

// ---- static picture shown before the explorer loads (rendered on the server) --------------------

/** The cat, half drawn by 40 circles. */
export function Fallback() {
  const samples = samplesOf('cat');
  const series = analyse(samples);
  const t = 0.62;
  const joints = arms(series, 40, t);
  const path = (points: readonly Point[]) => points.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(3)} ${(-p.y).toFixed(3)}`).join('');
  const drawn = synthesise(series, 40, 256);
  const pen = joints[joints.length - 1]!;
  return (
    <svg className={shared.fallbackSvg} viewBox="-2 -1.5 4 3" preserveAspectRatio="xMidYMid meet" role="img" aria-label="The outline of a cat, partly drawn in orange by a chain of blue circles">
      <g fill="none" strokeLinejoin="round" strokeLinecap="round">
        <path d={`${path(samples.filter((_, i) => i % 8 === 0))}Z`} stroke="var(--stage-ink-muted)" strokeOpacity="0.55" strokeWidth="0.012" />
        <path d={path(drawn.slice(0, Math.round(t * 256) + 1))} stroke="var(--domain-2)" strokeWidth="0.028" />
        {joints.slice(0, 16).map((p, i) => (
          <circle key={i} cx={p.x.toFixed(3)} cy={(-p.y).toFixed(3)} r={series.terms[i]!.radius.toFixed(3)} stroke="var(--domain-1)" strokeOpacity="0.6" strokeWidth="0.01" />
        ))}
        <path d={path(joints)} stroke="var(--stage-ink)" strokeWidth="0.01" />
      </g>
      <circle cx={pen.x.toFixed(3)} cy={(-pen.y).toFixed(3)} r="0.035" fill="var(--domain-2)" />
    </svg>
  );
}
