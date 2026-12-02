/**
 * Chaos Patterns explorer: the four programs of Math_Chaos/Chaos_Patterns that can run live in a page
 * (Barnsley fern, chaos-game Sierpinski gasket generalised to n vertices and any jump ratio, Burning Ship,
 * Tinkerbell map), one tab each. Points stream in frame by frame into a pixel buffer; the Burning Ship
 * is refined from coarse blocks to single pixels.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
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
  Select,
  Slider,
  Stage,
  Toggle,
  Transport,
  useAnimationLoop,
  usePlayback,
  useReducedMotion,
  useSampler,
  useThemeColors,
  type ExplorerMeta,
  type ExplorerProps,
  type HudItem,
} from '../../kit';
import {
  FERN_MAPS,
  TINKER_DEFAULT,
  fernProbabilities,
  fixedPoint,
  similarityDimension,
  tinkerStep,
  touchingRatio,
  TINKER_START,
  type ProbabilityRule,
  type TinkerParams,
} from './chaos';
import { FernSim, GasketSim, SHIP_HOME, ShipSim, TinkerSim, type RGB, type ShipView } from './sims';
import styles from './chaos.module.css';

export const meta: ExplorerMeta = {
  title: 'Chaos patterns',
  summary: 'Four fractals from simple iterated maps, drawn live: the Barnsley fern, the chaos game, the Burning Ship and the Tinkerbell attractor.',
  aspect: '4 / 3',
};

type TabId = 'fern' | 'gasket' | 'ship' | 'tinker';
const PATTERNS: { id: TabId; label: string; name: string; hint: string }[] = [
  { id: 'fern', label: 'Fern', name: 'Barnsley fern', hint: 'Four random affine maps; no leaf is drawn on purpose.' },
  { id: 'gasket', label: 'Sierpinski', name: 'Sierpinski chaos game', hint: 'Jump part of the way to a random vertex, again and again.' },
  { id: 'ship', label: 'Burning Ship', name: 'Burning Ship', hint: 'The Mandelbrot iteration with absolute values.' },
  { id: 'tinker', label: 'Tinkerbell', name: 'Tinkerbell map', hint: 'A strange attractor: the orbit never repeats.' },
];

const RULES: { id: ProbabilityRule; label: string; hint: string }[] = [
  { id: 'project', label: 'Project', hint: '1 %, 85 %, 7 %, 7 %: the stem is rare.' },
  { id: 'equal', label: 'Equal', hint: '25 % each: the small maps are over-drawn.' },
  { id: 'area', label: 'By area', hint: 'Proportional to the area scaling |det|.' },
];

const SHAPES = [
  { id: 'triangle', label: 'Triangle', n: 3 },
  { id: 'square', label: 'Square', n: 4 },
  { id: 'pentagon', label: 'Pentagon', n: 5 },
  { id: 'hexagon', label: 'Hexagon', n: 6 },
] as const;

const ABOUT: Record<TabId, ReactNode> = {
  fern: <p>The fern is the attractor of four affine maps. Each step applies one, chosen at random with the listed probabilities, and marks the point. The tip is the fixed point of f₂ and the base of the stem that of f₁.</p>,
  gasket: (
    <p>
      For three vertices and r = 1/2 every point lies on the Sierpinski triangle after a few steps. For n vertices the copies just touch at r<sub>n</sub> (pentagon 0.618, hexagon 2/3); a smaller r leaves gaps, a larger one overlaps. The
      program rounds to integer pixels; this page keeps real coordinates.
    </p>
  ),
  ship: <p>The absolute values break the Mandelbrot set’s symmetry about the real axis. The image is drawn upright with the imaginary axis pointing down, as in the program, on the square from −2 to 2. Its 16-colour palette is interpolated by the smooth escape time.</p>,
  tinker: <p>With the project’s parameters the orbit of (−0.72, −0.64) never repeats and fills a strange attractor. Some parameters send it to infinity, and the values list says so. Colour runs from the first points to the last.</p>,
};

const THEME = {
  bg: '--stage-bg',
  ink: '--stage-ink',
  muted: '--stage-ink-muted',
  s0: SERIES[0],
  s1: SERIES[1],
  s2: SERIES[2],
  s3: SERIES[3],
  s4: SERIES[4],
  s5: SERIES[5],
  s6: SERIES[6],
  s7: SERIES[7],
  green: '--domain-6',
} as const;

const MAX_RASTER = 1100;
const FERN_PRESTEP = 250_000;
const fmt = (v: number, d = 3) => (Number.isFinite(v) ? v.toFixed(d) : '–');
const int = (n: number) => Math.round(n).toLocaleString('en-GB');
const rgbOf = (c: { r: number; g: number; b: number }): RGB => [c.r, c.g, c.b];
const lerp = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const SHIP_PLACES: { id: string; name: string; hint: string; view: ShipView }[] = [
  { id: 'whole', name: 'Whole image', hint: 'The square from −2 to 2.', view: SHIP_HOME },
  { id: 'ship', name: 'The ship', hint: 'Near −1.75 − 0.03i.', view: { cx: -1.75, cy: -0.03, half: 0.12 } },
  { id: 'hull', name: 'Mast and hull', hint: 'Half-width 0.012, near −1.762 − 0.028i.', view: { cx: -1.762, cy: -0.028, half: 0.012 } },
];

export default function ChaosPatternsExplorer(_props: ExplorerProps) {
  const [tab, setTab] = useState<TabId>('fern');
  // fern
  const [rule, setRule] = useState<ProbabilityRule>('project');
  const [byMap, setByMap] = useState(false);
  // gasket
  const [n, setN] = useState(3);
  const [jump, setJump] = useState(0.5);
  const [gasketColour, setGasketColour] = useState<'position' | 'vertex'>('position');
  // ship
  const [iterations, setIterations] = useState(300);
  const [shipView, setShipView] = useState<ShipView>(SHIP_HOME);
  // tinkerbell
  const [tinker, setTinker] = useState<TinkerParams>(TINKER_DEFAULT);
  const [capacity, setCapacity] = useState(100_000);
  // common
  const [rate, setRate] = useState(4000);
  const [nonce, setNonce] = useState(0);
  const [hinted, setHinted] = useState(false);
  // The hint is for the first seconds with a pan and zoom pattern; it also goes at the first gesture.
  useEffect(() => {
    setHinted(false);
    const id = window.setTimeout(() => setHinted(true), 7000);
    return () => window.clearTimeout(id);
  }, [tab]);
  const playback = usePlayback({ autoplay: true });
  const reduced = useReducedMotion();
  const theme = useThemeColors(THEME);
  const themeRef = useRef(theme);
  themeRef.current = theme;

  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const size = useRef({ w: 0, h: 0, cssW: 0, cssH: 0 });
  const [sized, setSized] = useState(0);
  const sim = useRef<FernSim | GasketSim | ShipSim | TinkerSim | null>(null);
  const image = useRef<ImageData | null>(null);
  const dirty = useRef(true);
  const pendingShip = useRef<ShipView | null>(null);
  const rateRef = useRef(rate);
  rateRef.current = rate;
  const shipViewRef = useRef(shipView);
  shipViewRef.current = shipView;

  // ---- canvas size -------------------------------------------------------------------------------------
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const measure = () => {
      const r = canvas.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) return;
      const dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 2));
      const k = Math.min(1, MAX_RASTER / Math.max(r.width * dpr, r.height * dpr));
      const w = Math.max(1, Math.round(r.width * dpr * k));
      const h = Math.max(1, Math.round(r.height * dpr * k));
      if (w === size.current.w && h === size.current.h) return;
      size.current = { w, h, cssW: r.width, cssH: r.height };
      canvas.width = w;
      canvas.height = h;
      setSized((s) => s + 1);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);

  // ---- create the simulation whenever its parameters change ---------------------------------------------------
  const staticFrame = reduced;
  useEffect(() => {
    const { w, h } = size.current;
    if (w === 0) return;
    let next: FernSim | GasketSim | ShipSim | TinkerSim;
    switch (tab) {
      case 'fern': {
        const s = new FernSim(w, h, rule, byMap, 1 + nonce);
        if (staticFrame && !playback.playing) s.advance(FERN_PRESTEP);
        next = s;
        break;
      }
      case 'gasket': {
        const s = new GasketSim(w, h, n, jump, gasketColour, 1 + nonce);
        if (staticFrame && !playback.playing) s.advance(150_000);
        next = s;
        break;
      }
      case 'ship': {
        const s = new ShipSim(w, h, shipViewRef.current, iterations);
        if (staticFrame && !playback.playing) s.advance(600);
        next = s;
        break;
      }
      default: {
        const s = new TinkerSim(w, h, tinker, capacity);
        if (staticFrame && !playback.playing) s.advance(capacity);
        next = s;
      }
    }
    sim.current = next;
    image.current = null;
    dirty.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, rule, byMap, n, jump, gasketColour, iterations, tinker, capacity, nonce, sized]);

  // The ship's view changes while dragging: rebuild once per frame.
  const restartShip = useCallback(() => {
    const { w, h } = size.current;
    if (w === 0) return;
    sim.current = new ShipSim(w, h, shipViewRef.current, iterations);
    dirty.current = true;
  }, [iterations]);

  // ---- painting ----------------------------------------------------------------------------------------------
  const paint = useCallback(() => {
    const canvas = canvasRef.current;
    const s = sim.current;
    const t = themeRef.current;
    if (!canvas || !s || !t.ready) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const { w, h } = size.current;
    if (!image.current || image.current.width !== w || image.current.height !== h) image.current = ctx.createImageData(w, h);
    const c = t.colors;
    const bg = rgbOf(c.bg);
    const series = [c.s0, c.s1, c.s2, c.s3, c.s4, c.s5, c.s6, c.s7].map(rgbOf);
    const dark = t.scheme === 'dark';
    if (s instanceof ShipSim) {
      image.current.data.set(s.data);
    } else if (s instanceof FernSim) {
      const palette: RGB[] = Array.from({ length: 256 }, () => rgbOf(c.green));
      const green = rgbOf(c.green);
      if (s.byMap) [0, 1, 2, 3].forEach((i) => (palette[i] = [series[4]!, green, series[0]!, series[1]!][i]!));
      else palette[1] = green;
      s.raster.toImage(image.current.data, bg, palette, 0.55);
    } else if (s instanceof GasketSim) {
      const palette: RGB[] = Array.from({ length: 256 }, (_, i) => series[i % 8]!);
      s.raster.toImage(image.current.data, bg, palette, 0.9, dark ? { mul: 0.8, add: 50 } : { mul: 0.62, add: 0 });
    } else {
      const from = series[7]!;
      const to = series[0]!;
      const palette: RGB[] = Array.from({ length: 256 }, (_, i) => lerp(from, to, i / 255));
      s.raster.toImage(image.current.data, bg, palette, 0.9);
    }
    ctx.putImageData(image.current, 0, 0);

    // Overlays: the polygon's vertices and the last jump.
    if (s instanceof GasketSim) {
      const side = Math.min(w, h);
      const offX = (w - side) / 2;
      const offY = (h - side) / 2;
      ctx.lineWidth = Math.max(1.5, w / 400);
      s.vertices.forEach((v, i) => {
        const x = offX + v.x * side;
        const y = offY + (1 - v.y) * side;
        ctx.beginPath();
        ctx.arc(x, y, Math.max(3.5, w / 150), 0, Math.PI * 2);
        ctx.fillStyle = c.bg.css;
        ctx.fill();
        ctx.strokeStyle = i === s.lastVertex ? c.s1.css : c.ink.css;
        ctx.stroke();
      });
    }
  }, []);

  const step = useCallback(
    (frameScale = 1) => {
      const s = sim.current;
      if (!s) return;
      if (pendingShip.current && tab === 'ship') {
        shipViewRef.current = pendingShip.current;
        setShipView(pendingShip.current);
        pendingShip.current = null;
        restartShip();
      }
      if (s instanceof ShipSim) {
        if (!s.done) {
          s.advance(10);
          dirty.current = true;
        }
      } else if (s instanceof TinkerSim) {
        if (s.count < s.capacity) {
          s.advance(Math.max(1, Math.round(rateRef.current * frameScale)));
          dirty.current = true;
        }
      } else {
        s.advance(Math.max(1, Math.round(rateRef.current * frameScale)));
        dirty.current = true;
      }
    },
    [restartShip, tab],
  );

  const ticking = useAnimationLoop(
    () => {
      if (playback.playing || tab === 'ship') step(playback.speedRef.current);
      if (dirty.current) {
        dirty.current = false;
        paint();
      }
    },
    { running: true, target: stageRef },
  );
  useEffect(() => {
    dirty.current = true; // a new theme repaints even while paused
  }, [theme.colors]);
  useEffect(() => {
    // Draw when paused after a parameter change or theme change.
    if (!ticking) {
      const id = requestAnimationFrame(() => paint());
      return () => cancelAnimationFrame(id);
    }
  }, [ticking, theme.colors, nonce, tab, rule, byMap, n, jump, gasketColour, iterations, tinker, capacity, sized, paint]);

  // ---- pointer interaction (Burning Ship and Tinkerbell) -------------------------------------------------------
  const drag = useRef<{ x: number; y: number; id: number } | null>(null);
  const pinch = useRef(new Map<number, { x: number; y: number }>());
  const pinchDist = useRef(0);

  const zoomBy = useCallback(
    (factor: number, fx = 0.5, fy = 0.5) => {
      const s = sim.current;
      if (tab === 'ship') {
        const v = pendingShip.current ?? shipViewRef.current;
        const { w, h } = size.current;
        const unit = (2 * v.half) / Math.min(w, h);
        const px = fx * w - w / 2;
        const py = fy * h - h / 2;
        const half = Math.min(2.5, Math.max(1e-13, v.half / factor));
        const unit2 = (2 * half) / Math.min(w, h);
        pendingShip.current = { cx: v.cx + px * unit - px * unit2, cy: v.cy + py * unit - py * unit2, half };
      } else if (s instanceof TinkerSim) {
        const before = s.view;
        const wx = before.left + fx * (before.right - before.left);
        const wy = before.top - fy * (before.top - before.bottom);
        s.zoom = Math.min(400, Math.max(0.2, s.zoom * factor));
        const after = s.view;
        // Keep the point under the pointer fixed.
        const nx = after.left + fx * (after.right - after.left);
        const ny = after.top - fy * (after.top - after.bottom);
        s.panX += wx - nx;
        s.panY += wy - ny;
        s.replot();
        dirty.current = true;
      }
    },
    [tab],
  );

  const panBy = useCallback(
    (dxPx: number, dyPx: number) => {
      const s = sim.current;
      const { w, h, cssW } = size.current;
      void cssW;
      if (tab === 'ship') {
        const v = pendingShip.current ?? shipViewRef.current;
        const unit = (2 * v.half) / Math.min(w, h);
        pendingShip.current = { ...v, cx: v.cx - dxPx * unit, cy: v.cy - dyPx * unit };
      } else if (s instanceof TinkerSim) {
        const v = s.view;
        s.panX -= (dxPx / w) * (v.right - v.left);
        s.panY += (dyPx / h) * (v.top - v.bottom);
        s.replot();
        dirty.current = true;
      }
    },
    [tab],
  );

  const interactive = tab === 'ship' || tab === 'tinker';

  const onPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!interactive) return;
    setHinted(true);
    e.currentTarget.setPointerCapture(e.pointerId);
    pinch.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch.current.size === 1) drag.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
    if (pinch.current.size === 2) {
      const [a, b] = [...pinch.current.values()] as [{ x: number; y: number }, { x: number; y: number }];
      pinchDist.current = Math.hypot(a.x - b.x, a.y - b.y);
    }
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!interactive || !pinch.current.has(e.pointerId)) return;
    pinch.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const rect = canvasRef.current!.getBoundingClientRect();
    const k = size.current.w / rect.width;
    if (pinch.current.size >= 2) {
      const [a, b] = [...pinch.current.values()] as [{ x: number; y: number }, { x: number; y: number }];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinchDist.current > 0) zoomBy(dist / pinchDist.current, ((a.x + b.x) / 2 - rect.left) / rect.width, ((a.y + b.y) / 2 - rect.top) / rect.height);
      pinchDist.current = dist;
      return;
    }
    const d = drag.current;
    if (!d) return;
    panBy((e.clientX - d.x) * k, (e.clientY - d.y) * k);
    drag.current = { ...d, x: e.clientX, y: e.clientY };
  };
  const onPointerUp = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    pinch.current.delete(e.pointerId);
    pinchDist.current = 0;
    if (pinch.current.size === 0) drag.current = null;
  };
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!interactive) return;
      e.preventDefault();
      setHinted(true);
      const rect = el.getBoundingClientRect();
      zoomBy(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0018)), (e.clientX - rect.left) / rect.width, (e.clientY - rect.top) / rect.height);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [interactive, zoomBy]);

  const resetView = () => {
    if (tab === 'ship') {
      pendingShip.current = SHIP_HOME;
    } else if (sim.current instanceof TinkerSim) {
      sim.current.zoom = 1;
      sim.current.panX = 0;
      sim.current.panY = 0;
      sim.current.replot();
      dirty.current = true;
    }
  };

  const onKeyDown = (e: ReactKeyboardEvent<HTMLCanvasElement>) => {
    if (e.key === ' ') {
      e.preventDefault();
      playback.toggle();
      return;
    }
    if (!interactive) return;
    const { w } = size.current;
    const move = w * 0.1;
    const keys: Record<string, () => void> = {
      ArrowLeft: () => panBy(move, 0),
      ArrowRight: () => panBy(-move, 0),
      ArrowUp: () => panBy(0, move),
      ArrowDown: () => panBy(0, -move),
      '+': () => zoomBy(1.4),
      '=': () => zoomBy(1.4),
      '-': () => zoomBy(1 / 1.4),
      '0': resetView,
      r: resetView,
    };
    const run = keys[e.key];
    if (run) {
      e.preventDefault();
      run();
    }
  };

  // ---- readouts -----------------------------------------------------------------------------------------------------
  const live = useSampler(
    () => {
      const s = sim.current;
      if (s instanceof FernSim) return { kind: 'fern' as const, steps: s.steps, usage: [...s.usage], x: s.x, y: s.y, covered: s.raster.covered() };
      if (s instanceof GasketSim) return { kind: 'gasket' as const, steps: s.steps, covered: s.raster.covered() };
      if (s instanceof ShipSim) return { kind: 'ship' as const, progress: s.progress, evaluated: s.evaluated };
      if (s instanceof TinkerSim) return { kind: 'tinker' as const, count: s.count, diverged: s.diverged, box: s.box, zoom: s.zoom };
      return null;
    },
    { hz: 8, active: ticking, deps: [tab, nonce, sized, rule, byMap, n, jump, iterations, tinker, capacity] },
  );

  const probabilities = useMemo(() => fernProbabilities(rule), [rule]);
  const touching = touchingRatio(n);
  const dimension = similarityDimension(n, jump);
  const firstIterate = tinkerStep(TINKER_START.x, TINKER_START.y, tinker);

  const run = playback.playing;
  const shape = SHAPES.find((s) => s.n === n && Math.abs(jump - touchingRatio(s.n)) < 1e-9)?.id ?? null;
  const shipPlace = SHIP_PLACES.find((p) => Math.abs(p.view.cx - shipView.cx) < p.view.half * 1e-3 && Math.abs(p.view.cy - shipView.cy) < p.view.half * 1e-3 && Math.abs(p.view.half / shipView.half - 1) < 1e-3)?.id ?? null;
  const isProject = tinker.a === TINKER_DEFAULT.a && tinker.b === TINKER_DEFAULT.b && tinker.c === TINKER_DEFAULT.c && tinker.d === TINKER_DEFAULT.d;
  const pattern = PATTERNS.find((p) => p.id === tab)!;

  const equation = {
    fern: String.raw`p_{k+1} = f_i(p_k),\quad \Pr(i) = p_i,\quad f_i(x, y) = (ax + by + e,\ cx + dy + f)`,
    gasket: String.raw`p_{k+1} = p_k + r\,(v_i - p_k),\quad i \text{ uniform in } \{1,\dots,${n}\},\quad r = ${fmt(jump)}`,
    ship: String.raw`z_{n+1} = \bigl(|\operatorname{Re} z_n| + i\,|\operatorname{Im} z_n|\bigr)^2 + c,\quad z_0 = 0`,
    tinker: String.raw`x' = x^2 - y^2 + a x + b y,\quad y' = 2xy + c x + d y`,
  }[tab];

  const hud: HudItem[] =
    live?.kind === 'fern' || live?.kind === 'gasket'
      ? [
          { label: 'Points plotted', value: int(live.steps) },
          { label: 'Pixels touched', value: int(live.covered) },
        ]
      : live?.kind === 'ship'
        ? [
            { label: 'Progress', value: `${Math.round(live.progress * 100)} %` },
            { label: 'Half-width', value: shipView.half < 1e-3 ? shipView.half.toExponential(2) : fmt(shipView.half, 4) },
          ]
        : live?.kind === 'tinker'
          ? [
              { label: 'Orbit points', value: int(live.count) },
              { label: 'Zoom', value: `${fmt(live.zoom, 2)}×` },
            ]
          : [];

  const hint =
    !run && tab !== 'ship'
      ? 'Paused. Press Play to add points.'
      : interactive && !hinted
        ? (
            <>
              <span className={styles.hintMouse}>Drag to move · scroll to zoom</span>
              <span className={styles.hintTouch}>Drag to move, pinch to zoom. Full screen gives more room.</span>
            </>
          )
        : undefined;

  return (
    <ExplorerFrame
      title={meta.title}
      summary={meta.summary}
      formulas={<Formula tex={equation} />}
      stage={
        <Stage
          label={`${pattern.name}, drawn live`}
          aspect="4 / 3"
          narrowAspect="1 / 1"
          containerRef={stageRef}
          snapshotName={`chaos-${tab}`}
          touch={interactive ? 'capture' : 'scroll'}
          overlay={hint}
        >
          <canvas
            ref={canvasRef}
            className={styles.canvas}
            data-interactive={interactive || undefined}
            data-inset={tab !== 'ship' ? tab : undefined}
            data-tab={tab}
            role="img"
            tabIndex={0}
            aria-label={
              interactive
                ? `${pattern.name}. Drag to move, scroll or pinch to zoom, arrow keys move, plus and minus zoom, 0 resets.`
                : `${pattern.name}, points added one by one`
            }
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onDoubleClick={resetView}
            onKeyDown={onKeyDown}
          />
        </Stage>
      }
      transport={
        <Transport
          playing={run}
          onPlayPause={playback.toggle}
          onStep={() => {
            step(1);
            paint();
          }}
          onReset={() => setNonce((v) => v + 1)}
          speed={playback.speed}
          onSpeedChange={playback.setSpeed}
          subject="drawing"
        />
      }
      hud={hud}
      legend={
        tab === 'fern' ? (
          <Legend
            label="Maps"
            items={
              byMap
                ? [
                    { color: `var(${SERIES[4]})`, shape: 'square', label: 'f₁ stem' },
                    { color: 'var(--domain-6)', shape: 'square', label: 'f₂ main leaflets' },
                    { color: `var(${SERIES[0]})`, shape: 'square', label: 'f₃ left leaflet' },
                    { color: `var(${SERIES[1]})`, shape: 'square', label: 'f₄ right leaflet' },
                  ]
                : [{ color: 'var(--domain-6)', shape: 'square', label: 'Brighter where more points land' }]
            }
          />
        ) : tab === 'tinker' ? (
          <Legend label="Order" items={[{ color: `var(${SERIES[7]})`, shape: 'square', label: 'First points' }, { color: `var(${SERIES[0]})`, shape: 'square', label: 'Last points' }]} />
        ) : tab === 'gasket' ? (
          <Legend
            label="Marks"
            items={[
              { color: 'var(--stage-ink)', shape: 'dot', label: `Vertices v₁ … v${n}; ringed: the last target` },
              { color: 'var(--color-fg-muted)', shape: 'square', label: gasketColour === 'position' ? 'Colour by position' : 'Colour by last vertex' },
            ]}
          />
        ) : undefined
      }
      controls={
        <>
          <Presets label="Pattern" items={PATTERNS.map((p) => ({ id: p.id, label: p.label, hint: p.hint }))} value={tab} onChange={setTab} />
          <PanelSection title="Parameters">
            {tab === 'fern' && (
              <>
                <Presets label="Probabilities" items={RULES} value={rule} onChange={setRule} />
                <Toggle label="Colour by map" checked={byMap} onChange={setByMap} hint="Shows which map made each point." />
              </>
            )}
            {tab === 'gasket' && (
              <>
                <Presets
                  label="Shape"
                  items={SHAPES.map((s) => ({ id: s.id, label: s.label, hint: `${s.n} vertices at the gap-free ratio ${fmt(touchingRatio(s.n))}.` }))}
                  value={shape}
                  onChange={(id) => {
                    const s = SHAPES.find((x) => x.id === id)!;
                    setN(s.n);
                    setJump(touchingRatio(s.n));
                  }}
                />
                <Slider label="Number of vertices" tex="n" value={n} onChange={(v) => { setN(Math.round(v)); setJump(touchingRatio(Math.round(v))); }} min={3} max={8} step={1} decimals={0} hint="Moving it sets the gap-free ratio." />
                <Slider label="Jump ratio" tex="r" value={jump} onChange={setJump} min={0.05} max={0.95} step={0.005} decimals={3} hint="Fraction of the way to the vertex." />
                <ButtonRow>
                  <Button size="sm" onClick={() => setJump(touching)}>
                    Gap-free ratio {fmt(touching)}
                  </Button>
                </ButtonRow>
                <Select label="Colour" value={gasketColour} options={[{ value: 'position', label: 'By position (the program)' }, { value: 'vertex', label: 'By the last vertex' }]} onChange={setGasketColour} />
              </>
            )}
            {tab === 'ship' && (
              <>
                <Presets
                  label="Places"
                  items={SHIP_PLACES.map((p) => ({ id: p.id, label: p.name, hint: p.hint }))}
                  value={shipPlace}
                  onChange={(id) => {
                    pendingShip.current = SHIP_PLACES.find((p) => p.id === id)!.view;
                  }}
                />
                <Slider label="Iteration limit" value={iterations} onChange={(v) => setIterations(Math.round(v))} min={20} max={5000} step={1} log decimals={0} hint="Points that stay inside are black." />
              </>
            )}
            {tab === 'tinker' && (
              <>
                <Presets label="Parameter sets" items={[{ id: 'project', label: 'Project values', hint: 'a = 0.9, b = −0.6013, c = 2, d = 0.5.' }]} value={isProject ? 'project' : null} onChange={() => setTinker(TINKER_DEFAULT)} />
                <Slider label="Parameter a" tex="a" value={tinker.a} onChange={(v) => setTinker((p) => ({ ...p, a: v }))} min={0.5} max={1.2} step={0.001} decimals={3} />
                <Slider label="Parameter b" tex="b" value={tinker.b} onChange={(v) => setTinker((p) => ({ ...p, b: v }))} min={-1} max={0} step={0.0001} decimals={4} />
                <Slider label="Parameter c" tex="c" value={tinker.c} onChange={(v) => setTinker((p) => ({ ...p, c: v }))} min={1.2} max={2.6} step={0.001} decimals={3} />
                <Slider label="Parameter d" tex="d" value={tinker.d} onChange={(v) => setTinker((p) => ({ ...p, d: v }))} min={0.1} max={0.9} step={0.001} decimals={3} />
              </>
            )}
          </PanelSection>
          {tab === 'tinker' && (
            <PanelSection title="Orbit" defaultOpen={false} summary={`${int(capacity)} points`}>
              <Select label="Number of points" value={capacity} options={[{ value: 20_000, label: '20 000' }, { value: 100_000, label: '100 000 (the project’s)' }, { value: 500_000, label: '500 000' }]} onChange={(v) => setCapacity(Number(v))} />
            </PanelSection>
          )}
          {tab !== 'ship' && (
            <PanelSection title="Speed" defaultOpen={false} summary={`${int(rate)} per frame`}>
              <Slider label="Points per frame" value={rate} onChange={(v) => setRate(Math.round(v))} min={100} max={100000} step={100} log decimals={0} hint="Times the speed in the transport bar." />
            </PanelSection>
          )}
          {interactive && (
            <PanelSection title="View" defaultOpen={false} summary="Move, zoom">
              <div className={styles.viewPad} role="group" aria-label="Move and zoom">
                <Button icon="arrow-left" label="Move left" onClick={() => panBy(size.current.w * 0.2, 0)} />
                <Button icon="arrow-right" label="Move right" onClick={() => panBy(-size.current.w * 0.2, 0)} />
                <Button icon="arrow-up" label="Move up" onClick={() => panBy(0, size.current.h * 0.2)} />
                <Button icon="arrow-down" label="Move down" onClick={() => panBy(0, -size.current.h * 0.2)} />
                <Button icon="zoom-in" label="Zoom in" onClick={() => zoomBy(2)} />
                <Button icon="zoom-out" label="Zoom out" onClick={() => zoomBy(0.5)} />
                <Button icon="reset" label="Reset the view" onClick={resetView} />
              </div>
            </PanelSection>
          )}
        </>
      }
      readouts={
        <>
          {live?.kind === 'fern' && (
            <>
              <Readouts label="More values">
                <Readout label="Current point" value={`(${fmt(live.x, 4)}, ${fmt(live.y, 4)})`} note={`tip of the fern: fixed point of f₂ = (${fmt(fixedPoint(FERN_MAPS[1]!)[0], 4)}, ${fmt(fixedPoint(FERN_MAPS[1]!)[1], 4)})`} />
              </Readouts>
              <table className={styles.table} data-testid="fern-usage">
                <caption className="sr-only">Probability of each map and how often it was used</caption>
                <thead>
                  <tr>
                    <th scope="col">Map</th>
                    <th scope="col">Probability</th>
                    <th scope="col">Used</th>
                  </tr>
                </thead>
                <tbody>
                  {FERN_MAPS.map((m, i) => (
                    <tr key={m.name}>
                      <th scope="row" title={m.role}>
                        {m.name}
                      </th>
                      <td className={styles.mono}>{(probabilities[i]! * 100).toFixed(1)} %</td>
                      <td className={styles.mono}>{live.steps > 0 ? `${((live.usage[i]! / live.steps) * 100).toFixed(1)} %` : '–'}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <th scope="row">Σ</th>
                    <td className={styles.mono} data-testid="probability-sum">
                      {(probabilities.reduce((s, v) => s + v, 0) * 100).toFixed(1)} %
                    </td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </>
          )}
          {live?.kind === 'gasket' && (
            <Readouts label="More values">
              <Readout label="Jump ratio" tex="r" value={fmt(jump)} note={`gap-free for n = ${n}: ${fmt(touching)}`} />
              <Readout
                label="Similarity dimension"
                value={fmt(dimension, 3)}
                note={Math.abs(jump - touching) < 0.006 ? 'copies just touch: the fractal’s dimension' : jump < touching ? 'copies are separated by gaps: dust-like' : 'copies overlap: the formula overestimates'}
              />
            </Readouts>
          )}
          {live?.kind === 'ship' && (
            <Readouts label="More values">
              <Readout label="Centre" value={`${fmt(shipView.cx, 6)} ${shipView.cy < 0 ? '−' : '+'} ${fmt(Math.abs(shipView.cy), 6)}i`} />
              <Readout label="Iteration limit" value={String(iterations)} />
            </Readouts>
          )}
          {live?.kind === 'tinker' && (
            <Readouts label="More values">
              <Readout label="Orbit" value={live.diverged ? 'escaped to infinity' : 'bounded'} note={live.diverged ? 'for these parameters' : `${int(live.count)} of ${int(capacity)} points`} />
              <Readout label="Bounding box" value={`x ∈ [${fmt(live.box.minX, 2)}, ${fmt(live.box.maxX, 2)}]`} note={`y ∈ [${fmt(live.box.minY, 2)}, ${fmt(live.box.maxY, 2)}]`} />
            </Readouts>
          )}
        </>
      }
      model={
        <>
          {tab === 'fern' && (
            <>
              <Formula tex={String.raw`\begin{pmatrix}x'\\y'\end{pmatrix} = \begin{pmatrix}a&b\\c&d\end{pmatrix}\begin{pmatrix}x\\y\end{pmatrix} + \begin{pmatrix}e\\f\end{pmatrix}`} display />
              <Formula tex={String.raw`\textstyle\sum_i p_i = ${fmt(probabilities.reduce((s, v) => s + v, 0), 2)}`} />
              <table className={styles.table}>
                <caption className="sr-only">Coefficients of the four affine maps</caption>
                <thead>
                  <tr>
                    <th scope="col">Map</th>
                    <th scope="col">a b c d e f</th>
                  </tr>
                </thead>
                <tbody>
                  {FERN_MAPS.map((m) => (
                    <tr key={m.name}>
                      <th scope="row" title={m.role}>
                        {m.name}
                      </th>
                      <td className={styles.mono}>{[m.a, m.b, m.c, m.d, m.e, m.f].map((v) => (v === 0 ? '0' : String(v))).join(' ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
          {tab === 'gasket' && <Formula tex={String.raw`r_n = 1 - \dfrac{1}{2\left(1 + \sum_{k=1}^{\lfloor n/4\rfloor}\cos\frac{2\pi k}{n}\right)} = ${fmt(touching)}\ \ (n = ${n})`} display />}
          {tab === 'ship' && (
            <>
              <Formula tex={String.raw`x' = x^2 - y^2 + \operatorname{Re}c,\quad y' = 2|x||y| + \operatorname{Im}c`} />
              <Formula tex={String.raw`\nu = n + 1 - \log_2\log_2|z_n|`} />
            </>
          )}
          {tab === 'tinker' && <Formula tex={String.raw`(x_1, y_1) = (${fmt(firstIterate[0], 6)},\ ${fmt(firstIterate[1], 4)})\ \text{ from } (-0.72, -0.64)`} />}
        </>
      }
      about={ABOUT[tab]}
      keys={
        interactive
          ? [
              { keys: 'Drag', action: 'Move' },
              { keys: ['Scroll', 'Pinch'], action: 'Zoom' },
              { keys: 'Double-click', action: 'Reset the view' },
              { keys: ['←', '→', '↑', '↓'], action: 'Move (picture focused)' },
              { keys: ['+', '-'], action: 'Zoom' },
              { keys: '0', action: 'Reset the view' },
              { keys: 'Space', action: 'Play or pause' },
              { keys: 'F', action: 'Full screen' },
            ]
          : [
              { keys: 'Space', action: 'Play or pause (picture focused)' },
              { keys: 'F', action: 'Full screen' },
            ]
      }
    />
  );
}


/** Static picture shown before the explorer loads: the fern from a fixed run of the chaos game. */
export function Fallback() {
  // 1500 points of the project's chaos game with a fixed pseudo-random sequence.
  let x = 0;
  let y = 0;
  let seed = 12345;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const dots: string[] = [];
  for (let i = 0; i < 3200; i++) {
    const r = rand();
    const m = FERN_MAPS[r < 0.01 ? 0 : r < 0.86 ? 1 : r < 0.93 ? 2 : 3]!;
    const nx = m.a * x + m.b * y + m.e;
    y = m.c * x + m.d * y + m.f;
    x = nx;
    if (i > 10) dots.push(`M${(50 + x * 8.2).toFixed(1)} ${(96 - y * 9).toFixed(1)}h.01`);
  }
  return (
    <svg className={styles.fallbackSvg} viewBox="0 0 100 100" preserveAspectRatio="xMidYMid meet" role="img" aria-label="The Barnsley fern, a leaf made of smaller copies of itself">
      <path d={dots.join('')} fill="none" stroke="var(--domain-6)" strokeWidth="0.9" strokeLinecap="round" />
    </svg>
  );
}
