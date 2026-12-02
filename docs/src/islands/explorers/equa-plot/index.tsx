/**
 * Equa Plot explorer: the project's formula language (comparisons, logic, conditionals, variables, loops,
 * sum/avg/..., parameters) and its sampler. Curves are resampled for every view: one sample per pixel,
 * domain edges and jumps found by bisection, midpoint refinement to half a pixel, so they stay smooth at
 * any zoom and break at poles instead of being joined by false vertical lines.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import {
  Button,
  ButtonRow,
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
  useHiDPICanvas,
  useSampler,
  useThemeColors,
  type ExplorerMeta,
  type ExplorerProps,
} from '../../kit';
import { TextField } from '../_shared/TextField';
import shared from '../_shared/shared.module.css';
import { DockTools } from '../_shared/StageView';
import { clamp, drawAxes, fromPx, short, toPx, type View2D } from '../_shared/plot';
import { compile, describeError, isValidParameterName, type Compiled, type Parameter } from './language';
import { DERIVATIVE_JUMP_RESOLUTION, centralDifference, robustYRange, sampleFunction, type Polyline } from './sampling';
import styles from './equa-plot.module.css';

export const meta: ExplorerMeta = {
  title: 'Equa Plot explorer',
  summary: 'Plot formulas in the project’s own language, with sliders for parameters. Every view is resampled, so curves stay smooth and break at poles.',
  aspect: '4 / 3',
};

interface FnState {
  id: number;
  text: string;
  visible: boolean;
  deriv: boolean;
}

interface ParamState extends Parameter {
  min: number;
  max: number;
}

interface Example {
  id: string;
  name: string;
  hint: string;
  formulas: string[];
  params?: ParamState[];
  view?: [number, number, number, number];
}

const EXAMPLES: Example[] = [
  { id: 'sinc', name: 'sinc and tan', hint: 'tan breaks at every pole.', formulas: ['sin(x)/x', 'tan(x)'] },
  { id: 'piecewise', name: 'Piecewise', hint: 'A conditional and floor.', formulas: ['x < 0 ? -x : x^2', 'floor(x)'], view: [-4, 4, -2, 6] },
  { id: 'params', name: 'Parameters', hint: 'a and b get sliders.', formulas: ['a*sin(b*x)'], params: [{ name: 'a', value: 2, min: -4, max: 4 }, { name: 'b', value: 0.5, min: 0.1, max: 6 }], view: [-10, 10, -5, 5] },
  { id: 'fourier', name: 'Fourier sum', hint: 'A for loop adds five odd harmonics.', formulas: ['s := 0; for (var k := 1; k <= 9; k += 2) s += sin(k*x)/k; s'], view: [-8, 8, -2, 2] },
  { id: 'newton', name: 'Newton loop', hint: 'Twenty Newton steps against sqrt.', formulas: ['g := x; for (var i := 0; i < 20; i += 1) g := (g + x/g)/2; g', 'sqrt(x)'], view: [-1, 9, -1, 4] },
  { id: 'gamma', name: 'Gamma', hint: 'The gamma function with its poles.', formulas: ['gamma(x)'], view: [-5, 5, -6, 6] },
  { id: 'switch', name: 'Switch', hint: 'A switch statement and sum().', formulas: ['switch { case x < -2: -1; case x < 2: x/2; default: 1; }', 'sum(1, 2, x)'], view: [-6, 6, -3, 4] },
  { id: 'gap', name: 'Gap by if', hint: 'An if without else leaves a gap.', formulas: ['if (x > 0) log(x);', 'sqrt(1 - x^2)'], view: [-3, 5, -3, 3] },
  { id: 'sin1x', name: 'sin(1/x)', hint: 'Infinitely many oscillations at 0.', formulas: ['sin(1/x)'], view: [-0.5, 0.5, -1.5, 1.5] },
];

const SPEC = {
  ink: '--stage-ink',
  muted: '--stage-ink-muted',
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
const SERIES_KEYS = ['s0', 's1', 's2', 's3', 's4', 's5', 's6', 's7'] as const;
const MAX_FUNCTIONS = 8;
const MAX_PARAMETERS = 8;

let nextId = 1;
const makeFn = (text: string): FnState => ({ id: nextId++, text, visible: true, deriv: false });

/** A number field that keeps what you type until you press Enter or leave it. */
function NumberField({ label, value, onCommit }: { label: string; value: number; onCommit: (v: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = (text: string) => {
    const v = Number(text.replace(',', '.'));
    if (Number.isFinite(v)) onCommit(v);
    setDraft(null);
  };
  return (
    <label className={styles.numField}>
      <span className={styles.numLabel}>{label}</span>
      <input
        className={styles.numInput}
        type="text"
        inputMode="decimal"
        value={draft ?? short(value, 6)}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={(e) => draft !== null && commit(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit((e.target as HTMLInputElement).value);
          if (e.key === 'Escape') setDraft(null);
        }}
      />
    </label>
  );
}

export default function EquaPlotExplorer(_props: ExplorerProps) {
  const [fns, setFns] = useState<FnState[]>(() => EXAMPLES[0]!.formulas.map(makeFn));
  const [params, setParams] = useState<ParamState[]>([]);
  const [equal, setEqual] = useState(false);
  const [detail, setDetail] = useState(1);
  const [lineWidth, setLineWidth] = useState(2.25);
  const [newName, setNewName] = useState('');
  const [nameError, setNameError] = useState('');
  const [example, setExample] = useState<string | null>('sinc');
  const [paramsKey, setParamsKey] = useState(0);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const { ref: canvasRef, get2d, metricsRef, metrics } = useHiDPICanvas();
  const theme = useThemeColors(SPEC);
  const themeRef = useRef(theme);
  themeRef.current = theme;
  const view = useRef<View2D>({ cx: 0, cy: 0, sx: 40, sy: 40 });
  const initialised = useRef(false);
  const pieces = useRef<{ id: number; deriv: boolean; label: string; pieces: Polyline[] }[]>([]);
  const stats = useRef({ pieces: 0, evaluations: 0, ms: 0 });
  const cursor = useRef<{ x: number; px: number; py: number } | null>(null);
  const lastGood = useRef(new Map<number, (x: number) => number>());

  const parameters = useMemo<Parameter[]>(() => params.map((p) => ({ name: p.name, value: p.value })), [params]);
  const compiled = useMemo<Compiled[]>(() => fns.map((f) => compile(f.text, parameters)), [fns, parameters]);
  compiled.forEach((c, i) => {
    if (c.ok) lastGood.current.set(fns[i]!.id, c.fn);
  });

  // ---- drawing --------------------------------------------------------------------------------
  const draw = useCallback(() => {
    const ctx = get2d();
    const t = themeRef.current;
    const { width, height } = metricsRef.current;
    if (!ctx || !t.ready || width === 0) return;
    if (!initialised.current) {
      initialised.current = true;
      view.current = { cx: 0, cy: 0, sx: width / 20, sy: height / 8 };
    }
    const v = view.current;
    const c = t.colors;
    ctx.clearRect(0, 0, width, height);
    drawAxes(ctx, v, width, height, { grid: c.grid.css, axis: c.muted.css, label: c.muted.css }, { x: 'x', y: 'y' });
    const [x0, y1] = fromPx(v, width, height, 0, 0);
    const [x1, y0] = fromPx(v, width, height, width, height);
    const viewport = { xMin: x0, xMax: x1, yMin: y0, yMax: y1, widthPx: width, heightPx: height };
    const started = performance.now();
    let evaluations = 0;
    let count = 0;
    const out: typeof pieces.current = [];
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, width, height);
    ctx.clip();
    // Derivative overlays first, so that the functions stay on top.
    for (const pass of [true, false]) {
      fns.forEach((f, i) => {
        const fn = lastGood.current.get(f.id);
        if (!fn || !f.visible || (pass && !f.deriv)) return;
        if (pass) {
          const sampled = sampleFunction((x) => centralDifference(fn, x), viewport, { samplesPerPixel: detail, jumpResolution: DERIVATIVE_JUMP_RESOLUTION });
          out.push({ id: f.id, deriv: true, label: `f${i + 1}'`, pieces: sampled.pieces });
          evaluations += sampled.evaluations;
          count += sampled.pieces.length;
          strokePieces(ctx, v, width, height, sampled.pieces, c[SERIES_KEYS[i % 8]!].css, lineWidth * 0.75, [6, 4]);
        } else {
          const sampled = sampleFunction(fn, viewport, { samplesPerPixel: detail });
          out.push({ id: f.id, deriv: false, label: `f${i + 1}`, pieces: sampled.pieces });
          evaluations += sampled.evaluations;
          count += sampled.pieces.length;
          strokePieces(ctx, v, width, height, sampled.pieces, c[SERIES_KEYS[i % 8]!].css, lineWidth, []);
        }
      });
    }
    ctx.restore();
    pieces.current = out;
    stats.current = { pieces: count, evaluations, ms: performance.now() - started };
    const cur = cursor.current;
    if (cur) {
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = c.muted.css;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(Math.round(cur.px) + 0.5, 0);
      ctx.lineTo(Math.round(cur.px) + 0.5, height);
      ctx.stroke();
      ctx.restore();
      fns.forEach((f, i) => {
        const fn = lastGood.current.get(f.id);
        if (!fn || !f.visible) return;
        const y = fn(cur.x);
        if (!Number.isFinite(y)) return;
        const [px, py] = toPx(v, width, height, cur.x, y);
        ctx.fillStyle = c[SERIES_KEYS[i % 8]!].css;
        ctx.strokeStyle = c.ink.css;
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.arc(px, clamp(py, -10, height + 10), 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      });
    }
  }, [get2d, metricsRef, fns, detail, lineWidth]);

  const queued = useRef(0);
  const requestDraw = useCallback(() => {
    if (queued.current) return;
    queued.current = requestAnimationFrame(() => {
      queued.current = 0;
      draw();
    });
  }, [draw]);
  useEffect(() => () => cancelAnimationFrame(queued.current), []);
  useEffect(() => {
    draw();
  }, [draw, compiled, metrics, theme.colors, theme.scheme]);

  // ---- view -----------------------------------------------------------------------------------
  const setRange = useCallback(
    (xMin: number, xMax: number, yMin: number, yMax: number) => {
      const { width, height } = metricsRef.current;
      if (!(xMax > xMin) || !(yMax > yMin) || width === 0) return;
      view.current = { cx: (xMin + xMax) / 2, cy: (yMin + yMax) / 2, sx: width / (xMax - xMin), sy: height / (yMax - yMin) };
      requestDraw();
    },
    [metricsRef, requestDraw],
  );

  const reset = useCallback(() => {
    setRange(-10, 10, -4, 4);
    setEqual(false);
  }, [setRange]);

  const fit = useCallback(() => {
    const { width, height } = metricsRef.current;
    draw();
    const v = view.current;
    const [xMin] = fromPx(v, width, height, 0, 0);
    const [xMax] = fromPx(v, width, height, width, 0);
    const range = robustYRange(pieces.current.map((p) => p.pieces), xMin, xMax);
    if (!range) return;
    view.current = { ...v, cy: (range[0] + range[1]) / 2, sy: height / (range[1] - range[0]) };
    if (equal) view.current.sx = view.current.sy;
    requestDraw();
  }, [metricsRef, draw, equal, requestDraw]);

  const zoomAt = useCallback(
    (factor: number, px?: number, py?: number, axis: 'both' | 'x' | 'y' = 'both') => {
      const { width, height } = metricsRef.current;
      const ax = px ?? width / 2;
      const ay = py ?? height / 2;
      const v = view.current;
      const [wx, wy] = fromPx(v, width, height, ax, ay);
      const lock = equal ? 'both' : axis;
      if (lock !== 'y') v.sx = clamp(v.sx * factor, 1e-9, 1e12);
      if (lock !== 'x') v.sy = clamp(v.sy * factor, 1e-9, 1e12);
      v.cx = wx - (ax - width / 2) / v.sx;
      v.cy = wy + (ay - height / 2) / v.sy;
      requestDraw();
    },
    [metricsRef, equal, requestDraw],
  );

  const pan = useCallback(
    (dx: number, dy: number) => {
      const v = view.current;
      v.cx -= dx / v.sx;
      v.cy += dy / v.sy;
      requestDraw();
    },
    [requestDraw],
  );

  const toggleEqual = (on: boolean) => {
    setEqual(on);
    if (on) {
      const v = view.current;
      v.sy = v.sx;
      requestDraw();
    }
  };

  // pointer gestures: drag pans, wheel zooms about the cursor (over an axis, that axis only), pinch zooms,
  // shift + drag zooms into a box
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef(0);
  const box = useRef<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const [boxShown, setBoxShown] = useState<typeof box.current>(null);

  const onPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const rect = e.currentTarget.getBoundingClientRect();
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (e.shiftKey && pointers.current.size === 1) {
      box.current = { x0: e.clientX - rect.left, y0: e.clientY - rect.top, x1: e.clientX - rect.left, y1: e.clientY - rect.top };
    }
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()] as [{ x: number; y: number }, { x: number; y: number }];
      pinch.current = Math.hypot(a.x - b.x, a.y - b.y);
    }
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const { width, height } = metricsRef.current;
    const prev = pointers.current.get(e.pointerId);
    cursor.current = { x: fromPx(view.current, width, height, px, 0)[0], px, py: e.clientY - rect.top };
    if (!prev) {
      requestDraw();
      return;
    }
    const next = { x: e.clientX, y: e.clientY };
    pointers.current.set(e.pointerId, next);
    if (box.current) {
      box.current = { ...box.current, x1: px, y1: e.clientY - rect.top };
      setBoxShown(box.current);
    } else if (pointers.current.size === 1) {
      pan(next.x - prev.x, next.y - prev.y);
    } else if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()] as [{ x: number; y: number }, { x: number; y: number }];
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch.current > 0) zoomAt(distance / pinch.current, (a.x + b.x) / 2 - rect.left, (a.y + b.y) / 2 - rect.top);
      pinch.current = distance;
    }
  };
  const onPointerUp = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    pointers.current.delete(e.pointerId);
    pinch.current = 0;
    const b = box.current;
    if (b) {
      box.current = null;
      setBoxShown(null);
      const { width, height } = metricsRef.current;
      if (Math.abs(b.x1 - b.x0) > 8 && Math.abs(b.y1 - b.y0) > 8) {
        const [xa, ya] = fromPx(view.current, width, height, Math.min(b.x0, b.x1), Math.min(b.y0, b.y1));
        const [xb, yb] = fromPx(view.current, width, height, Math.max(b.x0, b.x1), Math.max(b.y0, b.y1));
        setRange(xa, xb, yb, ya);
      }
    }
  };
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      const axis = px < 48 ? 'y' : py > rect.height - 28 ? 'x' : 'both';
      zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), px, py, axis);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [canvasRef, zoomAt]);

  const onKeyDown = (e: ReactKeyboardEvent<HTMLCanvasElement>) => {
    const handled = {
      ArrowLeft: () => pan(40, 0),
      ArrowRight: () => pan(-40, 0),
      ArrowUp: () => pan(0, 40),
      ArrowDown: () => pan(0, -40),
      '+': () => zoomAt(1.2),
      '=': () => zoomAt(1.2),
      '-': () => zoomAt(1 / 1.2),
      r: reset,
      f: fit,
    }[e.key];
    if (handled) {
      e.preventDefault();
      e.stopPropagation();
      handled();
    }
  };

  // ---- live values -------------------------------------------------------------------------------
  const live = useSampler(
    () => {
      const { width, height } = metricsRef.current;
      const v = view.current;
      const [x0, y1] = fromPx(v, width, height, 0, 0);
      const [x1, y0] = fromPx(v, width, height, width, height);
      return { x0, x1, y0, y1, ...stats.current, cx: cursor.current?.x ?? null };
    },
    { hz: 6 },
  );

  const probeValues = fns.map((f, i) => {
    const fn = lastGood.current.get(f.id);
    return { i, value: fn && live.cx !== null ? fn(live.cx) : NaN, visible: f.visible };
  });

  /** The visible range right now (the readouts are only sampled a few times a second). */
  const rangeNow = () => {
    const { width, height } = metricsRef.current;
    const v = view.current;
    const [x0, y1] = fromPx(v, width, height, 0, 0);
    const [x1, y0] = fromPx(v, width, height, width, height);
    return { x0, x1, y0, y1 };
  };

  // ---- editing ----------------------------------------------------------------------------------
  const updateFn = (id: number, patch: Partial<FnState>) => setFns((list) => list.map((f) => (f.id === id ? { ...f, ...patch } : f)));
  const applyExample = (ex: Example) => {
    setExample(ex.id);
    setParamsKey((k) => k + 1);
    setFns(ex.formulas.map(makeFn));
    setParams(ex.params ?? []);
    lastGood.current.clear();
    if (ex.view) setRange(...ex.view);
    else reset();
  };

  const addParameter = () => {
    const name = newName.trim();
    if (!isValidParameterName(name)) return setNameError(`'${name}' cannot be a parameter name: use letters, digits and _, and not x, a constant, a function or a keyword.`);
    if (params.some((p) => p.name === name)) return setNameError(`There is a parameter named ${name} already.`);
    if (params.length >= MAX_PARAMETERS) return setNameError(`At most ${MAX_PARAMETERS} parameters.`);
    setParams([...params, { name, value: 1, min: -10, max: 10 }]);
    setNewName('');
    setNameError('');
  };

  const exportCsv = () => {
    const lines = ['series,piece,x,y'];
    for (const s of pieces.current) s.pieces.forEach((p, k) => p.x.forEach((x, j) => lines.push(`${s.label},${k},${x},${p.y[j]}`)));
    const url = URL.createObjectURL(new Blob([lines.join('\n') + '\n'], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'equa-plot.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  const legendItems = fns.flatMap((f, i) => {
    if (!f.visible) return [];
    const short1 = f.text.replace(/\s+/g, ' ').slice(0, 40);
    const color = `var(${SERIES[i % 8]})`;
    const items: { color: string; label: string; shape?: 'dashed' }[] = [{ color, label: `f${i + 1}(x) = ${short1}${f.text.length > 40 ? '…' : ''}` }];
    if (f.deriv) items.push({ color, label: `f${i + 1}′(x), numerical`, shape: 'dashed' });
    return items;
  });

  const live3 = probeValues.filter((p) => p.visible).slice(0, 3);
  const hudItems = [
    { label: 'x', value: live.cx === null ? '–' : short(live.cx, 5) },
    ...live3.map((p) => ({ label: `f${p.i + 1}`, value: live.cx === null ? '–' : short(p.value, 5) })),
  ];
  const paramSummary = params.length ? params.map((p) => p.name).join(', ') : 'none';

  return (
    <ExplorerFrame
      title={meta.title}
      summary={meta.summary}
      stage={
        <Stage
          label="Plot of the formulas"
          containerRef={stageRef}
          aspect="4 / 3"
          narrowAspect="4 / 5"
          snapshotName="equa-plot"
          toolbar={
            <>
              <Button size="sm" variant="ghost" icon="zoom-in" label="Zoom in" onClick={() => zoomAt(1.25)} />
              <Button size="sm" variant="ghost" icon="zoom-out" label="Zoom out" onClick={() => zoomAt(1 / 1.25)} />
            </>
          }
        >
          <canvas
            ref={canvasRef}
            className={styles.canvas}
            role="img"
            tabIndex={0}
            aria-label="Plot of the formulas. Arrow keys pan, plus and minus zoom, R resets the view and F fits it to the curves."
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onPointerLeave={() => {
              cursor.current = null;
              requestDraw();
            }}
            onDoubleClick={fit}
            onKeyDown={onKeyDown}
          />
          {boxShown && (
            <div
              aria-hidden="true"
              style={{
                position: 'absolute',
                left: Math.min(boxShown.x0, boxShown.x1),
                top: Math.min(boxShown.y0, boxShown.y1),
                width: Math.abs(boxShown.x1 - boxShown.x0),
                height: Math.abs(boxShown.y1 - boxShown.y0),
                border: '1px dashed var(--color-accent)',
                background: 'color-mix(in srgb, var(--color-accent) 12%, transparent)',
                pointerEvents: 'none',
              }}
            />
          )}
        </Stage>
      }
      transport={
        <DockTools
          label="View"
          items={[
            { label: 'Fit', text: 'Fit', onClick: fit },
            { label: 'Reset view', text: 'Reset', onClick: reset },
          ]}
        />
      }
      hud={hudItems}
      formulas={<Formula tex={String.raw`f'(x) \approx \dfrac{f(x+h)-f(x-h)}{2h},\qquad h = \varepsilon^{1/3}\max(1,|x|)`} />}
      legend={<Legend label="Functions" items={legendItems} />}
      controls={
        <>
          <Presets
            items={EXAMPLES.map(({ id, name, hint }) => ({ id, label: name, hint }))}
            value={example}
            onChange={(id) => applyExample(EXAMPLES.find((x) => x.id === id)!)}
            label="Examples"
          />
          <PanelSection title="Functions" summary={`${fns.length}`}>
            {fns.map((f, i) => {
              const c = compiled[i]!;
              return (
                <div key={f.id} className={styles.fn} style={{ ['--fn-color' as string]: `var(${SERIES[i % 8]})` }} data-hidden={!f.visible || undefined}>
                  <TextField
                    label={`f${i + 1}(x) =`}
                    name={`formula-${i + 1}`}
                    rows={f.text.includes('\n') || f.text.length > 44 ? 3 : undefined}
                    value={f.text}
                    onChange={(v) => {
                      setExample(null);
                      updateFn(f.id, { text: v });
                    }}
                    error={c.ok ? null : describeError(f.text, c.error)}
                  />
                  <div className={styles.fnTools}>
                    <Toggle label="Show" checked={f.visible} onChange={(v) => updateFn(f.id, { visible: v })} />
                    <Toggle label="Derivative" checked={f.deriv} onChange={(v) => updateFn(f.id, { deriv: v })} />
                  </div>
                  {fns.length > 1 && (
                    <Button className={styles.fnRemove} size="sm" variant="ghost" icon="close" label={`Remove f${i + 1}`} onClick={() => setFns((l) => l.filter((g) => g.id !== f.id))} />
                  )}
                </div>
              );
            })}
            <ButtonRow>
              <Button size="sm" disabled={fns.length >= MAX_FUNCTIONS} onClick={() => setFns((l) => [...l, makeFn('x')])}>
                Add function
              </Button>
              <Button size="sm" onClick={exportCsv}>
                Export CSV
              </Button>
            </ButtonRow>
          </PanelSection>
          <PanelSection key={`params-${paramsKey}`} title="Parameters" defaultOpen={params.length > 0} summary={paramSummary}>
            {params.length === 0 && <p className={styles.hintLine}>Name a value, such as a or freq, use it in a formula and its slider appears here.</p>}
            {params.map((p) => (
              <div key={p.name} className={styles.paramRow}>
                <Slider
                  label={p.name}
                  value={p.value}
                  min={p.min}
                  max={p.max}
                  step={(p.max - p.min) / 400}
                  decimals={3}
                  onChange={(v) => setParams((l) => l.map((q) => (q.name === p.name ? { ...q, value: v } : q)))}
                />
                <Button size="sm" variant="ghost" icon="close" label={`Remove parameter ${p.name}`} onClick={() => setParams((l) => l.filter((q) => q.name !== p.name))} />
              </div>
            ))}
            <div className={styles.addParam}>
              <label className={styles.numField}>
                <span className={styles.numLabel}>New parameter</span>
                <input
                  className={styles.nameInput}
                  type="text"
                  value={newName}
                  placeholder="a"
                  onChange={(e) => setNewName(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && addParameter()}
                />
              </label>
              <Button size="sm" onClick={addParameter}>
                Add parameter
              </Button>
            </div>
            {nameError && (
              <p className={shared.textError} role="status">
                {nameError}
              </p>
            )}
          </PanelSection>
          <PanelSection title="View" defaultOpen={false} summary={equal ? 'equal axes' : 'free axes'}>
            <div className={styles.numGrid}>
              <NumberField label="x min" value={live.x0} onCommit={(v) => { const r = rangeNow(); setRange(v, r.x1, r.y0, r.y1); }} />
              <NumberField label="x max" value={live.x1} onCommit={(v) => { const r = rangeNow(); setRange(r.x0, v, r.y0, r.y1); }} />
              <NumberField label="y min" value={live.y0} onCommit={(v) => { const r = rangeNow(); setRange(r.x0, r.x1, v, r.y1); }} />
              <NumberField label="y max" value={live.y1} onCommit={(v) => { const r = rangeNow(); setRange(r.x0, r.x1, r.y0, v); }} />
            </div>
            <Toggle label="Equal axes" checked={equal} onChange={toggleEqual} hint="Circles stay round." />
          </PanelSection>
          <PanelSection title="Quality" defaultOpen={false} summary={`${detail.toFixed(1)} per px, ${lineWidth} px`}>
            <Slider label="Sampling detail" value={detail} onChange={setDetail} min={0.5} max={4} step={0.1} decimals={1} unit="per pixel" log />
            <Slider label="Line width" value={lineWidth} onChange={setLineWidth} min={1} max={5} step={0.25} decimals={2} unit="px" />
          </PanelSection>
        </>
      }
      readouts={
        <Readouts label="View and sampling">
          <Readout label="x range" value={`[${short(live.x0, 5)}, ${short(live.x1, 5)}]`} />
          <Readout label="y range" value={`[${short(live.y0, 5)}, ${short(live.y1, 5)}]`} />
          <Readout label="Pieces drawn" value={live.pieces} decimals={0} note="split at poles, jumps and domain edges" />
          <Readout label="Evaluations" value={live.evaluations} decimals={0} unit={`in ${live.ms.toFixed(1)} ms`} />
        </Readouts>
      }
      model={
        <>
          <Formula display tex={String.raw`f'(x) \approx \dfrac{f(x+h)-f(x-h)}{2h},\quad h = \varepsilon^{1/3}\max(1,|x|),\ \varepsilon = 2^{-52}`} />
          <p className={styles.hintLine}>A chord is refined while the curve’s midpoint M is further from it than 0.5 px:</p>
          <Formula display tex={String.raw`d = \dfrac{\lvert (B-A)\times(M-A)\rvert}{\lVert B-A\rVert} > \tau = 0.5\ \text{px}`} />
        </>
      }
      about="Formulas use the project’s language: arithmetic, comparisons, and/or/not, c ? a : b, if and switch, variables with :=, for and while loops and about 60 functions such as sum, avg, gamma and erf. A conditional without else is NaN and leaves a gap. Every view is resampled, so curves stay smooth at any zoom and break at poles."
      keys={[
        { keys: 'Drag', action: 'Pan' },
        { keys: ['Scroll', 'Pinch'], action: 'Zoom (over an axis: that axis)' },
        { keys: ['Shift', 'Drag'], action: 'Zoom into a box' },
        { keys: 'Double-click', action: 'Fit to the curves' },
        { keys: ['←', '→', '↑', '↓'], action: 'Pan (plot focused)' },
        { keys: ['+', '-'], action: 'Zoom' },
        { keys: ['R', 'F'], action: 'Reset the view, fit the curves' },
      ]}
    />
  );
}

function strokePieces(ctx: CanvasRenderingContext2D, v: View2D, w: number, h: number, list: Polyline[], color: string, width: number, dash: number[]) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.setLineDash(dash);
  ctx.beginPath();
  for (const piece of list) {
    piece.x.forEach((x, i) => {
      const [px, py] = toPx(v, w, h, x, piece.y[i]!);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
  }
  ctx.stroke();
  ctx.setLineDash([]);
}

// ---- Static picture shown before the explorer loads (rendered on the server) ----------------------

/** sin(x)/x and tan(x) on [-10, 10], sampled by the project's own sampler: tan breaks at every pole. */
export function Fallback() {
  const c1 = compile('sin(x)/x');
  const c2 = compile('tan(x)');
  const W = 200;
  const H = 125;
  const viewport = { xMin: -10, xMax: 10, yMin: -4, yMax: 4, widthPx: W, heightPx: H };
  const paths = [c1, c2].map((c) => {
    if (!c.ok) return '';
    const s = sampleFunction(c.fn, viewport);
    return s.pieces
      .map((p) => p.x.map((x, i) => `${i === 0 ? 'M' : 'L'}${((x + 10) * (W / 20)).toFixed(1)} ${((4 - p.y[i]!) * (H / 8)).toFixed(1)}`).join(''))
      .join('');
  });
  return (
    <svg className={styles.fallbackSvg} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" role="img" aria-label="Plot of sin(x)/x and tan(x) on the interval from minus 10 to 10, tan broken at its poles">
      <g stroke="var(--stage-grid)" strokeWidth={0.6}>
        {Array.from({ length: 19 }, (_, i) => (
          <line key={`v${i}`} x1={(i + 1) * 10} y1={0} x2={(i + 1) * 10} y2={H} />
        ))}
        {Array.from({ length: 7 }, (_, i) => (
          <line key={`h${i}`} x1={0} y1={(i + 1) * (H / 8)} x2={W} y2={(i + 1) * (H / 8)} />
        ))}
      </g>
      <g stroke="var(--stage-ink-muted)" strokeWidth={0.8}>
        <line x1={0} y1={H / 2} x2={W} y2={H / 2} />
        <line x1={W / 2} y1={0} x2={W / 2} y2={H} />
      </g>
      <g fill="none" strokeWidth={1.6} strokeLinejoin="round">
        <path d={paths[1]} stroke="var(--domain-2)" />
        <path d={paths[0]} stroke="var(--domain-1)" />
      </g>
    </svg>
  );
}
