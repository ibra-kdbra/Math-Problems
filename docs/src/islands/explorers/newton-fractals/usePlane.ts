/** A part of the complex plane on a canvas: drag to move, wheel or pinch to zoom, grab a point, click. */
import { useCallback, useEffect, useMemo, useRef, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import type { CanvasMetrics } from '../../kit/hooks/useHiDPICanvas';
import { screenToComplex, unitsPerPixel, type View } from '../_mandelbrot/mandelbrot';
import type { Complex } from './newton';

export interface PlaneOptions {
  canvasRef: RefObject<HTMLCanvasElement | null>;
  metricsRef: RefObject<CanvasMetrics>;
  initial: View;
  /** Smallest and largest radius of the view. */
  range: readonly [number, number];
  /** Jump instead of gliding (reduced motion). */
  still: boolean;
  /** The pointer goes down at z: what to do with every move if something is there to drag, else null. `reach` is in plane units. */
  grab: (z: Complex, reach: number) => ((z: Complex, reach: number) => void) | null;
  onClick: (z: Complex) => void;
  onHover: (z: Complex | null) => void;
  /** The visitor moved or zoomed the view. */
  onMove: () => void;
  /** Double click zooms in (off where a click already leads elsewhere). */
  doubleClick: boolean;
}

interface Point {
  x: number;
  y: number;
}
/** How close to a point the pointer has to be, in pixels. */
const REACH = { mouse: 12, touch: 26 };

export function usePlane(options: PlaneOptions) {
  const latest = useRef(options);
  latest.current = options;
  const { canvasRef, metricsRef } = options;
  const view = useRef<View>({ ...options.initial });
  const goal = useRef<View>({ ...options.initial });
  /** While zooming: the point of the plane that stays at this pixel. */
  const anchor = useRef<{ z: readonly [number, number]; at: Point } | null>(null);
  const changed = useRef(0);
  const pointers = useRef(new Map<number, Point>());
  const gesture = useRef<{ from: Point; moved: boolean; spread: number; drag: ((z: Complex, reach: number) => void) | null } | null>(null);

  const touch = () => (changed.current = performance.now());
  const toPlane = useCallback((p: Point): Complex => screenToComplex(view.current, metricsRef.current.width, metricsRef.current.height, p.x, p.y), [metricsRef]);
  const clamp = (v: View): View => {
    const [least, most] = latest.current.range;
    const inside = (x: number) => Math.min(most, Math.max(-most, x));
    return { cx: inside(v.cx), cy: inside(v.cy), r: Math.min(most, Math.max(least, v.r)) };
  };

  const goTo = useCallback((next: View, glide = true) => {
    goal.current = clamp(next);
    anchor.current = null;
    if (!glide || latest.current.still) view.current = { ...goal.current };
    touch();
  }, []);

  /** Zoom in by `factor` around a pixel (default: the middle). */
  const zoom = useCallback(
    (factor: number, at?: Point) => {
      const { width, height } = metricsRef.current;
      if (!width) return;
      const p = at ?? { x: width / 2, y: height / 2 };
      const z = toPlane(p);
      const r = clamp({ ...goal.current, r: goal.current.r / factor }).r;
      const unit = r / (Math.min(width, height) / 2);
      anchor.current = { z, at: p };
      goal.current = { cx: z[0] - (p.x - width / 2) * unit, cy: z[1] + (p.y - height / 2) * unit, r };
      if (latest.current.still) view.current = { ...goal.current };
      latest.current.onMove();
      touch();
    },
    [metricsRef, toPlane],
  );

  /** Move by fractions of the shorter side. */
  const pan = useCallback(
    (dx: number, dy: number) => {
      goTo({ ...goal.current, cx: goal.current.cx + 2 * dx * goal.current.r, cy: goal.current.cy + 2 * dy * goal.current.r });
      latest.current.onMove();
    },
    [goTo],
  );

  /** Glide towards the goal; true while the view is moving. */
  const tick = useCallback(
    (dt: number): boolean => {
      const [v, g] = [view.current, goal.current];
      if (v.cx === g.cx && v.cy === g.cy && v.r === g.r) return false;
      const k = 1 - Math.exp(-dt * 10);
      const ratio = Math.log(g.r / v.r);
      const { width, height } = metricsRef.current;
      if (Math.abs(ratio) < 2e-3 && Math.hypot(g.cx - v.cx, g.cy - v.cy) < g.r * 2e-3) {
        view.current = { ...g };
        anchor.current = null;
      } else {
        const r = v.r * Math.exp(ratio * k);
        const a = anchor.current;
        const unit = r / (Math.min(width, height) / 2);
        view.current = a ? { cx: a.z[0] - (a.at.x - width / 2) * unit, cy: a.z[1] + (a.at.y - height / 2) * unit, r } : { cx: v.cx + (g.cx - v.cx) * k, cy: v.cy + (g.cy - v.cy) * k, r };
      }
      touch();
      return true;
    },
    [metricsRef],
  );

  useEffect(() => {
    // A native, non-passive listener: React's onWheel cannot stop the page from scrolling.
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const box = canvas.getBoundingClientRect();
      const delta = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
      zoom(Math.exp(-delta * (e.ctrlKey ? 0.01 : 0.0018)), { x: e.clientX - box.left, y: e.clientY - box.top });
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [canvasRef, zoom]);

  const handlers = useMemo(() => {
    const at = (e: { clientX: number; clientY: number }): Point => {
      const box = canvasRef.current!.getBoundingClientRect();
      return { x: e.clientX - box.left, y: e.clientY - box.top };
    };
    const reach = (e: ReactPointerEvent) => (e.pointerType === 'mouse' ? REACH.mouse : REACH.touch) * unitsPerPixel(view.current, metricsRef.current.width, metricsRef.current.height);
    const spreadOf = () => {
      const [a, b] = [...pointers.current.values()] as [Point, Point];
      return { size: Math.hypot(a.x - b.x, a.y - b.y), middle: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
    };
    const end = (e: ReactPointerEvent<HTMLCanvasElement>) => {
      if (!pointers.current.delete(e.pointerId)) return;
      const g = gesture.current;
      if (!g) return;
      if (pointers.current.size) {
        g.spread = 0;
        return;
      }
      gesture.current = null;
      if (e.type === 'pointerup' && !g.moved && !g.drag) latest.current.onClick(toPlane(at(e)));
      touch();
    };
    return {
      onPointerDown(e: ReactPointerEvent<HTMLCanvasElement>) {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        const p = at(e);
        pointers.current.set(e.pointerId, p);
        if (pointers.current.size === 1) {
          const z = toPlane(p);
          goal.current = { ...view.current }; // grabbing stops the view where it is
          gesture.current = { from: p, moved: false, spread: 0, drag: latest.current.grab(z, reach(e)) };
        } else if (pointers.current.size === 2 && gesture.current) {
          gesture.current = { ...gesture.current, moved: true, drag: null, spread: spreadOf().size };
        }
      },
      onPointerMove(e: ReactPointerEvent<HTMLCanvasElement>) {
        const p = at(e);
        const before = pointers.current.get(e.pointerId);
        const g = gesture.current;
        if (!before || !g) {
          if (e.pointerType === 'mouse') latest.current.onHover(toPlane(p));
          return;
        }
        pointers.current.set(e.pointerId, p);
        const { width, height } = metricsRef.current;
        const unit = unitsPerPixel(view.current, width, height);
        if (pointers.current.size > 1) {
          const { size, middle } = spreadOf();
          const z = toPlane(middle);
          const r = clamp({ ...view.current, r: g.spread > 0 && size > 0 ? (view.current.r * g.spread) / size : view.current.r }).r;
          const k = r / (Math.min(width, height) / 2);
          // The point between the fingers stays between them, and the picture follows half of each finger's way.
          view.current = clamp({ cx: z[0] - (middle.x - width / 2) * k - ((p.x - before.x) / 2) * k, cy: z[1] + (middle.y - height / 2) * k + ((p.y - before.y) / 2) * k, r });
          goal.current = { ...view.current };
          g.spread = size;
          latest.current.onMove();
        } else {
          if (!g.moved && Math.hypot(p.x - g.from.x, p.y - g.from.y) <= 4) return;
          g.moved = true;
          if (g.drag) g.drag(toPlane(p), reach(e));
          else {
            view.current = clamp({ ...view.current, cx: view.current.cx - (p.x - before.x) * unit, cy: view.current.cy + (p.y - before.y) * unit });
            goal.current = { ...view.current };
            latest.current.onMove();
          }
        }
        touch();
      },
      onPointerUp: end,
      onPointerCancel: end,
      onPointerLeave: () => latest.current.onHover(null),
      onDoubleClick(e: React.MouseEvent<HTMLCanvasElement>) {
        if (latest.current.doubleClick) zoom(e.shiftKey ? 1 / 3 : 3, at(e));
      },
    };
  }, [canvasRef, metricsRef, toPlane, zoom]);

  /** Being dragged, or moved a moment ago. */
  const moving = useCallback((now: number) => pointers.current.size > 0 || now - changed.current < 140, []);
  return { view, goal, goTo, zoom, pan, tick, moving, handlers };
}
