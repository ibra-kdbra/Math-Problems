/**
 * Wide displayed equations scroll sideways on small screens; make each one that actually overflows
 * reachable with the keyboard (WCAG 2.1.1, axe "scrollable-region-focusable").
 */
import { ui } from './ui';

export function initScrollables() {
  const update = () => {
    for (const el of document.querySelectorAll<HTMLElement>('.katex-display')) {
      const scrollable = el.scrollWidth > el.clientWidth;
      if (scrollable && !el.hasAttribute('tabindex')) {
        el.tabIndex = 0;
        el.setAttribute('role', 'group');
        el.setAttribute('aria-label', ui('equation.scroll', 'Equation (scrolls horizontally)'));
      } else if (!scrollable && el.getAttribute('role') === 'group') {
        el.removeAttribute('tabindex');
        el.removeAttribute('role');
        el.removeAttribute('aria-label');
      }
    }
  };
  update();
  // Sizes change once the KaTeX fonts have loaded.
  void document.fonts?.ready.then(update);
  window.addEventListener('load', update);
  let timer = 0;
  window.addEventListener('resize', () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(update, 150);
  });
}
