import { useCallback, useEffect, useRef } from 'react';
import { useHiDPICanvas, useThemeColors, type ThemeColor } from '../../kit';

export type DrawFn<K extends string> = (ctx: CanvasRenderingContext2D, w: number, h: number, colors: Record<K, ThemeColor>, scheme: 'light' | 'dark') => void;

/**
 * A HiDPI canvas whose drawing is a pure function of the latest state: it is redrawn after every
 * render in which `deps` changed, when the canvas is resized and when the theme changes. `redraw()`
 * draws on demand (from an animation loop).
 */
export function useDrawn<K extends string>(spec: Record<K, string>, draw: DrawFn<K>, deps: readonly unknown[]) {
  const { ref, get2d, metricsRef, metrics } = useHiDPICanvas();
  const theme = useThemeColors(spec);
  const drawRef = useRef(draw);
  drawRef.current = draw;
  const themeRef = useRef(theme);
  themeRef.current = theme;
  const redraw = useCallback(() => {
    const ctx = get2d();
    const { width, height } = metricsRef.current;
    const t = themeRef.current;
    if (!ctx || !t.ready || width === 0) return;
    ctx.clearRect(0, 0, width, height);
    drawRef.current(ctx, width, height, t.colors, t.scheme);
  }, [get2d, metricsRef]);
  useEffect(() => {
    redraw();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [redraw, metrics, theme.colors, ...deps]);
  return { ref, redraw, metrics, metricsRef, theme };
}
