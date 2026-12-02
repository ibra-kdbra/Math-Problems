/**
 * Particle life explorer: coloured particle types on a torus that attract or repel each other
 * according to an editable matrix, with the project's force laws, matrix presets and scenes. The
 * physics runs in a Web Worker with a cell grid; WebGL2 draws the particles and their trails.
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
  Select,
  SERIES,
  Slider,
  Stage,
  Toggle,
  Transport,
  useAnimationLoop,
  useHiDPICanvas,
  usePlayback,
  useThemeColors,
  useWorker,
  type ExplorerMeta,
  type ExplorerProps,
} from '../../kit';
import { mulberry32 } from '../_dynamics/rng';
import { Segmented } from '../_dynamics/Segmented';
import shared from '../_dynamics/shared.module.css';
import { useCoarsePointer } from '../_dynamics/useCoarsePointer';
import { NO_WEBGL, useGL2 } from '../_dynamics/useGL2';
import {
  DEFAULT_PARAMS,
  LAWS,
  Life,
  MATRIX_PRESETS,
  PALETTES,
  makeMatrix,
  radial,
  tangential,
  typeColour,
  hasTangential,
  type Brush,
  type Config,
  type LawId,
  type LayoutId,
  type MatrixPresetId,
  type Params,
} from './life';
import type { LifeIn, LifeOut } from './life.worker';
import styles from './life.module.css';
import { MatrixEditor, type ClickMode } from './MatrixEditor';
import { LifeRenderer, MAX_TYPES } from './render';

export const meta: ExplorerMeta = {
  title: 'Particle life explorer',
  summary: 'Coloured particles pull on or push away from each other by a matrix of numbers. Click a cell and watch chains, cells and creatures appear.',
  aspect: '1 / 1',
};

type StyleId = 'disc' | 'glow' | 'speed';

interface Scene {
  id: string;
  name: string;
  note: string;
  count: number;
  types: number;
  seed: number;
  matrix: MatrixPresetId;
  layout: LayoutId;
  params: Partial<Params>;
  style: StyleId;
  trails: number;
  palette: string;
}

const SCENES: Scene[] = [
  { id: 'cells', name: 'Cells', note: 'Cells with membranes: strong self-attraction, mild dislike of the others.', count: 6000, types: 6, seed: 3, matrix: 'cells', layout: 'uniform', params: {}, style: 'disc', trails: 0, palette: 'hue-wheel' },
  { id: 'chains', name: 'Chains', note: 'Worm-like chains of beads: each type binds to its neighbours.', count: 6000, types: 8, seed: 1, matrix: 'chains', layout: 'uniform', params: { rmax: 0.035 }, style: 'glow', trails: 0, palette: 'hue-wheel' },
  { id: 'snakes', name: 'Snakes', note: 'Small creatures that crawl: each type follows the next.', count: 6000, types: 6, seed: 2, matrix: 'snakes', layout: 'uniform', params: {}, style: 'disc', trails: 0, palette: 'hue-wheel' },
  { id: 'hunters', name: 'Hunters', note: 'A cycle of predators and prey, drawn with trails.', count: 6000, types: 5, seed: 11, matrix: 'predator-prey', layout: 'uniform', params: {}, style: 'speed', trails: 0.8, palette: 'hue-wheel' },
  { id: 'comets', name: 'Comets', note: 'Directed chains crawl along their length, leaving streaks.', count: 6000, types: 6, seed: 4, matrix: 'chains-2', layout: 'uniform', params: {}, style: 'speed', trails: 0.9, palette: 'hue-wheel' },
  { id: 'beads', name: 'Beads', note: 'A symmetric matrix settles into still strings of beads.', count: 6000, types: 7, seed: 21, matrix: 'symmetric', layout: 'uniform', params: { halfLife: 0.02 }, style: 'glow', trails: 0, palette: 'hue-wheel' },
  { id: 'rings', name: 'Rings', note: 'Concentric colour blobs from a ring start, in Okabe-Ito colours.', count: 6000, types: 7, seed: 31, matrix: 'chains-3', layout: 'ring', params: {}, style: 'disc', trails: 0, palette: 'okabe-ito' },
];

const SPEEDS = [0.5, 1, 2, 4] as const;
const SPEC = { bg: '--stage-bg', cink: '--color-fg', cmuted: '--color-fg-muted', cgrid: '--color-border', pos: SERIES[0], neg: SERIES[1], zero: '--color-fg-subtle' } as const;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const fmtCount = (n: number) => n.toLocaleString('en-GB');

export default function ParticleLifeExplorer(_props: ExplorerProps) {
  const first = SCENES[0]!;
  const stageRef = useRef<HTMLDivElement | null>(null);
  const { ref: canvasRef, metrics, metricsRef } = useHiDPICanvas();
  const lawCanvas = useHiDPICanvas();
  const theme = useThemeColors(SPEC, stageRef);
  const themeRef = useRef(theme);
  themeRef.current = theme;
  const chartTheme = useThemeColors(SPEC);
  const { rendererRef, status, version } = useGL2(canvasRef, (gl) => new LifeRenderer(gl));
  const playback = usePlayback({ autoplay: true });

  const [scene, setScene] = useState<string | null>(first.id);
  const [count, setCount] = useState(first.count);
  const [types, setTypes] = useState(first.types);
  const [seed, setSeed] = useState(first.seed);
  const [layout, setLayout] = useState<LayoutId>(first.layout);
  const [matrixPreset, setMatrixPreset] = useState<MatrixPresetId>(first.matrix);
  const [matrix, setMatrix] = useState<number[]>(() => Array.from(makeMatrix(first.matrix, first.types, mulberry32(first.seed))));
  const [params, setParams] = useState<Params>({ ...DEFAULT_PARAMS, ...first.params });
  const [palette, setPalette] = useState(first.palette);
  const [look, setLook] = useState<StyleId>(first.style);
  const [size, setSize] = useState(4);
  const [trails, setTrails] = useState(first.trails);
  const [clickMode, setClickMode] = useState<ClickMode>('add');
  const [tool, setTool] = useState<'push' | 'pull'>('push');
  const [configVersion, setConfigVersion] = useState(0);
  const [note, setNote] = useState('');

  const latest = useRef<LifeOut | null>(null);
  const inflight = useRef(false);
  const dirty = useRef(false);
  const accumulator = useRef(0);
  const brush = useRef<{ x: number; y: number; down: boolean }>({ x: 0.5, y: 0.5, down: false });
  const [stats, setStats] = useState({ stepMs: 0, time: 0, grid: 0, meanSpeed: 0, count: 0, steps: 0 });
  const prerollDone = useRef(false);
  const lastStats = useRef(0);

  const colors = useMemo(() => Array.from({ length: Math.min(types, MAX_TYPES) }, (_, i) => typeColour(palette, i, types)), [palette, types]);
  const colorsRef = useRef(colors);
  colorsRef.current = colors;
  const cfg = useRef({ params, look, size, trails, count, types, tool });
  cfg.current = { params, look, size, trails, count, types, tool };
  const matrixArray = useMemo(() => Float32Array.from(matrix), [matrix]);

  const worker = useWorker<LifeIn, LifeOut>(() => new Worker(new URL('./life.worker.ts', import.meta.url), { type: 'module' }));

  const draw = useCallback(() => {
    const r = rendererRef.current;
    const m = metricsRef.current;
    const res = latest.current;
    const th = themeRef.current;
    if (!r || !res || m.width === 0 || !th.ready) return;
    const c = cfg.current;
    const bg = th.colors.bg;
    r.draw(res.data, res.count, {
      width: m.width,
      height: m.height,
      dpr: m.dpr,
      size: c.size * (Math.min(m.width, m.height) / 700 < 0.6 ? 0.75 : 1),
      colors: colorsRef.current,
      bg: [bg.r / 255, bg.g / 255, bg.b / 255],
      persistence: c.trails,
      glow: c.look === 'glow',
      speedMode: c.look === 'speed',
    });
  }, [metricsRef, rendererRef]);

  const requestFrame = useCallback(
    (steps: number) => {
      if (inflight.current) return;
      inflight.current = true;
      const b = brush.current;
      const strength = cfg.current.tool === 'push' ? 40 : -40;
      const brushArg: Brush | null = b.down ? { x: b.x, y: b.y, radius: 0.09, strength } : null;
      worker
        .request<LifeOut>({ op: 'step', steps, brush: brushArg })
        .then((res) => {
          latest.current = res;
          dirty.current = true;
          inflight.current = false;
          const now = performance.now();
          if (now - lastStats.current > 150 || !playback.playingRef.current) {
            lastStats.current = now;
            setStats({ stepMs: res.stepMs, time: res.time, grid: res.grid, meanSpeed: res.meanSpeed, count: res.count, steps: res.steps });
          }
          if (!playback.playingRef.current) draw();
        })
        .catch(() => {
          inflight.current = false;
        });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [worker.request, draw],
  );

  // New world: whenever the configuration or the matrix preset changes.
  const configKey = `${count}|${types}|${seed}|${layout}|${configVersion}`;
  const matrixRef = useRef(matrixArray);
  matrixRef.current = matrixArray;
  const paramsRef = useRef(params);
  paramsRef.current = params;
  useEffect(() => {
    if (!worker.ready) return;
    const config: Config = { count, types, seed, layout };
    worker.post({ op: 'config', config, matrix: matrixRef.current, params: paramsRef.current });
    rendererRef.current?.reset();
    inflight.current = false;
    const preroll = !playback.playingRef.current && !prerollDone.current;
    prerollDone.current = true;
    requestFrame(preroll ? 260 : 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [worker.ready, configKey, status === 'ready']);
  useEffect(() => {
    if (worker.ready) worker.post({ op: 'matrix', matrix: matrixArray });
  }, [matrixArray, worker]);
  useEffect(() => {
    if (worker.ready) worker.post({ op: 'params', params });
  }, [params, worker]);

  // Size of the trail image, and a redraw after resize, theme or look changes.
  useEffect(() => {
    const r = rendererRef.current;
    if (!r || metrics.width === 0) return;
    r.resize(metrics.pixelWidth, metrics.pixelHeight);
    draw();
  }, [version, metrics.pixelWidth, metrics.pixelHeight, draw, rendererRef]);
  useEffect(() => {
    rendererRef.current?.reset();
    draw();
  }, [look, size, trails === 0, palette, theme.scheme, theme.ready, draw, rendererRef]);

  useAnimationLoop(
    () => {
      accumulator.current += playback.speedRef.current;
      const steps = Math.floor(accumulator.current);
      accumulator.current -= steps;
      if (steps > 0) requestFrame(steps);
      if (dirty.current) {
        dirty.current = false;
        draw();
      }
    },
    { running: playback.playing && status === 'ready', target: stageRef, fps: 60 },
  );

  // ---- pointer: drag to push or pull particles -------------------------------------------------------
  const world = (e: { clientX: number; clientY: number }, el: HTMLElement) => {
    const b = el.getBoundingClientRect();
    const s = Math.min(b.width, b.height);
    return { x: clamp((e.clientX - b.left - (b.width - s) / 2) / s, 0, 1), y: clamp((e.clientY - b.top - (b.height - s) / 2) / s, 0, 1) };
  };
  const onPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    Object.assign(brush.current, world(e, e.currentTarget), { down: true });
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (brush.current.down) Object.assign(brush.current, world(e, e.currentTarget));
  };
  const onPointerUp = () => {
    brush.current.down = false;
  };

  // ---- actions ---------------------------------------------------------------------------------------
  const applyScene = (id: string) => {
    const s = SCENES.find((x) => x.id === id)!;
    setScene(s.id);
    setCount(s.count);
    setTypes(s.types);
    setSeed(s.seed);
    setLayout(s.layout);
    setMatrixPreset(s.matrix);
    setMatrix(Array.from(makeMatrix(s.matrix, s.types, mulberry32(s.seed))));
    setParams({ ...DEFAULT_PARAMS, ...s.params });
    setPalette(s.palette);
    setLook(s.style);
    setTrails(s.trails);
    setConfigVersion((v) => v + 1);
    setNote(`Scene: ${s.name}.`);
  };
  const regenerate = (preset: MatrixPresetId, n = types, s = seed + 1) => {
    setScene(null);
    setMatrixPreset(preset);
    setSeed(s);
    setMatrix(Array.from(makeMatrix(preset, n, mulberry32(s * 7919 + 13))));
    setNote(`New ${preset} matrix.`);
  };
  const changeTypes = (n: number) => {
    setScene(null);
    setTypes(n);
    setMatrix(Array.from(makeMatrix(matrixPreset, n, mulberry32(seed * 7919 + 13))));
  };
  const editCell = (row: number, col: number, value: number) => {
    setScene(null);
    setMatrix((m) => {
      const next = m.slice();
      next[row * types + col] = value;
      return next;
    });
  };
  const symmetrize = () => {
    setMatrix((m) => {
      const next = m.slice();
      for (let i = 0; i < types; i++)
        for (let j = i + 1; j < types; j++) {
          const v = Math.round(((m[i * types + j]! + m[j * types + i]!) / 2) * 10) / 10;
          next[i * types + j] = v;
          next[j * types + i] = v;
        }
      return next;
    });
    setNote('Matrix symmetrised: forces are now mutual.');
  };
  const reset = () => {
    setConfigVersion((v) => v + 1);
  };
  const edit = <K extends keyof Params>(key: K) => (v: Params[K]) => {
    setScene(null);
    setParams((p) => ({ ...p, [key]: v }));
  };

  const onKeyDown = (e: ReactKeyboardEvent<HTMLCanvasElement>) => {
    const table: Record<string, () => void> = {
      ' ': playback.toggle,
      m: () => regenerate('random'),
      r: reset,
    };
    const h = table[e.key];
    if (h) {
      e.preventDefault();
      h();
    }
  };

  // ---- the force law chart ---------------------------------------------------------------------------
  useEffect(() => {
    const ctx = lawCanvas.get2d();
    const m = lawCanvas.metricsRef.current;
    const t = chartTheme;
    if (!ctx || !t.ready || m.width === 0) return;
    const c = t.colors;
    const W = m.width;
    const H = m.height;
    ctx.clearRect(0, 0, W, H);
    const pad = { l: 34, r: 10, t: 8, b: 22 };
    const pw = W - pad.l - pad.r;
    const ph = H - pad.t - pad.b;
    const yMax = 2;
    const toX = (r: number) => pad.l + r * pw;
    const toY = (f: number) => pad.t + ((yMax - clamp(f, -yMax, yMax)) / (2 * yMax)) * ph;
    ctx.font = '12px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = c.cmuted.css;
    ctx.strokeStyle = c.cgrid.css;
    ctx.lineWidth = 1;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (const v of [-2, -1, 0, 1, 2]) {
      const y = Math.round(toY(v)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(pad.l, y);
      ctx.lineTo(pad.l + pw, y);
      ctx.stroke();
      ctx.fillText(String(v), pad.l - 5, y);
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (const v of [0, 0.5, 1]) ctx.fillText(v === 0 ? '0' : v === 1 ? '1' : '0.5', toX(v), pad.t + ph + 4);
    ctx.fillText('r = d / rmax', pad.l + pw / 2 + 40, pad.t + ph + 4);
    // repulsion core
    ctx.fillStyle = c.cgrid.alpha(0.35);
    ctx.fillRect(toX(0), pad.t, params.beta * pw, ph);
    ctx.save();
    ctx.beginPath();
    ctx.rect(pad.l, pad.t, pw, ph);
    ctx.clip();
    const curve = (a: number, fn: (r: number, a: number) => number, colour: string, dash: number[], width: number) => {
      ctx.setLineDash(dash);
      ctx.strokeStyle = colour;
      ctx.lineWidth = width;
      ctx.beginPath();
      for (let i = 0; i <= 200; i++) {
        const r = Math.max(i / 200, 0.0001);
        const x = toX(r);
        const y = toY(fn(r, a));
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    };
    for (const [a, colour] of [[1, c.pos.css], [0, c.zero.css], [-1, c.neg.css]] as const) {
      curve(a, (r, av) => radial(params.law, r, av, params.beta), colour, [], 2);
      if (hasTangential(params.law)) curve(a, (r, av) => tangential(params.law, r, av, params.beta), colour, [4, 3], 1.4);
    }
    ctx.restore();
    ctx.setLineDash([]);
  }, [lawCanvas, chartTheme, params.law, params.beta, lawCanvas.metrics]);

  const law = LAWS.find((l) => l.id === params.law)!;
  const grid = Math.max(1, Math.min(512, Math.floor(1 / params.rmax)));
  const coarse = useCoarsePointer();
  const lookLabel = look === 'disc' ? 'Disc' : look === 'glow' ? 'Glow' : 'Speed';

  return (
    <ExplorerFrame
      title={meta.title}
      summary={meta.summary}
      stage={
        <Stage
          label="Particle life: coloured particles attracting and repelling each other on a torus"
          containerRef={stageRef}
          className={shared.plate}
          aspect="1 / 1"
          maxHeight="80vh"
          touch="capture"
          snapshotName="particle-life"
          overlay={status === 'unsupported' || status === 'failed' ? NO_WEBGL : coarse ? `Drag to ${tool === 'push' ? 'push' : 'pull'} particles. Scroll from outside the picture.` : undefined}
        >
          <canvas
            ref={canvasRef}
            className={`${shared.canvas} ${shared.crosshair}`}
            role="img"
            tabIndex={0}
            aria-label={`${fmtCount(count)} particles of ${types} types. Drag over the picture to ${tool === 'push' ? 'push' : 'pull'} particles; Space plays or pauses.`}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onKeyDown={onKeyDown}
          />
        </Stage>
      }
      transport={
        <Transport
          playing={playback.playing}
          onPlayPause={playback.toggle}
          onStep={() => requestFrame(1)}
          onReset={reset}
          speed={playback.speed}
          onSpeedChange={playback.setSpeed}
          speeds={SPEEDS}
          subject="simulation"
        />
      }
      hud={[
        { label: 'Particles', value: fmtCount(stats.count || count) },
        { label: 'Simulated time', value: stats.time, decimals: 2, unit: 's' },
        { label: 'Mean speed', value: stats.meanSpeed, decimals: 3 },
      ]}
      formulas={<Formula tex={String.raw`\mathbf v_i \leftarrow 2^{-\Delta t/t_{1/2}}\mathbf v_i + k\,r_{\max}\Delta t\sum_{j} F(r_{ij}, M_{t_i t_j})\,\hat{\mathbf u}_{ij},\qquad \mathbf x_i \leftarrow \mathbf x_i + \mathbf v_i\Delta t`} />}
      controls={
        <>
          <Presets label="Scenes" items={SCENES.map(({ id, name, note }) => ({ id, label: name, hint: note }))} value={scene} onChange={applyScene} />
          <PanelSection title="Matrix">
            <MatrixEditor matrix={matrix} types={types} colors={colors} mode={clickMode} onEdit={editCell} />
            <Segmented
              label="A click on a cell changes it by"
              value={clickMode}
              options={[
                { value: 'add', label: '+0.2' },
                { value: 'subtract', label: '−0.2' },
                { value: 'zero', label: 'Zero' },
              ]}
              onChange={setClickMode}
            />
            <ButtonRow>
              <Button size="sm" onClick={() => regenerate(matrixPreset)} aria-keyshortcuts="M">
                New matrix
              </Button>
              <Button size="sm" onClick={symmetrize}>
                Make symmetric
              </Button>
              <Button size="sm" onClick={reset} aria-keyshortcuts="R">
                Scatter again
              </Button>
            </ButtonRow>
            <p role="status" aria-live="polite" className={shared.note}>
              {note}
            </p>
          </PanelSection>
          <PanelSection title="Physics" defaultOpen={false} summary={law.name}>
            <Select label="Force law" value={params.law} options={LAWS.map((l) => ({ value: l.id, label: l.name }))} onChange={(v: LawId) => edit('law')(v)} />
            <Slider label="Interaction radius" tex="r_{\max}" value={params.rmax} onChange={edit('rmax')} min={0.01} max={0.12} step={0.001} decimals={3} unit="of the world" />
            <Slider label="Repulsion radius" tex="\beta" value={params.beta} onChange={edit('beta')} min={0.05} max={0.9} step={0.01} />
            <Slider label="Friction half-life" tex="t_{1/2}" value={params.halfLife} onChange={edit('halfLife')} min={0.005} max={1} step={0.001} log unit="s" decimals={3} hint="Short: calm patterns. Long: lively." />
            <Slider label="Force scale" tex="k" value={params.forceScale} onChange={edit('forceScale')} min={0} max={200} step={1} decimals={0} unit="1/s²" />
            <Toggle label="Wrap around (a torus)" checked={params.wrap} onChange={edit('wrap')} />
            <figure className={shared.chartBlock}>
              <figcaption className={shared.chartTitle}>Force law “{law.name}” against r = d / r_max; shaded: the core, r &lt; β</figcaption>
              <div className={styles.lawChart}>
                <canvas ref={lawCanvas.ref} className={shared.chartCanvas} role="img" aria-label={`Force law ${law.name} as a function of the scaled distance, for matrix entries +1, 0 and -1. ${law.note}`} />
              </div>
              <Legend
                label="Matrix entry"
                items={[
                  { color: `var(${SERIES[0]})`, label: 'a = +1', shape: 'line' },
                  { color: 'var(--color-fg-subtle)', label: 'a = 0', shape: 'line' },
                  { color: `var(${SERIES[1]})`, label: 'a = −1', shape: 'line' },
                ]}
              />
            </figure>
          </PanelSection>
          <PanelSection title="World" defaultOpen={false} summary={`${fmtCount(count)} · ${types} types`}>
            <Slider label="Number of particles" value={count} onChange={(v) => { setScene(null); setCount(Math.round(v / 250) * 250); }} min={500} max={20000} step={250} decimals={0} log />
            <Select label="Number of types" value={types} options={[2, 3, 4, 5, 6, 7, 8].map((n) => ({ value: n, label: String(n) }))} onChange={changeTypes} />
            <Select label="Matrix recipe" value={matrixPreset} options={MATRIX_PRESETS.map((p) => ({ value: p.id, label: p.name }))} onChange={(v) => regenerate(v)} hint="A recipe makes a new matrix; the particles keep moving." />
            <Select label="Starting layout" value={layout} options={[{ value: 'uniform', label: 'Uniform' }, { value: 'centered', label: 'Centred blob' }, { value: 'disc', label: 'Disc' }, { value: 'ring', label: 'Ring' }]} onChange={(v: LayoutId) => { setScene(null); setLayout(v); }} />
            <Select label="Pointer drag" value={tool} options={[{ value: 'push', label: 'Pushes particles away' }, { value: 'pull', label: 'Pulls particles in' }]} onChange={setTool} />
          </PanelSection>
          <PanelSection title="Look" defaultOpen={false} summary={lookLabel}>
            <Select label="Palette" value={palette} options={PALETTES.map((p) => ({ value: p.id, label: p.name }))} onChange={setPalette} />
            <Select label="Particle style" value={look} options={[{ value: 'disc', label: 'Disc' }, { value: 'glow', label: 'Glow (additive)' }, { value: 'speed', label: 'Speed (fast ones turn white)' }]} onChange={setLook} />
            <Slider label="Particle size" value={size} onChange={setSize} min={2} max={10} step={0.5} unit="px" decimals={1} />
            <Slider label="Trail persistence" value={trails} onChange={setTrails} min={0} max={0.98} step={0.01} hint="0 means no trails." />
          </PanelSection>
        </>
      }
      readouts={
        <Readouts label="Live values">
          <Readout label="Physics" value={stats.stepMs.toFixed(2)} unit="ms per step" note={`${grid} × ${grid} cell grid in a worker`} />
          <Readout label="Steps" value={fmtCount(stats.steps)} note={`step ${params.dt} s, ${types} types`} />
        </Readouts>
      }
      model={
        <>
          <p className={shared.formulaCaption}>Force on i from a neighbour j at distance d &lt; r_max, with r = d / r_max (classic law).</p>
          <div className={shared.formulaRow} role="group" aria-label="Classic force law" tabIndex={0}>
            <Formula tex={String.raw`F(r, a) = \begin{cases} \dfrac{r}{\beta} - 1 & r < \beta \\[1mm] a\left(1 - \dfrac{\lvert 2r - 1 - \beta\rvert}{1 - \beta}\right) & \beta \le r < 1 \\[1mm] 0 & r \ge 1 \end{cases}\qquad a = M_{t_i t_j}`} display />
          </div>
        </>
      }
      about="A grid of cells at least r_max wide limits each particle to its 3 × 3 neighbourhood. A symmetric matrix makes pair forces cancel (Newton's third law), so patterns settle. An asymmetric one lets a pair run off together, which is where moving creatures come from."
      keys={[
        { keys: 'Drag', action: 'Push or pull particles' },
        { keys: ['Shift', 'Right-click'], action: 'Matrix cell: subtract 0.2' },
        { keys: ['Alt', 'Middle-click'], action: 'Matrix cell: set to zero' },
        { keys: 'Space', action: 'Play or pause' },
        { keys: 'M', action: 'New matrix' },
        { keys: 'R', action: 'Scatter again' },
        { keys: 'F', action: 'Full screen' },
      ]}
    />
  );
}

// ---- static picture shown before the explorer loads (rendered on the server) --------------------

/** A small world after a few simulated seconds, as an SVG. */
export function Fallback() {
  const life = new Life();
  const scene = SCENES[0]!;
  const count = 520;
  life.params = { ...DEFAULT_PARAMS, rmax: DEFAULT_PARAMS.rmax * Math.sqrt(scene.count / count) };
  life.configure({ count, types: scene.types, seed: scene.seed, layout: 'uniform' }, makeMatrix(scene.matrix, scene.types, mulberry32(scene.seed)));
  for (let i = 0; i < 260; i++) life.step();
  return (
    <svg className={shared.fallbackSvg} viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice" role="img" aria-label="Coloured particles gathered into small round cells">
      <rect width="100" height="100" fill="var(--stage-bg)" style={{ colorScheme: 'dark' }} />
      {Array.from({ length: life.count }, (_, i) => {
        const [r, g, b] = typeColour('hue-wheel', life.type[i]!, scene.types);
        return <circle key={i} cx={(life.x[i]! * 100).toFixed(1)} cy={(life.y[i]! * 100).toFixed(1)} r="0.9" fill={`rgb(${Math.round(r * 255)} ${Math.round(g * 255)} ${Math.round(b * 255)})`} />;
      })}
    </svg>
  );
}
