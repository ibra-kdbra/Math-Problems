import { useEffect, useState, type RefObject } from 'react';

/** Frame width (rem) from which the workbench docks its panel; keep in sync with the kit's ExplorerFrame. */
const DOCK_REM = 44;

/**
 * Whether the explorer frame around `ref` has its controls panel docked beside the stage (true) or as a
 * bottom sheet opened by a Controls button over the stage (false). Charts use it to keep their axes clear of
 * that button.
 */
export function useDocked(ref: RefObject<HTMLElement | null>): boolean {
  const [docked, setDocked] = useState(true);
  useEffect(() => {
    const frame = ref.current?.closest<HTMLElement>('[data-explorer-frame]');
    if (!frame) return;
    const measure = () => {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      setDocked(frame.clientWidth >= DOCK_REM * rem);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(frame);
    return () => observer.disconnect();
  }, [ref]);
  return docked;
}
