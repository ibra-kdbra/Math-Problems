import { useEffect, useRef, useState, type RefObject } from 'react';
import { useInView } from './useInView';
import { usePageVisible } from './usePageVisible';

export interface Frame {
  /** Seconds since the previous frame, at most `maxDt`. */
  dt: number;
  /** Seconds the loop has been active in total (excludes paused periods). */
  time: number;
  /** Frames since the loop was last started. */
  index: number;
}

export interface AnimationLoopOptions {
  /** The loop runs only while this is true (and the element is on screen and the tab visible). */
  running: boolean;
  /** Element whose visibility pauses the loop; omit to ignore scrolling. */
  target?: RefObject<Element | null>;
  /** Longest `dt` handed to the callback, so a stall does not make the simulation jump. */
  maxDt?: number;
  /** Cap the frame rate (frames per second); default is the display rate. */
  fps?: number;
}

/**
 * requestAnimationFrame loop that stops by itself when it cannot be seen: the element scrolled
 * out of view, the tab is hidden, or `running` is false. Returns whether it is currently ticking.
 * The callback may change on every render; the latest one is always used.
 */
export function useAnimationLoop(callback: (frame: Frame) => void, options: AnimationLoopOptions): boolean {
  const { running, target, maxDt = 0.05, fps } = options;
  const fallbackRef = useRef<Element | null>(null);
  const inView = useInView(target ?? fallbackRef);
  const visible = usePageVisible();
  const active = running && (target ? inView : true) && visible;
  const latest = useRef(callback);
  latest.current = callback;
  // Updated during render, so a frame that was already scheduled when the loop was paused (before
  // the effect cleanup cancels it) does not advance the simulation.
  const activeRef = useRef(active);
  activeRef.current = active;
  const [ticking, setTicking] = useState(false);

  useEffect(() => {
    if (!active) {
      setTicking(false);
      return;
    }
    setTicking(true);
    let raf = 0;
    let last = 0;
    let total = 0;
    let index = 0;
    const minGap = fps ? 1000 / fps - 1 : 0;
    const tick = (now: number) => {
      if (!activeRef.current) return;
      raf = requestAnimationFrame(tick);
      if (last === 0) {
        last = now;
        return;
      }
      const gap = now - last;
      if (gap < minGap) return;
      last = now;
      const dt = Math.min(gap / 1000, maxDt);
      total += dt;
      latest.current({ dt, time: total, index: index++ });
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      setTicking(false);
    };
  }, [active, fps, maxDt]);

  return ticking;
}
