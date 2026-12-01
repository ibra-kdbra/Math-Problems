/**
 * Chaos equations explorer: the same quadratic maps, six-letter codes, adaptive time step and colours
 * as Math_Chaos/Chaos-Equations. The iterates of every value of t are drawn as WebGL2 points into a
 * fading image, with additive glow.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import {
  Button,
  ButtonRow,
  ControlGroup,
  ExplorerFrame,
  Formula,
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
  useSampler,
  useThemeColors,
  type ExplorerMeta,
  type ExplorerProps,
} from '../../kit';
import { PresetList } from '../_dynamics/PresetList';
import { mulberry32 } from '../_dynamics/rng';
import shared from '../_dynamics/shared.module.css';
import { NO_WEBGL, useGL2 } from '../_dynamics/useGL2';
import {
  CODE_LENGTH,
  ITERATIONS,
  SUB_STEPS,
  T_END,
  T_START,
  Simulation,
  componentTex,
  decode,
  drag,
  encode,
  fitView,
  hsv,
  initialScreen,
  makeBuffers,
  randomMap,
  zoomAt,
  type Coefficients,
  type Screen,
  GOLDEN_CONJUGATE,
} from './chaos';
import { ChaosRenderer } from './render';

export const meta: ExplorerMeta = {
  title: 'Chaos equations explorer',
  summary:
    'Random quadratic maps of the plane with a time parameter t. For every t the map is iterated 800 times from (t, t) and each iterate is drawn in its own colour while t sweeps from -3 to 3. Every equation has a six-letter code.',
  aspect: '4 / 3',
};

interface Preset {
  id: string;
  name: string;
  note: string;
  code: string;
  t: number;
}

const PRESETS: Preset[] = [
  { id: 'sjzoah', name: 'SJZOAH', note: 'The equation of the project screenshot, starting at t = -0.346.', code: 'SJZOAH', t: -0.346 },
  { id: 'mmpmmv', name: 'MMPMMV', note: 'The swap x′ = y, y′ = x: every orbit stays bounded, so all 800 iterates of every t are drawn.', code: 'MMPMMV', t: -3 },
  { id: 'kn-kmo', name: 'KN_KMO', note: 'A bounded attractor around t = 2 that folds over itself.', code: 'KN_KMO', t: 1.9 },
  { id: 'kneomq', name: 'KNEOMQ', note: 'A thin, bent attractor that opens as t grows.', code: 'KNEOMQ', t: -1.2 },
  { id: 'dpddd', name: 'DPDDD_', note: 'Smooth curves near t = -1 that break into a cloud.', code: 'DPDDD_', t: -1.2 },
];

const TRAILS = [
  { value: 'short', label: 'Short (fade 0.80)', fade: 0.8 },
  { value: 'long', label: 'Long (fade 0.96)', fade: 0.96 },
  { value: 'permanent', label: 'Permanent', fade: 1 },
  { value: 'none', label: 'None', fade: 0 },
] as const;
type TrailMode = (typeof TRAILS)[number]['value'];

const DOT_SIZES = [
  { value: 1, label: '1 px (square)' },
  { value: 3, label: '3 px' },
  { value: 10, label: '10 px' },
] as const;

const SPEEDS = [0.1, 0.25, 0.5, 1, 2, 5, 10] as const;
const SPEC = { bg: '--stage-bg' } as const;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export default function ChaosEquationsExplorer(_props: ExplorerProps) {
  const first = PRESETS[0]!;
  const stageRef = useRef<HTMLDivElement | null>(null);
  const { ref: canvasRef, metrics, metricsRef } = useHiDPICanvas();
  const theme = useThemeColors(SPEC, stageRef);
  const themeRef = useRef(theme);
  themeRef.current = theme;
  const { rendererRef, status, version } = useGL2(canvasRef, (gl) => new ChaosRenderer(gl));

  const playback = usePlayback({ autoplay: true });
  const [equation, setEquation] = useState<{ code: string; map: Coefficients }>(() => ({ code: first.code, map: decode(first.code)! }));
  const [preset, setPreset] = useState<string | null>(first.id);
  const [trails, setTrails] = useState<TrailMode>('long');
  const [dotSize, setDotSize] = useState<number>(3);
  const [round, setRound] = useState(true);
  const [glow, setGlow] = useState(false);
  const [hideTransient, setHideTransient] = useState(false);
  const [auto, setAuto] = useState(true);
  const [reverse, setReverse] = useState(false);
  const [draft, setDraft] = useState(first.code);
  const [draftError, setDraftError] = useState('');
  const [saved, setSaved] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [nonce, setNonce] = useState(0);

  const sim = useRef<Simulation | null>(null);
  if (!sim.current) {
    sim.current = new Simulation();
    sim.current.setMap(equation.map, first.t);
  }
  const buffers = useRef(makeBuffers());
  const screen = useRef<Screen>(initialScreen(0, 0));
  const rand = useRef<(() => number) | null>(null);
  const hue = useRef(0.08);
  const subSteps = useRef(SUB_STEPS);
  const simMs = useRef(0);
  const dotCount = useRef(0);
  const keyReverse = useRef(false);
  const dragging = useRef(false);
  const random = () => (rand.current ??= mulberry32((Math.random() * 2 ** 32) >>> 0))();

  const cfg = useRef({ trails, dotSize, round, glow, hideTransient, auto, reverse });
  cfg.current = { trails, dotSize, round, glow, hideTransient, auto, reverse };
  const paused = !playback.playing;

  const loadMap = useCallback((map: Coefficients, t: number) => {
    sim.current!.setMap(map, t);
    hue.current = random();
    setEquation({ code: encode(map), map });
    setDraft(encode(map));
    setDraftError('');
    rendererRef.current?.clear();
    setNonce((n) => n + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Simulates one frame of sub-steps and draws it. */
  const runFrame = useCallback(
    (redraw = false) => {
      const clearFirst = redraw;
      const r = rendererRef.current;
      const m = metricsRef.current;
      const s = sim.current!;
      if (!r || m.width === 0 || !themeRef.current.ready) return;
      const c = cfg.current;
      const scr = screen.current;
      scr.width = m.width;
      scr.height = m.height;
      if (clearFirst) r.clear();
      const t0 = performance.now();
      // A redraw (resize, option change, scrubbing while paused) shows the frame at t without moving t on.
      const savedT = s.sweep.t;
      const savedStep = s.sweep.step;
      const direction: 1 | -1 = c.reverse || keyReverse.current ? -1 : 1;
      s.step(scr, { hideTransient: c.hideTransient, direction, speed: playback.speedRef.current, subSteps: Math.round(subSteps.current) }, buffers.current, () => {
        if (redraw || !cfg.current.auto) return null;
        const next = randomMap(random);
        hue.current = random();
        setEquation({ code: encode(next), map: next });
        setDraft(encode(next));
        setPreset(null);
        return next;
      });
      if (redraw) {
        s.sweep.t = savedT;
        s.sweep.step = savedStep;
        s.forget();
      }
      const ms = performance.now() - t0;
      simMs.current += (ms - simMs.current) * 0.15;
      if (simMs.current > 7) subSteps.current = Math.max(60, subSteps.current * 0.92);
      else if (simMs.current < 4) subSteps.current = Math.min(SUB_STEPS, subSteps.current * 1.04);
      dotCount.current = buffers.current.count;
      const fade = TRAILS.find((x) => x.value === c.trails)!.fade;
      const bg = themeRef.current.colors.bg;
      r.frame(buffers.current.dots, buffers.current.count, {
        width: m.width,
        height: m.height,
        dpr: m.dpr,
        dotSize: c.dotSize,
        round: c.round,
        glow: c.glow,
        fade: clearFirst ? 1 : fade,
        hue: hue.current,
        bg: [bg.r / 255, bg.g / 255, bg.b / 255],
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const ticking = useAnimationLoop(() => runFrame(), { running: playback.playing && status === 'ready', target: stageRef, fps: 60 });

  // Size, first frame and redraw after a resize or a new context.
  useEffect(() => {
    const r = rendererRef.current;
    if (!r || metrics.width === 0 || !theme.ready) return;
    const scr = screen.current;
    if (scr.width === 0) screen.current = initialScreen(metrics.width, metrics.height);
    else {
      scr.scale *= Math.min(metrics.width, metrics.height) / Math.min(scr.width, scr.height);
      scr.width = metrics.width;
      scr.height = metrics.height;
    }
    r.resize(metrics.pixelWidth, metrics.pixelHeight);
    sim.current!.forget();
    if (!ticking) runFrame(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, metrics.pixelWidth, metrics.pixelHeight, theme.ready]);

  // Redraw while paused after anything that changes the picture.
  useEffect(() => {
    if (!ticking && status === 'ready') runFrame(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nonce, trails, dotSize, round, glow, hideTransient]);

  const viewChanged = useCallback(() => {
    sim.current!.forget();
    rendererRef.current?.clear();
    if (!playback.playingRef.current) setNonce((n) => n + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- view: drag, wheel, pinch, keyboard ----------------------------------------------------
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef(0);
  const localPoint = (el: HTMLElement, e: { clientX: number; clientY: number }) => {
    const rect = el.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };
  const zoomBy = useCallback(
    (factor: number, x?: number, y?: number) => {
      const scr = screen.current;
      zoomAt(scr, x ?? scr.width / 2, y ?? scr.height / 2, factor);
      scr.scale = clamp(scr.scale, 2, 1e7);
      viewChanged();
    },
    [viewChanged],
  );
  const resetView = useCallback(() => {
    const m = metricsRef.current;
    screen.current = initialScreen(m.width, m.height);
    viewChanged();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewChanged]);
  const centre = useCallback(() => {
    const m = metricsRef.current;
    const fit = fitView(buffers.current.sample, buffers.current.sampleCount, m.width, m.height);
    if (!fit) {
      setNote('There are not enough points on the plane to centre the view.');
      return;
    }
    Object.assign(screen.current, fit);
    setNote('View centred on the points.');
    viewChanged();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewChanged]);

  const onPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, localPoint(e.currentTarget, e));
    dragging.current = true;
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()] as [{ x: number; y: number }, { x: number; y: number }];
      pinch.current = Math.hypot(a.x - b.x, a.y - b.y);
    }
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    const next = localPoint(e.currentTarget, e);
    pointers.current.set(e.pointerId, next);
    if (pointers.current.size === 1) {
      drag(screen.current, next.x - prev.x, next.y - prev.y);
      viewChanged();
    } else if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()] as [{ x: number; y: number }, { x: number; y: number }];
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch.current > 0) zoomBy(distance / pinch.current, (a.x + b.x) / 2, (a.y + b.y) / 2);
      pinch.current = distance;
    }
  };
  const onPointerUp = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    pointers.current.delete(e.pointerId);
    pinch.current = 0;
    if (pointers.current.size === 0) dragging.current = false;
  };

  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const p = localPoint(el, e);
      zoomBy(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), p.x, p.y);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [canvasRef, zoomBy]);

  const newRandom = useCallback(() => {
    setPreset(null);
    loadMap(randomMap(random), T_START);
  }, [loadMap]);

  const cycleTrails = () => setTrails((t) => TRAILS[(TRAILS.findIndex((x) => x.value === t) + 1) % TRAILS.length]!.value);
  const cycleDot = () => setDotSize((d) => DOT_SIZES[(DOT_SIZES.findIndex((x) => x.value === d) + 1) % DOT_SIZES.length]!.value);

  const onKeyDown = (e: ReactKeyboardEvent<HTMLCanvasElement>) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const pan = (dx: number, dy: number) => {
      drag(screen.current, dx, dy);
      viewChanged();
    };
    const table: Record<string, () => void> = {
      a: () => setAuto((v) => !v),
      n: newRandom,
      c: centre,
      d: cycleDot,
      o: () => setRound((v) => !v),
      b: () => setGlow((v) => !v),
      i: () => setHideTransient((v) => !v),
      t: cycleTrails,
      p: playback.toggle,
      '+': () => zoomBy(1.25),
      '=': () => zoomBy(1.25),
      '-': () => zoomBy(1 / 1.25),
      '0': resetView,
      ArrowLeft: () => pan(40, 0),
      ArrowRight: () => pan(-40, 0),
      ArrowUp: () => pan(0, 40),
      ArrowDown: () => pan(0, -40),
    };
    if (e.key === ' ') {
      e.preventDefault();
      keyReverse.current = true;
      return;
    }
    const handler = table[e.key] ?? table[e.key.toLowerCase()];
    if (handler) {
      e.preventDefault();
      handler();
    }
  };
  const onKeyUp = (e: ReactKeyboardEvent<HTMLCanvasElement>) => {
    if (e.key === ' ') keyReverse.current = false;
  };

  // ---- equation entry ------------------------------------------------------------------------
  const submitCode = () => {
    const text = draft.trim().replace(/-/g, '_');
    const map = decode(text);
    if (!map) {
      setDraftError(`A code has exactly ${CODE_LENGTH} characters, each one of _ or A to Z.`);
      return;
    }
    setPreset(PRESETS.find((p) => p.code === text.toUpperCase())?.id ?? null);
    loadMap(map, T_START);
    setAuto(false);
    setNote(`Loaded ${text.toUpperCase()}; repeating this equation.`);
  };

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(equation.code);
      setNote(`Copied ${equation.code}.`);
    } catch {
      setNote(`Select the code ${equation.code} in the box to copy it.`);
    }
  };
  const saveCode = () => {
    setSaved((list) => (list.includes(equation.code) ? list : [...list, equation.code].slice(-12)));
    setNote(`Saved ${equation.code} in this list.`);
  };

  const applyPreset = (id: string) => {
    const p = PRESETS.find((x) => x.id === id)!;
    setPreset(p.id);
    setAuto(false);
    loadMap(decode(p.code)!, p.t);
  };

  const sample = useSampler(
    () => ({ t: sim.current!.sweep.t, h: sim.current!.sweep.step, dots: dotCount.current, sub: Math.round(subSteps.current), ms: simMs.current }),
    { hz: 8, active: ticking, deps: [nonce] },
  );

  const setT = (v: number) => {
    sim.current!.sweep.restart(v);
    sim.current!.forget();
    rendererRef.current?.clear();
    setNonce((n) => n + 1);
  };

  const xTex = useMemo(() => String.raw`x' = ${componentTex(equation.map, 0)}`, [equation]);
  const yTex = useMemo(() => String.raw`y' = ${componentTex(equation.map, 1)}`, [equation]);
  const general = String.raw`\begin{aligned}x' &= \sum_{k=1}^{9} a_k m_k, \quad y' = \sum_{k=1}^{9} b_k m_k\\ m &= (x^2,\ y^2,\ t^2,\ xy,\ xt,\ yt,\ x,\ y,\ t)\end{aligned}`;

  return (
    <ExplorerFrame
      title={meta.title}
      summary={meta.summary}
      formulas={
        <>
          <div className={shared.formulaStack}>
            <p className={shared.formulaCaption}>
              Coefficients <Formula tex={String.raw`a_k, b_k \in \{-1, 0, 1\}`} />: <Formula tex={String.raw`3^{18} = 387\,420\,489`} /> equations
            </p>
            <Formula tex={general} display />
          </div>
          <div className={shared.formulaStack}>
            <p className={shared.formulaCaption}>
              Code {equation.code}: the map <Formula tex="F_t" />, iterated from <Formula tex="(t, t)" />
            </p>
            <Formula tex={xTex} />
            <Formula tex={yTex} />
          </div>
        </>
      }
      stage={
        <Stage
          label="Chaos equation: coloured iterates of a quadratic map as the time parameter sweeps"
          containerRef={stageRef}
          className={shared.plate}
          aspect="4 / 3"
          narrowAspect="1 / 1"
          snapshotName={`chaos-equation-${equation.code}`}
          overlay={status === 'unsupported' || status === 'failed' ? NO_WEBGL : paused && !ticking ? 'Paused: press Play to sweep t.' : undefined}
        >
          <canvas
            ref={canvasRef}
            className={`${shared.canvas} ${shared.grab}`}
            role="img"
            tabIndex={0}
            aria-label={`Iterates of the equation ${equation.code} drawn as coloured dots. Drag to pan, scroll or plus and minus to zoom, space held plays t backwards.`}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onDoubleClick={resetView}
            onKeyDown={onKeyDown}
            onKeyUp={onKeyUp}
          />
        </Stage>
      }
      transport={
        <Transport
          playing={playback.playing}
          onPlayPause={playback.toggle}
          onStep={() => runFrame(false)}
          onReset={() => setT(T_START)}
          speed={playback.speed}
          onSpeedChange={playback.setSpeed}
          speeds={SPEEDS}
          subject="sweep of t"
        />
      }
      readouts={
        <Readouts label="Live values">
          <Readout label="Code" value={equation.code} />
          <Readout label="Time" tex="t" value={sample.t} decimals={4} note={`sweeps from ${T_START} to ${T_END}`} />
          <Readout label="Step" tex="h" value={sample.h.toExponential(2)} note="adaptive: about one pixel of motion per sub-step" />
          <Readout label="Dots on screen" value={sample.dots.toLocaleString('en-GB')} note={`${sample.sub} values of t per frame, ${ITERATIONS} iterates each`} />
          <Readout label="Simulation" value={sample.ms.toFixed(1)} unit="ms per frame" />
        </Readouts>
      }
      controls={
        <>
          <ControlGroup title="Equation">
            <PresetList items={PRESETS.map(({ id, name, note }) => ({ id, name, note }))} active={preset} onPick={applyPreset} label="Equation presets" />
            <form
              className={shared.field}
              onSubmit={(e) => {
                e.preventDefault();
                submitCode();
              }}
            >
              <label className={shared.fieldLabel} htmlFor="chaos-code">
                Six-letter code
              </label>
              <input
                id="chaos-code"
                className={shared.textInput}
                value={draft}
                maxLength={CODE_LENGTH}
                spellCheck={false}
                autoComplete="off"
                autoCapitalize="characters"
                aria-invalid={draftError ? true : undefined}
                aria-describedby="chaos-code-help"
                onChange={(e) => {
                  setDraft(e.target.value);
                  setDraftError('');
                }}
              />
              <p id="chaos-code-help" className={draftError ? shared.error : shared.hintText}>
                {draftError || '_ and A to Z, case does not matter; a typed - means _. Loading repeats that equation.'}
              </p>
              <ButtonRow>
                <Button type="submit" variant="primary" size="sm">
                  Load code
                </Button>
                <Button size="sm" onClick={newRandom} aria-keyshortcuts="N">
                  New random equation
                </Button>
              </ButtonRow>
            </form>
            <ButtonRow>
              <Button size="sm" onClick={copyCode}>
                Copy code
              </Button>
              <Button size="sm" onClick={saveCode}>
                Save code
              </Button>
            </ButtonRow>
            {saved.length > 0 && (
              <ul className={shared.chips} aria-label="Saved codes">
                {saved.map((code) => (
                  <li key={code}>
                    <button
                      type="button"
                      className={shared.chip}
                      aria-pressed={code === equation.code}
                      onClick={() => {
                        setPreset(null);
                        setAuto(false);
                        loadMap(decode(code)!, T_START);
                      }}
                    >
                      {code}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <Toggle label="A new random equation after each sweep" checked={auto} onChange={setAuto} hint={auto ? 'Automatic mode (A).' : 'Repeat mode (R): the same equation sweeps again.'} />
          </ControlGroup>
          <ControlGroup title="Time">
            <Slider label="Time" tex="t" value={clamp(sample.t, T_START, T_END)} onChange={setT} min={T_START} max={T_END} step={0.001} decimals={3} hint="Drag to jump to any value of t." />
            <Toggle label="Play t backwards" checked={reverse} onChange={setReverse} hint="Holding Space on the picture does the same; the reverse pass shows exactly the same frames." />
          </ControlGroup>
          <ControlGroup title="Drawing">
            <Select label="Trails" value={trails} options={TRAILS.map(({ value, label }) => ({ value, label }))} onChange={setTrails} />
            <Select label="Dot size" value={dotSize} options={DOT_SIZES.map(({ value, label }) => ({ value, label }))} onChange={setDotSize} />
            <Toggle label="Round, anti-aliased dots" checked={round} onChange={setRound} />
            <Toggle label="Additive glow" checked={glow} onChange={setGlow} hint="Overlapping dots add their colours up towards white." />
            <Toggle label="Hide the first 100 iterates" checked={hideTransient} onChange={setHideTransient} />
          </ControlGroup>
          <ControlGroup title="View">
            <ButtonRow>
              <Button size="sm" onClick={centre} aria-keyshortcuts="C">
                Centre on the points
              </Button>
              <Button size="sm" onClick={resetView}>
                Reset the view
              </Button>
              <Button size="sm" onClick={() => zoomBy(1.25)} label="Zoom in" icon="zoom-in" />
              <Button size="sm" onClick={() => zoomBy(1 / 1.25)} label="Zoom out" icon="zoom-out" />
            </ButtonRow>
          </ControlGroup>
        </>
      }
      footer={
        <>
          <p role="status" aria-live="polite" className={shared.hintText}>
            {note}
          </p>
          <p>
            Colours: iterate <Formula tex="n" /> has hue <Formula tex={String.raw`(h_0 + n\varphi) \bmod 1`} /> with <Formula tex={String.raw`\varphi = (\sqrt5 - 1)/2 \approx ${GOLDEN_CONJUGATE.toFixed(4)}`} />, so neighbouring iterates always differ clearly. Step: <Formula tex={String.raw`h' = \operatorname{clamp}\!\left(\min\!\left(\tfrac{h}{m},\ 1.05\,h\right),\ 10^{-7}s,\ 10^{-5}s\right)`} /> where <Formula tex="m" /> is the largest on-screen
            motion (pixels) of an iterate and <Formula tex="s" /> the speed. An orbit past <Formula tex={String.raw`10^{6}`} /> is dropped.
          </p>
          <p className={shared.keys}>
            With the picture focused: <kbd>A</kbd> automatic, <kbd>N</kbd> new equation, <kbd>C</kbd> centre, <kbd>D</kbd> dot size, <kbd>O</kbd> round dots, <kbd>B</kbd> glow, <kbd>I</kbd> transient, <kbd>T</kbd> trails, <kbd>P</kbd> pause, hold <kbd>Space</kbd> to play backwards, <kbd>+</kbd> <kbd>-</kbd> zoom, arrows pan, <kbd>0</kbd> reset,{' '}
            <kbd>F</kbd> fullscreen. Drag to pan, scroll or pinch to zoom.
          </p>
        </>
      }
    />
  );
}

// ---- static picture shown before the explorer loads (rendered on the server) --------------------

/** The equation SJZOAH at t = -0.346 and a few hundred neighbouring values of t, as an SVG. */
export function Fallback() {
  const map = decode('SJZOAH')!;
  const sim = new Simulation();
  sim.setMap(map, -0.346);
  const buffers = makeBuffers(120);
  const W = 160;
  const H = 100;
  sim.step({ ...initialScreen(W, H), scale: 21 }, { hideTransient: false, direction: 1, speed: 6, subSteps: 120 }, buffers);
  const dots: { x: number; y: number; fill: string }[] = [];
  const stride = Math.max(1, Math.floor(buffers.count / 700));
  for (let k = 0; k < buffers.count; k += stride) {
    const [r, g, b] = hsv(0.08 + GOLDEN_CONJUGATE * buffers.dots[3 * k + 2]!, 0.75, 1);
    dots.push({ x: buffers.dots[3 * k]!, y: buffers.dots[3 * k + 1]!, fill: `rgb(${Math.round(r * 255)} ${Math.round(g * 255)} ${Math.round(b * 255)})` });
  }
  return (
    <svg className={shared.fallbackSvg} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" style={{ colorScheme: 'dark' }} role="img" aria-label="The chaos equation SJZOAH at t = -0.346: a cloud of coloured dots, one colour per iterate">
      <rect width={W} height={H} fill="var(--stage-bg)" />
      {dots.map((d, i) => (
        <circle key={i} cx={d.x.toFixed(1)} cy={d.y.toFixed(1)} r="0.55" fill={d.fill} fillOpacity="0.85" />
      ))}
    </svg>
  );
}
