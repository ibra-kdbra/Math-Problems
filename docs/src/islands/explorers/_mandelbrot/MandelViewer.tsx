/**
 * The interactive Mandelbrot picture shared by the two Mandelbrot explorers: a WebGL2 canvas
 * (perturbation rendering, adaptive resolution while moving), a 2D overlay for the orbit of a clicked
 * point and the zoom box, drag / wheel / pinch / keyboard navigation with smooth animated zooming, a
 * history of views, and a linked Julia-set mini view for the point under the pointer.
 */
import { createPortal } from 'react-dom';
import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { SERIES, Stage, useAnimationLoop, useReducedMotion, useSampler, useShareState, useThemeColors } from '../../kit';
import { AdaptiveScale, backingSize } from '../_gl/gl';
import { NoWebGL } from '../_gl/NoWebGL';
import { MandelGL, MAX_ITERATIONS } from './MandelGL';
import {
  boxView,
  clampRadius,
  complexToScreen,
  depthFraction,
  escapeSample,
  formatCoordinate,
  orbit,
  precisionLevel,
  renderJulia,
  referenceOrbit,
  screenToComplex,
  unitsPerPixel,
  zoomAbout,
  type Sample,
  type View,
  viewFromText,
  viewToText,
} from './mandelbrot';
import styles from './mandel.module.css';

export type DragMode = 'pan' | 'box';

export interface HistoryState {
  canBack: boolean;
  canForward: boolean;
  index: number;
  length: number;
}

export interface ViewerInfo {
  view: View;
  /** The point under the pointer (or the last tap), null before the pointer entered. */
  hover: [number, number] | null;
  hoverSample: Sample | null;
  /** The clicked point whose orbit is drawn. */
  orbitPoint: [number, number] | null;
  orbitSample: Sample | null;
  renderScale: number;
  renderMs: number;
  width: number;
  height: number;
  animating: boolean;
  precision: ReturnType<typeof precisionLevel>;
  depth: number;
  frames: number;
}

export interface MandelController {
  /** Zoom about the centre (factor > 1 zooms in), animated. */
  zoom: (factor: number) => void;
  /** Move by fractions of the shorter side. */
  pan: (dx: number, dy: number) => void;
  goTo: (view: View, animate?: boolean) => void;
  home: () => void;
  back: () => void;
  forward: () => void;
  clearOrbit: () => void;
  setOrbitPoint: (c: [number, number] | null) => void;
  info: () => ViewerInfo;
}

export interface MandelViewerProps {
  /** Receives the controller once the viewer is ready. */
  handle: RefObject<MandelController | null>;
  label: string;
  snapshotName: string;
  home: View;
  /** The view to open on (default: home). */
  initial?: View;
  /** Colour mode (MODE in MandelGL). */
  mode: number;
  palette: Uint8Array;
  maxIter: number;
  samples?: number;
  dragMode?: DragMode;
  showOrbit?: boolean;
  showJulia?: boolean;
  /** The panel element that holds the Julia set of the point under the pointer. */
  juliaHost?: HTMLElement | null;
  /** Keys the viewer does not use itself (iteration limit, colours ...); return true when handled. */
  onKey?: (e: ReactKeyboardEvent<HTMLCanvasElement>) => boolean;
  onHistory?: (state: HistoryState) => void;
  /** The point whose Julia set and counts show before the pointer has moved (default: a point of the seahorse valley); null for none. */
  initialHover?: [number, number] | null;
  aspect?: string;
}

const THEME = { ink: '--stage-ink', muted: '--stage-ink-muted', accent: SERIES[1], accent2: SERIES[0] } as const;
const ORBIT_POINTS = 120;
/** Pixels (square) of the Julia mini view. */
const MINI_SIZE = 150;
const sameView = (a: View, b: View) => Math.abs(a.cx - b.cx) < a.r * 1e-3 && Math.abs(a.cy - b.cy) < a.r * 1e-3 && Math.abs(Math.log(a.r / b.r)) < 1e-3;

