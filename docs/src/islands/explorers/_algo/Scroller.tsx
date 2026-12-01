import { useEffect, useRef, useState, type ReactNode } from 'react';

/**
 * A block that scrolls when its content is wider or taller than it is. While it scrolls it is a
 * labelled, keyboard-focusable region (arrow keys scroll it), as WCAG requires; when everything fits it
 * stays out of the tab order.
 */
export function Scroller({ className, label, children }: { className?: string; label: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [scrolls, setScrolls] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const check = () => setScrolls(el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1);
    check();
    const resize = new ResizeObserver(check);
    resize.observe(el);
    const mutate = new MutationObserver(check);
    mutate.observe(el, { childList: true, subtree: true, characterData: true });
    return () => {
      resize.disconnect();
      mutate.disconnect();
    };
  }, []);
  return (
    <div ref={ref} className={className} tabIndex={scrolls ? 0 : undefined} role={scrolls ? 'region' : undefined} aria-label={scrolls ? label : undefined}>
      {children}
    </div>
  );
}
