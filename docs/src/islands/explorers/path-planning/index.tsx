/**
 * Path planning explorer: drag circular obstacles, the start and the goal, and watch the bidirectional
 * RRT (RRT-Connect) grow its two trees or the artificial potential field descend (field shown as a heat
 * map and arrows). The planners are the planar versions of Unique_Algorithms/Path_planning.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import {
  Button,
  ButtonRow,
  ExplorerFrame,
  Formula,
  PanelSection,
  Presets,
  Readout,
  Readouts,
  Select,
  Slider,
  Stage,
  Toggle,
  Transport,
  useAnimationLoop,
  usePlayback,
  useReducedMotion,
  useSampler,
  type ExplorerMeta,
  type ExplorerProps,
  type HudItem,
} from '../../kit';
import algo from '../_algo/algo.module.css';
import { Scroller } from '../_algo/Scroller';
import { Segmented } from '../_algo/Segmented';
import { StageKey, type KeyItem } from '../_algo/StageKey';
import { ramp } from '../_algo/ramp';
import { useDrawn } from '../_algo/useDrawn';
import {
  BiRRT,
  PotentialField,
  SCENARIOS,
  descendContinuous,
  descendGrid,
  dist,
  pathLength,
  pointFree,
  type AttractiveShape,
  type BiRRTParams,
  type Disc,
  type FieldParams,
  type Pt,
} from './planning';
import { worldBox } from './view';

export const meta: ExplorerMeta = {
  title: 'Path planning',
  summary: 'Drag discs, the start and the goal, and watch two RRT trees grow towards each other or a potential field pull the robot home.',
  aspect: '4 / 3',
};

interface Scene {
  scenario: string;
  width: number;
  height: number;
  obstacles: Disc[];
  start: Pt;
  goal: Pt;
}

const sceneOf = (id: string): Scene => {
  const s = SCENARIOS.find((x) => x.id === id)!;
  return { scenario: id, width: s.width, height: s.height, obstacles: s.obstacles.map((o) => ({ ...o })), start: [...s.start], goal: [...s.goal] };
};

const SCENARIO_CHIPS: Record<string, { label: string; hint: string }> = {
  scattered: { label: 'Scattered', hint: 'Seven discs block the straight line between the corners.' },
  gap: { label: 'Wall and gap', hint: 'A wall of discs with one narrow gap.' },
  cup: { label: 'Cup trap', hint: 'A cup opening towards the start: the potential-field trap.' },
  empty: { label: 'Empty', hint: 'No discs: add your own.' },
};

const SPEC = { ink: '--stage-ink', muted: '--stage-ink-muted', edge: '--stage-edge', bg: '--stage-bg', grid: '--stage-grid', start: '--domain-3', goal: '--domain-2', t0: '--domain-1', t1: '--domain-5', path: '--color-accent', sel: '--domain-4' } as const;
type Planner = 'birrt' | 'apf';
const PLANNERS: readonly { value: Planner; label: string }[] = [
  { value: 'birrt', label: 'Bi-RRT' },
  { value: 'apf', label: 'Potential field' },
];
const SHAPES: readonly { value: AttractiveShape; label: string }[] = [
  { value: 'conical', label: 'Conical: k ρ' },
  { value: 'paraboloid', label: 'Paraboloid: ½ k ρ²' },
  { value: 'combined', label: 'Combined' },
];
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

interface Drag {
  kind: 'start' | 'goal' | 'move' | 'resize';
  index: number;
  dx: number;
  dy: number;
}

export default function PathPlanningExplorer(_props: ExplorerProps) {
  const reduced = useReducedMotion();
  const [scene, setScene] = useState<Scene>(() => sceneOf('scattered'));
  const [edited, setEdited] = useState(false);
  const [planner, setPlanner] = useState<Planner>('birrt');
  const [selected, setSelected] = useState<number | null>(null);
  const [tool, setTool] = useState<'move' | 'add'>('move');
  const [seed, setSeed] = useState(1);
  const [rrtParams, setRrtParams] = useState<BiRRTParams>({ step: 1, maxIter: 1500, goalBias: 0.05, smooth: true });
  const [field, setField] = useState<FieldParams>({ shape: 'conical', kAtt: 1, kRep: 10, influence: 2, switchDistance: 5 });
  const [descent, setDescent] = useState<'grid' | 'continuous'>('grid');
  const [grid, setGrid] = useState(0.5);
  const [stepLen, setStepLen] = useState(0.25);
  const [maxSteps, setMaxSteps] = useState(1000);
  const [showHeat, setShowHeat] = useState(true);
  const [showArrows, setShowArrows] = useState(true);
  const [showRaw, setShowRaw] = useState(true);
  const [newRadius, setNewRadius] = useState(2);
  const [nonce, setNonce] = useState(0);
  const playback = usePlayback({ autoplay: true });
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasEl = useRef<HTMLCanvasElement | null>(null);
  const world = useMemo(() => ({ width: scene.width, height: scene.height, obstacles: scene.obstacles }), [scene]);

  /** Every change made by hand marks the world as edited (so no scenario chip stays pressed). */
  const edit = useCallback((fn: (sc: Scene) => Scene) => {
    setEdited(true);
    setScene(fn);
  }, []);

  const rrt = useMemo(() => {
    const r = new BiRRT(world, scene.start, scene.goal, rrtParams, seed);
    if (reduced) r.run();
    return r;
  }, [world, scene.start, scene.goal, rrtParams, seed]); // eslint-disable-line react-hooks/exhaustive-deps
  const rrtRef = useRef(rrt);
  rrtRef.current = rrt;

  const apfField = useMemo(() => new PotentialField(world, scene.goal, field), [world, scene.goal, field]);
  const apf = useMemo(() => (descent === 'grid' ? descendGrid(apfField, scene.start, grid, maxSteps) : descendContinuous(apfField, scene.start, stepLen, maxSteps)), [apfField, scene.start, descent, grid, stepLen, maxSteps]);
  const apfRef = useRef(apf);
  apfRef.current = apf;
  const apfPos = useRef(reduced ? 1e9 : 0);
  useEffect(() => {
    apfPos.current = reduced ? 1e9 : 0;
    setNonce((n) => n + 1);
  }, [apf, rrt, reduced]);

  // Potential as a heat map, computed when the field changes.
  const heat = useMemo(() => {
    if (planner !== 'apf') return null;
    const gw = 150;
    const gh = Math.max(20, Math.round((gw * world.height) / world.width));
    const u = new Float64Array(gw * gh);
    const finite: number[] = [];
    for (let j = 0; j < gh; j++)
      for (let i = 0; i < gw; i++) {
        const x = ((i + 0.5) / gw) * world.width;
        const y = world.height - ((j + 0.5) / gh) * world.height;
        const v = apfField.potential(x, y);
        u[j * gw + i] = v;
        if (Number.isFinite(v)) finite.push(v);
      }
    finite.sort((a, b) => a - b);
    const hi = finite[Math.floor(0.95 * (finite.length - 1))] ?? 1;
    const lo = finite[0] ?? 0;
    const scale = Math.max((hi - lo) * 0.08, 1e-9);
    const norm = Math.log1p((hi - lo) / scale);
    const data = new Uint8ClampedArray(gw * gh * 4);
    for (let k = 0; k < u.length; k++) {
      const v = u[k]!;
      if (!Number.isFinite(v)) {
        data[4 * k + 3] = 0;
        continue;
      }
      const t = Math.min(1, Math.log1p(Math.max(0, v - lo) / scale) / norm);
      const [r, g, b] = ramp(1 - t);
      data[4 * k] = r;
      data[4 * k + 1] = g;
      data[4 * k + 2] = b;
      data[4 * k + 3] = 255;
    }
    return { gw, gh, data, lo, hi };
  }, [planner, apfField, world]);
  const heatCanvas = useRef<HTMLCanvasElement | null>(null);

  const mapRef = useRef({ ox: 0, oy: 0, s: 1 });
  const flags = useRef({ showHeat, showArrows, showRaw, selected, planner });
  flags.current = { showHeat, showArrows, showRaw, selected, planner };

  const { ref, redraw } = useDrawn(
    SPEC,
    (ctx, w, h, c, scheme) => {
      const box = worldBox(w, h, scene.width, scene.height);
      const s = box.w / scene.width;
      const ox = box.x;
      const oy = box.y;
      mapRef.current = { ox, oy, s };
      const X = (x: number) => ox + x * s;
      const Y = (y: number) => oy + (scene.height - y) * s;
      const f = flags.current;
      ctx.fillStyle = c.grid.css;
      ctx.fillRect(ox, oy, s * scene.width, s * scene.height);
      if (f.planner === 'apf' && f.showHeat && heat) {
        let cv = heatCanvas.current;
        if (!cv) cv = heatCanvas.current = document.createElement('canvas');
        cv.width = heat.gw;
        cv.height = heat.gh;
        cv.getContext('2d')!.putImageData(new ImageData(heat.data as Uint8ClampedArray<ArrayBuffer>, heat.gw, heat.gh), 0, 0);
        ctx.imageSmoothingEnabled = true;
        ctx.globalAlpha = scheme === 'dark' ? 0.78 : 0.95;
        ctx.drawImage(cv, ox, oy, s * scene.width, s * scene.height);
        ctx.globalAlpha = 1;
      }
      ctx.strokeStyle = c.edge.css;
      ctx.lineWidth = 1;
      ctx.strokeRect(ox + 0.5, oy + 0.5, s * scene.width, s * scene.height);
      ctx.save();
      ctx.beginPath();
      ctx.rect(ox, oy, s * scene.width, s * scene.height);
      ctx.clip();

      if (f.planner === 'apf' && f.showArrows) {
        const cell = Math.max(1.2, Math.min(scene.width, scene.height) / 14);
        ctx.lineWidth = 1.4;
        for (let gx = cell / 2; gx < scene.width; gx += cell)
          for (let gy = cell / 2; gy < scene.height; gy += cell) {
            if (!pointFree(world, [gx, gy])) continue;
            const [ax, ay] = apfField.gradient(gx, gy);
            const n = Math.hypot(ax, ay);
            if (n < 1e-12) continue;
            const len = cell * 0.4;
            const x0 = X(gx);
            const y0 = Y(gy);
            const ux = -ax / n;
            const uy = ay / n;
            const x1 = x0 + ux * len * s;
            const y1 = y0 + uy * len * s;
            ctx.strokeStyle = 'rgba(255,255,255,0.8)';
            ctx.beginPath();
            ctx.moveTo(x0 - ux * len * s * 0.2, y0 - uy * len * s * 0.2);
            ctx.lineTo(x1, y1);
            const hx = ux * 4;
            const hy = uy * 4;
            ctx.moveTo(x1, y1);
            ctx.lineTo(x1 - hx + hy * 0.6, y1 - hy - hx * 0.6);
            ctx.moveTo(x1, y1);
            ctx.lineTo(x1 - hx - hy * 0.6, y1 - hy + hx * 0.6);
            ctx.stroke();
          }
      }

      // Obstacles.
      scene.obstacles.forEach((o, i) => {
        ctx.beginPath();
        ctx.arc(X(o.x), Y(o.y), o.r * s, 0, Math.PI * 2);
        ctx.fillStyle = scheme === 'dark' ? 'rgba(20,24,34,0.92)' : 'rgba(60,56,48,0.82)';
        ctx.fill();
        ctx.lineWidth = f.selected === i ? 3 : 1.5;
        ctx.strokeStyle = f.selected === i ? c.sel.css : 'rgba(255,255,255,0.55)';
        ctx.stroke();
      });

      if (f.planner === 'birrt') {
        const r = rrtRef.current;
        const trees = r.trees;
        trees.forEach((t, k) => {
          ctx.strokeStyle = (k === 0 ? c.t0 : c.t1).alpha(0.9);
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          for (let i = 1; i < t.length; i++) {
            const p = t.parent[i]!;
            ctx.moveTo(X(t.pts[2 * p]!), Y(t.pts[2 * p + 1]!));
            ctx.lineTo(X(t.pts[2 * i]!), Y(t.pts[2 * i + 1]!));
          }
          ctx.stroke();
          ctx.fillStyle = (k === 0 ? c.t0 : c.t1).css;
          for (let i = 0; i < t.length; i++) {
            ctx.beginPath();
            ctx.arc(X(t.pts[2 * i]!), Y(t.pts[2 * i + 1]!), 1.7, 0, Math.PI * 2);
            ctx.fill();
          }
        });
        if (r.lastSample && !r.done) {
          const [sx, sy] = r.lastSample;
          ctx.strokeStyle = c.ink.css;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(X(sx) - 4, Y(sy) - 4);
          ctx.lineTo(X(sx) + 4, Y(sy) + 4);
          ctx.moveTo(X(sx) + 4, Y(sy) - 4);
          ctx.lineTo(X(sx) - 4, Y(sy) + 4);
          ctx.stroke();
        }
        if (r.rawPath && f.showRaw) polyline(ctx, r.rawPath, X, Y, c.ink.css, 1.6, [5, 4]);
        if (r.path) polyline(ctx, r.path, X, Y, c.path.css, 4);
      } else {
        const res = apfRef.current;
        const upto = Math.min(res.path.length - 1, Math.floor(apfPos.current));
        const shown = res.path.slice(0, upto + 1);
        polyline(ctx, res.path, X, Y, 'rgba(255,255,255,0.35)', 1.5, [4, 4]);
        polyline(ctx, shown, X, Y, c.path.css, 4);
        const [rx, ry] = res.path[upto]!;
        ctx.beginPath();
        ctx.arc(X(rx), Y(ry), 6, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = c.path.css;
        ctx.stroke();
      }
      ctx.restore();

      // Start and goal.
      const marker = (p: Pt, colour: string, letter: string) => {
        ctx.beginPath();
        ctx.arc(X(p[0]), Y(p[1]), 10, 0, Math.PI * 2);
        ctx.fillStyle = colour;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = 'rgba(8,10,16,0.85)';
        ctx.stroke();
        ctx.fillStyle = '#06101a';
        ctx.font = '700 12px Inter Variable, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(letter, X(p[0]), Y(p[1]) + 0.5);
      };
      marker(scene.start, c.start.css, 'S');
      marker(scene.goal, c.goal.css, 'G');
    },
    [scene, planner, heat, rrt, apf, apfField, showHeat, showArrows, showRaw, selected, nonce],
  );

  // ---- Animation ----------------------------------------------------------------------------
  const clock = useRef(0);
  const ticking = useAnimationLoop(
    ({ dt }) => {
      if (planner === 'birrt') {
        const r = rrtRef.current;
        clock.current += 20 * playback.speedRef.current * dt;
        let k = Math.floor(clock.current);
        clock.current -= k;
        const t0 = performance.now();
        while (k-- > 0 && !r.done) {
          r.step();
          if (performance.now() - t0 > 10) break;
        }
        redraw();
        if (r.done) playback.setPlaying(false);
      } else {
        const res = apfRef.current;
        apfPos.current += 18 * playback.speedRef.current * dt;
        redraw();
        if (apfPos.current >= res.path.length - 1) playback.setPlaying(false);
      }
    },
    { running: playback.playing, target: stageRef },
  );
  const restart = useCallback(() => {
    clock.current = 0;
    apfPos.current = 0;
    setSeed((x) => x + 1);
    playback.setPlaying(!reduced);
    setNonce((n) => n + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduced]);
  const stepOnce = () => {
    if (planner === 'birrt') rrtRef.current.step();
    else apfPos.current = Math.min(apfRef.current.path.length - 1, Math.floor(apfPos.current) + 1);
    setNonce((n) => n + 1);
  };
  const finish = () => {
    if (planner === 'birrt') rrtRef.current.run();
    else apfPos.current = 1e9;
    playback.setPlaying(false);
    setNonce((n) => n + 1);
  };

  // ---- Pointer and keyboard editing -------------------------------------------------------
  const drag = useRef<Drag | null>(null);
  const toWorld = (e: { clientX: number; clientY: number }): Pt => {
    const rect = canvasEl.current!.getBoundingClientRect();
    const { ox, oy, s } = mapRef.current;
    return [(e.clientX - rect.left - ox) / s, scene.height - (e.clientY - rect.top - oy) / s];
  };
  const hit = (p: Pt, touch = false): Drag | null => {
    const { s } = mapRef.current;
    const px = (n: number) => n / s;
    const reach = touch ? 22 : 14;
    if (dist(p, scene.start) <= Math.max(0.8, px(reach))) return { kind: 'start', index: -1, dx: 0, dy: 0 };
    if (dist(p, scene.goal) <= Math.max(0.8, px(reach))) return { kind: 'goal', index: -1, dx: 0, dy: 0 };
    for (let i = scene.obstacles.length - 1; i >= 0; i--) {
      const o = scene.obstacles[i]!;
      const d = Math.hypot(p[0] - o.x, p[1] - o.y);
      if (Math.abs(d - o.r) <= px(touch ? 14 : 8) && o.r * s > 18) return { kind: 'resize', index: i, dx: 0, dy: 0 };
      if (d <= o.r) return { kind: 'move', index: i, dx: o.x - p[0], dy: o.y - p[1] };
    }
    return null;
  };
  const onPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const p = toWorld(e);
    const h = hit(p, e.pointerType === 'touch');
    canvasEl.current?.focus({ preventScroll: true });
    if (h) {
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current = h;
      if (h.kind === 'move' || h.kind === 'resize') setSelected(h.index);
      return;
    }
    if (tool === 'add' && pointInside(p)) {
      edit((sc) => ({ ...sc, obstacles: [...sc.obstacles, { x: p[0], y: p[1], r: newRadius }] }));
      setSelected(scene.obstacles.length);
    } else setSelected(null);
  };
  const pointInside = (p: Pt) => p[0] >= 0 && p[0] <= scene.width && p[1] >= 0 && p[1] <= scene.height;
  const onPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const p = toWorld(e);
    const d = drag.current;
    if (!d) {
      const h = hit(p);
      if (canvasEl.current) canvasEl.current.style.cursor = h ? (h.kind === 'resize' ? 'nwse-resize' : 'grab') : tool === 'add' ? 'crosshair' : 'default';
      return;
    }
    const cx = clamp(p[0], 0, scene.width);
    const cy = clamp(p[1], 0, scene.height);
    edit((sc) => {
      if (d.kind === 'start') return { ...sc, start: [cx, cy] };
      if (d.kind === 'goal') return { ...sc, goal: [cx, cy] };
      const obstacles = sc.obstacles.map((o, i) => {
        if (i !== d.index) return o;
        if (d.kind === 'move') return { ...o, x: clamp(p[0] + d.dx, 0, sc.width), y: clamp(p[1] + d.dy, 0, sc.height) };
        return { ...o, r: clamp(Math.hypot(p[0] - o.x, p[1] - o.y), 0.5, 8) };
      });
      return { ...sc, obstacles };
    });
  };
  const onPointerUp = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (drag.current) e.currentTarget.releasePointerCapture?.(e.pointerId);
    drag.current = null;
  };
  const editSelected = (patch: Partial<Disc>) => {
    if (selected === null) return;
    edit((sc) => ({ ...sc, obstacles: sc.obstacles.map((o, i) => (i === selected ? { ...o, ...patch } : o)) }));
  };
  const addObstacle = () => {
    edit((sc) => ({ ...sc, obstacles: [...sc.obstacles, { x: sc.width / 2, y: sc.height / 2, r: newRadius }] }));
    setSelected(scene.obstacles.length);
  };
  const removeSelected = () => {
    if (selected === null) return;
    edit((sc) => ({ ...sc, obstacles: sc.obstacles.filter((_, i) => i !== selected) }));
    setSelected(null);
  };
  const onKeyDown = (e: ReactKeyboardEvent<HTMLCanvasElement>) => {
    const n = scene.obstacles.length;
    const o = selected !== null ? scene.obstacles[selected] : undefined;
    const move = (dx: number, dy: number) => o && editSelected({ x: clamp(o.x + dx, 0, scene.width), y: clamp(o.y + dy, 0, scene.height) });
    const actions: Record<string, () => void> = {
      ArrowLeft: () => move(-0.5, 0),
      ArrowRight: () => move(0.5, 0),
      ArrowUp: () => move(0, 0.5),
      ArrowDown: () => move(0, -0.5),
      '+': () => o && editSelected({ r: clamp(o.r + 0.25, 0.5, 8) }),
      '=': () => o && editSelected({ r: clamp(o.r + 0.25, 0.5, 8) }),
      '-': () => o && editSelected({ r: clamp(o.r - 0.25, 0.5, 8) }),
      Delete: removeSelected,
      Backspace: removeSelected,
      n: addObstacle,
      ']': () => n && setSelected(selected === null ? 0 : (selected + 1) % n),
      '[': () => n && setSelected(selected === null ? n - 1 : (selected - 1 + n) % n),
      Escape: () => setSelected(null),
      ' ': playback.toggle,
    };
    const fn = actions[e.key];
    if (fn) {
      e.preventDefault();
      fn();
    }
  };

  // ---- Readouts ---------------------------------------------------------------------------
  const sample = useSampler(
    () => {
      const r = rrtRef.current;
      const res = apfRef.current;
      const upto = Math.min(res.path.length - 1, Math.floor(apfPos.current));
      return { it: r.iteration, nodes: r.nodeCount, n0: r.trees[0].length, n1: r.trees[1].length, found: r.found, rrtDone: r.done, rrtMsg: r.message, apfStep: upto, apfDone: upto >= res.path.length - 1 };
    },
    { hz: 8, active: ticking, deps: [nonce, rrt, apf, planner] },
  );
  const straight = dist(scene.start, scene.goal);
  const rrtLen = rrt.path ? pathLength(rrt.path) : null;
  const rawLen = rrt.rawPath ? pathLength(rrt.rawPath) : null;
  const startBlocked = !pointFree(world, scene.start);
  const goalBlocked = !pointFree(world, scene.goal);
  const sel = selected !== null ? scene.obstacles[selected] : undefined;

  const status =
    planner === 'birrt'
      ? sample.found
        ? rrt.message
        : startBlocked || goalBlocked
          ? rrt.message
          : sample.rrtDone
            ? rrt.message
            : `Growing: iteration ${sample.it} of ${rrtParams.maxIter}, ${sample.nodes} nodes.`
      : sample.apfDone
        ? apf.message
        : `Descending: step ${sample.apfStep} of ${apf.path.length - 1}.`;
  const statusGood = planner === 'birrt' ? sample.found : sample.apfDone && apf.status === 'reached';
  const statusBad = planner === 'birrt' ? (sample.rrtDone && !sample.found) || startBlocked || goalBlocked : sample.apfDone && apf.status !== 'reached';
  const outcome = apf.status === 'reached' ? 'reached' : apf.status === 'local_minimum' ? 'local minimum' : apf.status === 'invalid' ? 'invalid' : 'step limit';
  const finished = planner === 'birrt' ? sample.rrtDone : sample.apfDone;

  const hud: HudItem[] =
    planner === 'birrt'
      ? [
          { label: 'Iterations', value: `${sample.it} of ${rrtParams.maxIter}` },
          { label: 'Tree nodes', value: String(sample.nodes) },
          { label: 'Path length', value: rrtLen === null ? '–' : rrtLen.toFixed(2) },
        ]
      : [
          { label: 'Steps', value: `${sample.apfStep} of ${apf.path.length - 1}` },
          { label: 'Path length', value: apf.length.toFixed(2) },
          { label: 'Outcome', value: outcome },
        ];

  const key: KeyItem[] =
    planner === 'birrt'
      ? [
          { color: 'var(--domain-1)', mark: 'line', label: 'Start tree' },
          { color: 'var(--domain-5)', mark: 'line', label: 'Goal tree' },
          { color: 'var(--color-accent)', mark: 'line', label: 'Smoothed path' },
          { color: 'var(--stage-ink)', mark: 'dashed', label: 'Raw tree path' },
        ]
      : [
          { color: 'var(--color-accent)', mark: 'line', label: 'Robot path' },
          { color: '#ffffff', mark: 'line', outline: true, label: 'Direction of −∇U' },
          { color: 'var(--domain-3)', mark: 'square', label: 'Low potential' },
        ];

  const overlay = statusBad && planner === 'birrt' && (startBlocked || goalBlocked) ? <span aria-hidden="true">{rrt.message}</span> : finished && !playback.playing ? <span aria-hidden="true">Drag the discs, S and G to plan again.</span> : undefined;

  return (
    <ExplorerFrame
      title={meta.title}
      summary={meta.summary}
      actions={
        <Segmented
          label="Planner"
          value={planner}
          options={PLANNERS}
          onChange={(v) => {
            setPlanner(v);
            playback.setPlaying(!reduced);
          }}
          tight
        />
      }
      formulas={
        planner === 'birrt' ? (
          <Formula tex={String.raw`q_{new}=q_{near}+\alpha\,\frac{q_{rand}-q_{near}}{\lVert q_{rand}-q_{near}\rVert}`} />
        ) : (
          <Formula tex={String.raw`U=U_{att}+\sum_iU_{rep,i},\qquad q\leftarrow q-\eta\,\nabla U(q)`} />
        )
      }
      stage={
        <Stage label="World with circular obstacles, start, goal and the planner's path" containerRef={stageRef} aspect="4 / 3" narrowAspect="4 / 5" snapshotName="path-planning" touch="capture" overlay={overlay}>
          <canvas
            ref={(el) => {
              ref.current = el;
              canvasEl.current = el;
            }}
            className={algo.canvas}
            role="img"
            tabIndex={0}
            aria-label="World with circular obstacles. Drag a disc to move it, drag its rim to resize it, drag S or G to move the start or goal. With the canvas focused: [ and ] select a disc, arrow keys move it, plus and minus resize it, N adds one, Delete removes it."
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onKeyDown={onKeyDown}
          />
        </Stage>
      }
      transport={<Transport playing={playback.playing} onPlayPause={() => { if (!playback.playing && ((planner === 'birrt' && rrtRef.current.done) || (planner === 'apf' && sample.apfDone))) restart(); else playback.toggle(); }} onStep={stepOnce} onReset={restart} speed={playback.speed} onSpeedChange={playback.setSpeed} speeds={[0.25, 0.5, 1, 2, 4, 8, 16]} subject="planner" />}
      hud={hud}
      legend={<StageKey items={key} />}
      controls={
        <>
          <Presets
            label="Scenarios"
            items={SCENARIOS.map((s) => ({ id: s.id, ...(SCENARIO_CHIPS[s.id] ?? { label: s.name, hint: s.note }) }))}
            value={edited ? null : scene.scenario}
            onChange={(id) => {
              setScene(sceneOf(id));
              setEdited(false);
              setSelected(null);
            }}
          />
          {planner === 'birrt' ? (
            <PanelSection title="Bi-RRT">
              <Slider label="Step size" tex="\alpha" value={rrtParams.step} onChange={(v) => setRrtParams((p) => ({ ...p, step: v }))} min={0.2} max={4} step={0.05} decimals={2} hint="Longest edge added by one EXTEND." />
              <Slider label="Goal bias" value={rrtParams.goalBias} onChange={(v) => setRrtParams((p) => ({ ...p, goalBias: v }))} min={0} max={0.5} step={0.01} hint="Chance of sampling the other tree's root." />
              <Slider label="Iteration limit" value={rrtParams.maxIter} onChange={(v) => setRrtParams((p) => ({ ...p, maxIter: Math.round(v) }))} min={100} max={5000} step={50} decimals={0} />
              <Toggle label="Shortcut smoothing" checked={rrtParams.smooth} onChange={(v) => setRrtParams((p) => ({ ...p, smooth: v }))} />
              <ButtonRow>
                <Button size="sm" onClick={finish}>
                  Run to the end
                </Button>
              </ButtonRow>
            </PanelSection>
          ) : (
            <PanelSection title="Potential">
              <Select label="Attractive potential" value={field.shape} options={SHAPES} onChange={(v) => setField((f) => ({ ...f, shape: v }))} />
              <Slider label="Attraction" tex="k_{att}" value={field.kAtt} onChange={(v) => setField((f) => ({ ...f, kAtt: v }))} min={0.1} max={5} step={0.05} decimals={2} />
              <Slider label="Repulsion" tex="k_{rep}" value={field.kRep} onChange={(v) => setField((f) => ({ ...f, kRep: v }))} min={0} max={100} step={0.5} decimals={1} />
              <Slider label="Influence radius" tex="\rho_0" value={field.influence} onChange={(v) => setField((f) => ({ ...f, influence: v }))} min={0.5} max={8} step={0.1} decimals={1} />
              {field.shape === 'combined' && <Slider label="Switch distance" tex="d^\ast" value={field.switchDistance} onChange={(v) => setField((f) => ({ ...f, switchDistance: v }))} min={1} max={15} step={0.5} decimals={1} />}
              <ButtonRow>
                <Button size="sm" onClick={finish}>
                  Show the whole path
                </Button>
              </ButtonRow>
            </PanelSection>
          )}
          <PanelSection title="Obstacles">
            <Segmented label="Pointer tool" value={tool} options={[{ value: 'move' as const, label: 'Move and resize' }, { value: 'add' as const, label: 'Click to add' }]} onChange={setTool} />
            <Slider label="New disc radius" value={newRadius} onChange={setNewRadius} min={0.5} max={6} step={0.1} decimals={1} />
            <ButtonRow>
              <Button size="sm" onClick={addObstacle}>
                Add a disc
              </Button>
              <Button
                size="sm"
                onClick={() => {
                  edit((sc) => ({ ...sc, obstacles: [] }));
                  setSelected(null);
                }}
              >
                Clear
              </Button>
              <Button
                size="sm"
                onClick={() => {
                  setScene(sceneOf(scene.scenario));
                  setEdited(false);
                  setSelected(null);
                }}
              >
                Reset world
              </Button>
            </ButtonRow>
          </PanelSection>
          <PanelSection title="Selected disc" summary={sel ? `${selected! + 1} of ${scene.obstacles.length}` : 'none'}>
            {sel ? (
              <>
                <p className={algo.note}>
                  Disc {selected! + 1} of {scene.obstacles.length}
                </p>
                <Slider label="Centre x" value={sel.x} onChange={(v) => editSelected({ x: v })} min={0} max={scene.width} step={0.1} decimals={1} />
                <Slider label="Centre y" value={sel.y} onChange={(v) => editSelected({ y: v })} min={0} max={scene.height} step={0.1} decimals={1} />
                <Slider label="Radius" value={sel.r} onChange={(v) => editSelected({ r: v })} min={0.5} max={8} step={0.1} decimals={1} />
                <ButtonRow>
                  <Button size="sm" onClick={() => setSelected((selected! + scene.obstacles.length - 1) % scene.obstacles.length)}>
                    Previous
                  </Button>
                  <Button size="sm" onClick={() => setSelected((selected! + 1) % scene.obstacles.length)}>
                    Next
                  </Button>
                  <Button size="sm" onClick={removeSelected}>
                    Delete
                  </Button>
                </ButtonRow>
              </>
            ) : (
              <p className={algo.note}>Click a disc on the stage, or add one, to edit it here.</p>
            )}
          </PanelSection>
          {planner === 'apf' && (
            <PanelSection title="Descent" defaultOpen={false} summary={descent === 'grid' ? `grid ${grid.toFixed(2)}` : `step ${stepLen.toFixed(2)}`}>
              <Segmented label="Descent scheme" value={descent} options={[{ value: 'grid' as const, label: 'Grid nodes' }, { value: 'continuous' as const, label: 'Continuous steps' }]} onChange={setDescent} />
              {descent === 'grid' ? <Slider label="Grid spacing" tex="h" value={grid} onChange={setGrid} min={0.2} max={2} step={0.05} decimals={2} /> : <Slider label="Step length" value={stepLen} onChange={setStepLen} min={0.05} max={1} step={0.05} decimals={2} />}
              <Slider label="Step limit" value={maxSteps} onChange={(v) => setMaxSteps(Math.round(v))} min={50} max={3000} step={50} decimals={0} />
            </PanelSection>
          )}
          <PanelSection title="Display" defaultOpen={false} summary={planner === 'birrt' ? (showRaw ? 'raw path' : 'smoothed only') : `${showHeat ? 'heat map' : ''}${showHeat && showArrows ? ', ' : ''}${showArrows ? 'arrows' : ''}` || 'none'}>
            {planner === 'birrt' ? (
              <Toggle label="Raw tree path" checked={showRaw} onChange={setShowRaw} />
            ) : (
              <>
                <Toggle label="Potential heat map" checked={showHeat} onChange={setShowHeat} />
                <Toggle label="Descent arrows" checked={showArrows} onChange={setShowArrows} />
              </>
            )}
          </PanelSection>
        </>
      }
      readouts={
        <>
          <p className={`${algo.status} ${statusGood ? algo.statusGood : ''} ${statusBad ? algo.statusBad : ''}`} role="status" data-testid="pp-status">
            {status}
          </p>
          {planner === 'birrt' ? (
            <Readouts label="Bi-RRT">
              <Readout label="Straight line" value={straight.toFixed(2)} note={rrtLen === null ? undefined : `path is ${(rrtLen / straight).toFixed(2)} times longer`} />
              <Readout label="Raw tree path" value={rawLen === null ? '–' : rawLen.toFixed(2)} />
              <Readout label="Start tree" value={String(sample.n0)} note={`goal tree ${sample.n1}`} />
            </Readouts>
          ) : (
            <Readouts label="Potential field">
              <Readout label="Straight line" value={straight.toFixed(2)} />
              <Readout label="Distance to goal" value={apf.remaining.toFixed(2)} note="at the end of the descent" />
            </Readouts>
          )}
        </>
      }
      model={
        planner === 'birrt' ? (
          <>
            <p className={algo.formulaCaption}>Collision test, segment pq against disc (c, r)</p>
            <Scroller className={algo.formulaRow} label="Formula, scrollable">
              <Formula tex={String.raw`t^\ast=\operatorname{clamp}\Bigl(\tfrac{(c-p)\cdot(q-p)}{\lVert q-p\rVert^2},0,1\Bigr),\quad \lVert c-s(t^\ast)\rVert\le r`} display />
            </Scroller>
          </>
        ) : (
          <>
            <p className={algo.formulaCaption}>Repulsion (Khatib)</p>
            <Scroller className={algo.formulaRow} label="Formula, scrollable">
              <Formula tex={String.raw`U_{rep,i}=\tfrac12k_{rep}\Bigl(\tfrac1{s_i}-\tfrac1{\rho_0}\Bigr)^2\ (0<s_i\le\rho_0)`} display />
            </Scroller>
            <p className={algo.formulaCaption}>Conical attraction</p>
            <Scroller className={algo.formulaRow} label="Formula, scrollable">
              <Formula tex={String.raw`U_{att}=k_{att}\,\rho`} display />
            </Scroller>
          </>
        )
      }
      about="The planners follow birrt.py and apf.py in the plane. Bi-RRT is probabilistically complete but its path is not optimal; the potential field is deterministic and fast, but every step must lower U, so it stalls where attraction and repulsion cancel, as the cup shows."
      keys={[
        { keys: 'Drag', action: 'Move a disc, S or G' },
        { keys: 'Drag a rim', action: 'Resize a disc' },
        { keys: ['[', ']'], action: 'Select a disc' },
        { keys: ['←', '→', '↑', '↓'], action: 'Move it' },
        { keys: ['+', '-'], action: 'Resize it' },
        { keys: ['N', 'Delete'], action: 'Add or remove a disc' },
        { keys: 'Space', action: 'Play or pause' },
        { keys: 'F', action: 'Full screen' },
      ]}
    />
  );
}