export function MandelViewer(props: MandelViewerProps) {
  const { handle, label, snapshotName, home, mode, palette, maxIter, samples = 1, dragMode = 'pan', showJulia = true, juliaHost = null, onKey, aspect = '4 / 3' } = props;
  const stageRef = useRef<HTMLDivElement | null>(null);
  const stackRef = useRef<HTMLDivElement | null>(null);
  const glCanvas = useRef<HTMLCanvasElement | null>(null);
  const topCanvas = useRef<HTMLCanvasElement | null>(null);
  const miniCanvas = useRef<HTMLCanvasElement | null>(null);
  const engine = useRef<MandelGL | null>(null);
  const miniImage = useRef<ImageData | null>(null);
  const [failed, setFailed] = useState(false);
  const reduced = useReducedMotion();
  const theme = useThemeColors(THEME);
  const themeRef = useRef(theme);
  themeRef.current = theme;
  const latest = useRef(props);
  latest.current = props;

  const size = useRef({ w: 0, h: 0, dpr: 1 });
  const start = props.initial ?? home;
  const view = useRef<View>({ ...start });
  const goal = useRef<View>({ ...start });
  const anchor = useRef<{ re: number; im: number; px: number; py: number } | null>(null);
  const hover = useRef<[number, number] | null>(props.initialHover === undefined ? [-0.1226, 0.7449] : props.initialHover);
  const orbitPoint = useRef<[number, number] | null>(null);
  const box = useRef<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const dirty = useRef(true);
  const overlayDirty = useRef(true);
  const miniDirty = useRef(true);
  const lastMini = useRef(0);
  const lastInteract = useRef(0);
  const dragging = useRef(false);
  const lastMs = useRef(0);
  const drawnScale = useRef(1);
  const frames = useRef(0);
  const adaptive = useRef(new AdaptiveScale(32, 0.3));
  const history = useRef<{ views: View[]; index: number; committed: View | null }>({ views: [{ ...start }], index: 0, committed: { ...start } });
  const lastCommit = useRef(0);
  const refKey = useRef('');

  // ---- history -------------------------------------------------------------------------------
  const reportHistory = useCallback(() => {
    const h = history.current;
    latest.current.onHistory?.({ canBack: h.index > 0, canForward: h.index < h.views.length - 1, index: h.index, length: h.views.length });
  }, []);
  const commitView = useCallback(() => {
    const h = history.current;
    const now = { ...goal.current };
    if (sameView(now, h.views[h.index]!)) return;
    h.views = h.views.slice(0, h.index + 1);
    h.views.push(now);
    if (h.views.length > 200) h.views.shift();
    h.index = h.views.length - 1;
    reportHistory();
  }, [reportHistory]);

  const touch = useCallback(() => {
    lastInteract.current = performance.now();
    lastCommit.current = performance.now();
    dirty.current = true;
  }, []);

  // ---- navigation primitives -----------------------------------------------------------------
  const pointToComplex = (px: number, py: number) => screenToComplex(view.current, size.current.w, size.current.h, px, py);

  const zoomGoal = useCallback(
    (factor: number, px: number, py: number) => {
      const { w, h } = size.current;
      if (w === 0) return;
      const [re, im] = screenToComplex(view.current, w, h, px, py);
      anchor.current = { re, im, px, py };
      const r = clampRadius(goal.current.r / factor);
      const k = r / (Math.min(w, h) / 2);
      goal.current = { cx: re - (px - w / 2) * k, cy: im + (py - h / 2) * k, r };
      touch();
    },
    [touch],
  );

  const jump = useCallback(
    (next: View, animate: boolean) => {
      const target = { ...next, r: clampRadius(next.r) };
      goal.current = target;
      anchor.current = null;
      // A stage that is scrolled out of view does not animate (its loop is paused): go there at once.
      const rect = stageRef.current?.getBoundingClientRect();
      const offscreen = !!rect && (rect.bottom < 0 || rect.top > window.innerHeight);
      if (!animate || reduced || offscreen) view.current = { ...target };
      touch();
    },
    [reduced, touch],
  );

  // Shared links carry the view (`view=cx_cy_r`), so a link opens on the same spot of the set.
  useShareState(
    'view',
    () => viewToText(goal.current),
    (text) => {
      const next = viewFromText(text);
      if (next) jump(next, false);
    },
  );

  useEffect(() => {
    const controller: MandelController = {
      zoom: (factor) => zoomGoal(factor, size.current.w / 2, size.current.h / 2),
      pan: (dx, dy) => {
        const { w, h } = size.current;
        const k = unitsPerPixel(goal.current, w, h) * Math.min(w, h);
        anchor.current = null;
        goal.current = { ...goal.current, cx: goal.current.cx + dx * k, cy: goal.current.cy + dy * k };
        touch();
      },
      goTo: (v, animate = true) => {
        jump(v, animate);
      },
      home: () => jump(latest.current.home, true),
      back: () => {
        const h = history.current;
        if (h.index === 0) return;
        h.index--;
        jump(h.views[h.index]!, true);
        lastCommit.current = 0;
        reportHistory();
      },
      forward: () => {
        const h = history.current;
        if (h.index >= h.views.length - 1) return;
        h.index++;
        jump(h.views[h.index]!, true);
        lastCommit.current = 0;
        reportHistory();
      },
      clearOrbit: () => {
        orbitPoint.current = null;
        overlayDirty.current = true;
      },
      setOrbitPoint: (c) => {
        orbitPoint.current = c;
        overlayDirty.current = true;
      },
      info: () => {
        const v = view.current;
        const hv = hover.current;
        const ob = orbitPoint.current;
        const limit = latest.current.maxIter;
        return {
          view: { ...v },
          hover: hv,
          hoverSample: hv ? escapeSample(hv[0], hv[1], limit) : null,
          orbitPoint: ob,
          orbitSample: ob ? escapeSample(ob[0], ob[1], limit) : null,
          renderScale: adaptive.current.scale,
          renderMs: lastMs.current,
          width: size.current.w,
          height: size.current.h,
          animating: goal.current !== view.current && !sameViewExact(goal.current, view.current),
          precision: precisionLevel(v.r),
          depth: depthFraction(v.r),
          frames: frames.current,
        };
      },
    };
    handle.current = controller;
    reportHistory();
    return () => {
      handle.current = null;
    };
  }, [handle, jump, reportHistory, touch, zoomGoal]);

  // ---- WebGL setup -----------------------------------------------------------------------------
  useEffect(() => {
    const canvas = glCanvas.current;
    if (!canvas) return;
    try {
      engine.current = new MandelGL(canvas);
      engine.current.setPalette(latest.current.palette);
    } catch {
      setFailed(true);
      return;
    }
    dirty.current = true;
    miniDirty.current = true;
    // A GPU that is reset (a very long frame, a driver restart) loses the context: rebuild it when the browser restores it.
    const onRestored = () => {
      try {
        engine.current = new MandelGL(canvas);
        engine.current.setPalette(latest.current.palette);
        refKey.current = '';
        adaptive.current.reset();
        dirty.current = true;
      } catch {
        setFailed(true);
      }
    };
    canvas.addEventListener('webglcontextrestored', onRestored);
    return () => {
      canvas.removeEventListener('webglcontextrestored', onRestored);
      engine.current?.destroy();
      engine.current = null;
    };
  }, []);

  useEffect(() => {
    engine.current?.setPalette(palette);
    dirty.current = true;
    miniDirty.current = true;
  }, [palette]);

  useEffect(() => {
    dirty.current = true;
    miniDirty.current = true;
  }, [mode, maxIter, samples, theme.scheme]);

  // ---- size ------------------------------------------------------------------------------------
  useEffect(() => {
    const stack = stackRef.current;
    if (!stack) return;
    const measure = () => {
      const r = stack.getBoundingClientRect();
      const dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 2));
      const next = { w: Math.max(1, Math.round(r.width)), h: Math.max(1, Math.round(r.height)), dpr };
      if (next.w === size.current.w && next.h === size.current.h && next.dpr === size.current.dpr) return;
      size.current = next;
      const top = topCanvas.current;
      if (top) {
        top.width = Math.round(next.w * dpr);
        top.height = Math.round(next.h * dpr);
      }
      dirty.current = true;
      overlayDirty.current = true;
      miniDirty.current = true;
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(stack);
    return () => observer.disconnect();
  }, []);

  // ---- drawing -----------------------------------------------------------------------------------
  const drawMain = useCallback(() => {
    const gl = engine.current;
    const canvas = glCanvas.current;
    if (!gl || !canvas || size.current.w === 0) return;
    const { w, h, dpr } = size.current;
    const s = adaptive.current.scale;
    const dims = backingSize(w, h, dpr, s);
    if (canvas.width !== dims.width || canvas.height !== dims.height) {
      canvas.width = dims.width;
      canvas.height = dims.height;
    }
    const v = view.current;
    const limit = Math.min(latest.current.maxIter, MAX_ITERATIONS);
    const key = `${v.cx},${v.cy},${limit}`;
    if (key !== refKey.current) {
      refKey.current = key;
      gl.setReference(referenceOrbit(v.cx, v.cy, limit));
    }
    const t0 = performance.now();
    gl.draw({
      pix: v.r / (Math.min(dims.width, dims.height) / 2),
      centre: [v.cx, v.cy],
      maxIter: limit,
      samples: latest.current.samples ?? 1,
      mode: latest.current.mode,
      shortcut: v.r > 2e-4,
    });
    void t0;
    drawnScale.current = s;
    frames.current++;
  }, []);

  const drawMini = useCallback(() => {
    // The Julia set is drawn on the CPU into a small 2D canvas (a second WebGL context for 150
    // pixels square is not worth its cost); it uses the same colour mode as the main picture.
    const canvas = miniCanvas.current;
    const c = hover.current;
    if (!canvas || !c) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    if (!miniImage.current) miniImage.current = ctx.createImageData(MINI_SIZE, MINI_SIZE);
    const limit = Math.min(latest.current.maxIter, 250);
    renderJulia(miniImage.current.data, MINI_SIZE, c, limit, latest.current.mode, latest.current.palette);
    ctx.putImageData(miniImage.current, 0, 0);
  }, []);

  const drawOverlay = useCallback(() => {
    const canvas = topCanvas.current;
    const t = themeRef.current;
    if (!canvas || !t.ready || size.current.w === 0) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const { w, h, dpr } = size.current;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const c = t.colors;
    const ob = orbitPoint.current;
    if (ob && latest.current.showOrbit !== false) {
      const points = orbit(ob[0], ob[1], ORBIT_POINTS);
      const all: [number, number][] = [[0, 0], ...points];
      const screen = all.map(([re, im]) => complexToScreen(view.current, w, h, re, im));
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      // A dark under-stroke keeps the orbit legible on any colouring.
      for (const pass of [0, 1]) {
        ctx.beginPath();
        screen.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
        ctx.lineWidth = pass === 0 ? 4 : 1.6;
        ctx.strokeStyle = pass === 0 ? 'rgb(0 0 0 / 0.55)' : 'rgb(255 255 255 / 0.95)';
        ctx.stroke();
      }
      screen.forEach(([x, y], i) => {
        if (x < -50 || y < -50 || x > w + 50 || y > h + 50) return;
        ctx.beginPath();
        ctx.arc(x, y, i === 0 ? 3.5 : 2.4, 0, Math.PI * 2);
        ctx.fillStyle = i === 0 ? 'rgb(255 255 255)' : 'rgb(255 214 10)';
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.strokeStyle = 'rgb(0 0 0 / 0.7)';
        ctx.stroke();
      });
      const [cx, cy] = complexToScreen(view.current, w, h, ob[0], ob[1]);
      ctx.beginPath();
      ctx.arc(cx, cy, 7, 0, Math.PI * 2);
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = 'rgb(0 0 0 / 0.7)';
      ctx.stroke();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = 'rgb(255 255 255)';
      ctx.stroke();
    }
    const b = box.current;
    if (b) {
      ctx.setLineDash([5, 4]);
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = 'rgb(0 0 0 / 0.6)';
      ctx.strokeRect(Math.min(b.x0, b.x1), Math.min(b.y0, b.y1), Math.abs(b.x1 - b.x0), Math.abs(b.y1 - b.y0));
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = 'rgb(255 255 255)';
      ctx.strokeRect(Math.min(b.x0, b.x1), Math.min(b.y0, b.y1), Math.abs(b.x1 - b.x0), Math.abs(b.y1 - b.y0));
      ctx.setLineDash([]);
    }
    void c;
  }, []);

  // ---- the loop ------------------------------------------------------------------------------------
  useAnimationLoop(
    ({ dt }) => {
      const now = performance.now();
      const v = view.current;
      const g = goal.current;
      let animating = false;
      if (v.cx !== g.cx || v.cy !== g.cy || v.r !== g.r) {
        const k = reduced ? 1 : 1 - Math.exp(-dt * 10);
        const lr = Math.log(v.r) + (Math.log(g.r) - Math.log(v.r)) * k;
        const near = Math.abs(Math.log(g.r) - Math.log(v.r)) < 2e-3 && Math.hypot(g.cx - v.cx, g.cy - v.cy) < g.r * 2e-3;
        const r = near ? g.r : Math.exp(lr);
        const a = anchor.current;
        if (near) {
          view.current = { ...g };
          anchor.current = null;
        } else if (a) {
          const { w, h } = size.current;
          const unit = r / (Math.min(w, h) / 2);
          view.current = { cx: a.re - (a.px - w / 2) * unit, cy: a.im + (a.py - h / 2) * unit, r };
        } else {
          view.current = { cx: v.cx + (g.cx - v.cx) * k, cy: v.cy + (g.cy - v.cy) * k, r };
        }
        animating = true;
        dirty.current = true;
        overlayDirty.current = true;
        lastInteract.current = now;
      }
      const moving = animating || dragging.current || now - lastInteract.current < 140;
      const gl = engine.current;
      const finished = gl?.fence.poll(now);
      if (finished !== null && finished !== undefined) {
        lastMs.current = finished;
        adaptive.current.measure(finished, drawnScale.current);
      }
      if (adaptive.current.retarget(moving, now)) dirty.current = true;
      if (dirty.current && !gl?.fence.busy) {
        dirty.current = false;
        drawMain();
        overlayDirty.current = true;
      }
      if (overlayDirty.current) {
        overlayDirty.current = false;
        drawOverlay();
      }
      if (miniDirty.current && showJulia && now - lastMini.current > 60) {
        miniDirty.current = false;
        lastMini.current = now;
        drawMini();
      }
      if (!animating && now - lastCommit.current > 450 && lastCommit.current !== 0) {
        lastCommit.current = 0;
        commitView();
      }
    },
    { running: !failed, target: stageRef, maxDt: 0.1 },
  );

  // A first picture even when the loop is not ticking yet (off screen): the loop draws it on entry.
  useEffect(() => {
    dirty.current = true;
    overlayDirty.current = true;
  }, [theme.colors]);

  // ---- pointer, wheel and keyboard -------------------------------------------------------------------
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ startX: number; startY: number; moved: boolean; lastDist: number; mode: DragMode; startedAt: number } | null>(null);

  const localPoint = (e: { clientX: number; clientY: number }) => {
    const rect = topCanvas.current!.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const setHover = useCallback(
    (x: number, y: number) => {
      if (size.current.w === 0) return;
      hover.current = pointToComplex(x, y);
      miniDirty.current = true;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const onPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = localPoint(e);
    pointers.current.set(e.pointerId, p);
    const mode: DragMode = e.shiftKey ? (dragMode === 'box' ? 'pan' : 'box') : dragMode;
    if (pointers.current.size === 1) {
      gesture.current = { startX: p.x, startY: p.y, moved: false, lastDist: 0, mode, startedAt: performance.now() };
      // Grabbing stops any animation where it is.
      goal.current = { ...view.current };
      anchor.current = null;
    } else if (pointers.current.size === 2 && gesture.current) {
      const [a, b] = [...pointers.current.values()] as [{ x: number; y: number }, { x: number; y: number }];
      gesture.current.lastDist = Math.hypot(a.x - b.x, a.y - b.y);
      gesture.current.moved = true;
      gesture.current.mode = 'pan';
      box.current = null;
    }
    dragging.current = true;
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const p = localPoint(e);
    const prev = pointers.current.get(e.pointerId);
    if (!prev) {
      if (e.pointerType === 'mouse') setHover(p.x, p.y);
      return;
    }
    pointers.current.set(e.pointerId, p);
    const g = gesture.current;
    if (!g) return;
    const { w, h } = size.current;
    if (pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()] as [{ x: number; y: number }, { x: number; y: number }];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      if (g.lastDist > 0 && dist > 0) {
        const factor = dist / g.lastDist;
        const unit = unitsPerPixel(view.current, w, h);
        // The pinch also drags: the midpoint moves by half of the pointer's movement.
        let next = zoomAbout(view.current, w, h, mid.x, mid.y, factor);
        next = { ...next, cx: next.cx - ((p.x - prev.x) / 2) * unit, cy: next.cy + ((p.y - prev.y) / 2) * unit };
        view.current = next;
        goal.current = { ...next };
      }
      g.lastDist = dist;
      touch();
      overlayDirty.current = true;
      return;
    }
    const dx = p.x - prev.x;
    const dy = p.y - prev.y;
    if (!g.moved && Math.hypot(p.x - g.startX, p.y - g.startY) > 4) g.moved = true;
    if (!g.moved) return;
    if (g.mode === 'box') {
      box.current = { x0: g.startX, y0: g.startY, x1: p.x, y1: p.y };
      overlayDirty.current = true;
      return;
    }
    const unit = unitsPerPixel(view.current, w, h);
    view.current = { ...view.current, cx: view.current.cx - dx * unit, cy: view.current.cy + dy * unit };
    goal.current = { ...view.current };
    touch();
    overlayDirty.current = true;
  };

  const endPointer = (e: ReactPointerEvent<HTMLCanvasElement>, cancelled = false) => {
    const p = localPoint(e);
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.delete(e.pointerId);
    const g = gesture.current;
    if (pointers.current.size === 0) {
      dragging.current = false;
      if (g && !cancelled) {
        const { w, h } = size.current;
        if (g.moved && g.mode === 'box' && box.current) {
          const b = box.current;
          if (Math.abs(b.x1 - b.x0) > 6 && Math.abs(b.y1 - b.y0) > 6) jump(boxView(view.current, w, h, b.x0, b.y0, b.x1, b.y1), true);
        } else if (!g.moved) {
          // A click: draw the orbit of this point and show its Julia set.
          orbitPoint.current = pointToComplex(p.x, p.y);
          hover.current = orbitPoint.current;
          miniDirty.current = true;
          overlayDirty.current = true;
        } else {
          lastCommit.current = performance.now();
        }
      }
      box.current = null;
      overlayDirty.current = true;
      gesture.current = null;
    } else if (pointers.current.size === 1 && g) {
      g.lastDist = 0;
      const rest = [...pointers.current.values()][0]!;
      g.startX = rest.x;
      g.startY = rest.y;
    }
  };

  useEffect(() => {
    // A native, non-passive listener: React's onWheel cannot stop the page from scrolling.
    const el = topCanvas.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
        const rect = el.getBoundingClientRect();
      const delta = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
      zoomGoal(Math.exp(-delta * (e.ctrlKey ? 0.01 : 0.0018)), e.clientX - rect.left, e.clientY - rect.top);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomGoal]);

  const onDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const p = localPoint(e);
    zoomGoal(e.shiftKey ? 1 / 3 : 3, p.x, p.y);
  };

  const onKeyDown = (e: ReactKeyboardEvent<HTMLCanvasElement>) => {
    if (onKey?.(e)) {
      e.preventDefault();
      return;
    }
    if (e.ctrlKey || e.metaKey) return;
    const c = handle.current;
    if (!c) return;
    const map: Record<string, () => void> = {
      ArrowLeft: () => c.pan(-0.1, 0),
      ArrowRight: () => c.pan(0.1, 0),
      ArrowUp: () => c.pan(0, 0.1),
      ArrowDown: () => c.pan(0, -0.1),
      '+': () => c.zoom(2),
      '=': () => c.zoom(2),
      '-': () => c.zoom(0.5),
      _: () => c.zoom(0.5),
      Home: c.home,
      r: c.home,
      Backspace: c.back,
      Escape: c.clearOrbit,
    };
    const run = e.altKey && e.key === 'ArrowLeft' ? c.back : e.altKey && e.key === 'ArrowRight' ? c.forward : map[e.key];
    if (run) {
      e.preventDefault();
      run();
    }
  };

  // ---- readouts on the stage -------------------------------------------------------------------------
  const hoverText = useSampler(() => (hover.current ? `${formatCoordinate(hover.current[0], view.current.r)} ${hover.current[1] < 0 ? '−' : '+'} ${formatCoordinate(Math.abs(hover.current[1]), view.current.r)}i` : 'Hover or tap a point'), { hz: 6, active: !failed });

  // The Julia set of the point under the pointer lives in the panel (the explorer passes the element), never over the picture.
  const julia = (
    <figure className={styles.mini} data-testid="julia-mini">
      <canvas
        ref={(el) => {
          miniCanvas.current = el;
          if (el) miniDirty.current = true;
        }}
        className={styles.miniCanvas}
        width={MINI_SIZE}
        height={MINI_SIZE}
        role="img"
        aria-label="Julia set for the point under the pointer"
      />
      <figcaption className={styles.miniCaption}>
        <span>Julia set for c</span>
        <span className={styles.miniC}>{hoverText}</span>
      </figcaption>
    </figure>
  );

  if (failed) {
    return (
      <Stage label={label} aspect={aspect} narrowAspect="1 / 1" containerRef={stageRef} snapshot={false} fullscreen={false}>
        <NoWebGL what="The Mandelbrot viewer" />
      </Stage>
    );
  }

  return (
    <Stage
      label={label}
      aspect={aspect}
      narrowAspect="1 / 1"
      containerRef={stageRef}
      snapshotName={snapshotName}
      touch="capture"
    >
      <div ref={stackRef} className={styles.stack}>
        <canvas ref={glCanvas} className={styles.gl} aria-hidden="true" data-mandel-gl />
        <canvas
          ref={topCanvas}
          className={styles.top}
          data-dragmode={dragMode}
          role="img"
          tabIndex={0}
          aria-label={`${label}. Drag to move, scroll or pinch to zoom, click a point to draw its orbit. Arrow keys move, plus and minus zoom, Home resets.`}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={(e) => endPointer(e)}
          onPointerCancel={(e) => endPointer(e, true)}
          onPointerLeave={(e) => {
            if (!pointers.current.has(e.pointerId)) overlayDirty.current = true;
          }}
          onDoubleClick={onDoubleClick}
          onKeyDown={onKeyDown}
        />
      </div>
      {showJulia && juliaHost && createPortal(julia, juliaHost)}
    </Stage>
  );
}

function sameViewExact(a: View, b: View) {
  return a.cx === b.cx && a.cy === b.cy && a.r === b.r;
}

