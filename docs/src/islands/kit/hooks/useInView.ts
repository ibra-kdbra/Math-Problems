import { useEffect, useState, type RefObject } from 'react';

/**
 * True while `ref`'s element intersects the viewport (plus `rootMargin`). Assumes visible where
 * IntersectionObserver is missing, and before the first observation arrives.
 */
export function useInView(ref: RefObject<Element | null>, rootMargin = '80px'): boolean {
  const [inView, setInView] = useState(true);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver((entries) => setInView(entries[entries.length - 1]!.isIntersecting), { rootMargin });
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, rootMargin]);
  return inView;
}
