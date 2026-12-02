import { useEffect, type RefObject } from 'react';
import { useDrawn, type DrawFn } from './useDrawn';
import styles from './algo.module.css';

/**
 * A canvas that owns its HiDPI backing store and theme colours, for a view that a hook produces (so the canvas
 * can mount after the hook that draws it). `redrawRef` receives a function that draws on demand.
 */
export function DrawnCanvas<K extends string>({
  spec,
  draw,
  deps,
  label,
  redrawRef,
  tabIndex,
  className,
}: {
  spec: Record<K, string>;
  draw: DrawFn<K>;
  deps: readonly unknown[];
  label: string;
  redrawRef?: RefObject<(() => void) | null>;
  tabIndex?: number;
  className?: string;
}) {
  const { ref, redraw } = useDrawn(spec, draw, deps);
  useEffect(() => {
    if (redrawRef) redrawRef.current = redraw;
    return () => {
      if (redrawRef) redrawRef.current = null;
    };
  }, [redraw, redrawRef]);
  return <canvas ref={ref} className={className ?? styles.canvas} role="img" aria-label={label} tabIndex={tabIndex} />;
}
