import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';

export interface CanvasMetrics {
  /** Size in CSS pixels. */
  width: number;
  height: number;
  /** Device pixel ratio actually used (capped by `maxDpr`). */
  dpr: number;
  /** Size of the backing store in device pixels. */
  pixelWidth: number;
  pixelHeight: number;
}

export interface HiDPICanvas {
  ref: RefObject<HTMLCanvasElement | null>;
  /** Re-renders the component when the size changes. */
  metrics: CanvasMetrics;
  /** The same numbers, always current, for use inside animation callbacks. */
  metricsRef: RefObject<CanvasMetrics>;
  /** 2D context whose transform maps CSS pixels to device pixels. Call at the start of each frame. */
  get2d: () => CanvasRenderingContext2D | null;
}

const EMPTY: CanvasMetrics = { width: 0, height: 0, dpr: 1, pixelWidth: 0, pixelHeight: 0 };

/**
 * Keeps a canvas sharp: its backing store follows its CSS size times devicePixelRatio (capped at
 * `maxDpr`, default 2, to bound fill cost) and is resized whenever the element resizes. Size the
 * canvas with CSS (the Stage component gives it 100% x 100% of a box with a reserved aspect ratio).
 */
export function useHiDPICanvas({ maxDpr = 2, onResize }: { maxDpr?: number; onResize?: (m: CanvasMetrics) => void } = {}): HiDPICanvas {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const [metrics, setMetrics] = useState<CanvasMetrics>(EMPTY);
  const metricsRef = useRef<CanvasMetrics>(EMPTY);
  const onResizeRef = useRef(onResize);
  onResizeRef.current = onResize;

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const measure = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, maxDpr));
      const width = Math.max(1, Math.round(rect.width));
      const height = Math.max(1, Math.round(rect.height));
      const pixelWidth = Math.round(width * dpr);
      const pixelHeight = Math.round(height * dpr);
      const prev = metricsRef.current;
      if (prev.pixelWidth === pixelWidth && prev.pixelHeight === pixelHeight && prev.dpr === dpr) return;
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
      const next = { width, height, dpr, pixelWidth, pixelHeight };
      metricsRef.current = next;
      setMetrics(next);
      onResizeRef.current?.(next);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [maxDpr]);

  const get2d = useCallback(() => {
    const ctx = ref.current?.getContext('2d') ?? null;
    if (ctx) ctx.setTransform(metricsRef.current.dpr, 0, 0, metricsRef.current.dpr, 0, 0);
    return ctx;
  }, []);

  return { ref, metrics, metricsRef, get2d };
}
