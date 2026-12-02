import { useEffect, useRef, useState } from 'react';

/**
 * Samples `read()` at `hz` while `active` and returns the latest value, so numbers shown next to a
 * 60 fps animation re-render ten times a second instead of sixty. Reads once when it becomes inactive
 * so the display shows the final value; `deps` forces a fresh read (for example after a manual step).
 */
export function useSampler<T>(read: () => T, { hz = 10, active = true, deps = [] }: { hz?: number; active?: boolean; deps?: readonly unknown[] } = {}): T {
  const readRef = useRef(read);
  readRef.current = read;
  const [value, setValue] = useState<T>(() => read());
  useEffect(() => {
    setValue(readRef.current());
    if (!active) return;
    const id = window.setInterval(() => setValue(readRef.current()), 1000 / hz);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, hz, ...deps]);
  return value;
}