function polyline(ctx: CanvasRenderingContext2D, pts: readonly Pt[], X: (v: number) => number, Y: (v: number) => number, colour: string, width: number, dash: number[] = []) {
  if (pts.length < 2) return;
  ctx.strokeStyle = colour;
  ctx.lineWidth = width;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.setLineDash(dash);
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(X(x), Y(y)) : ctx.moveTo(X(x), Y(y))));
  ctx.stroke();
  ctx.setLineDash([]);
}

export function Fallback() {
  return (
    <svg className={algo.fallbackSvg} viewBox="0 0 100 100" role="img" aria-label="A path from start to goal around three circular obstacles" preserveAspectRatio="xMidYMid meet">
      {[
        [38, 62, 11],
        [60, 38, 12],
        [30, 30, 8],
      ].map(([x, y, r], i) => (
        <circle key={i} cx={x} cy={y} r={r} fill="var(--stage-ink-muted)" fillOpacity={0.45} />
      ))}
      <polyline points="12,86 28,52 50,52 70,66 88,14" fill="none" stroke="var(--color-accent)" strokeWidth={2.4} strokeLinejoin="round" />
      <circle cx={12} cy={86} r={4.5} fill="var(--domain-3)" />
      <circle cx={88} cy={14} r={4.5} fill="var(--domain-2)" />
    </svg>
  );
}
