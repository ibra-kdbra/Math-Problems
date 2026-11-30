/** Navigation drawer below 1024px (issue #360) and remembered open/closed sidebar groups. */
const DESKTOP = window.matchMedia('(min-width: 64rem)');

export function initDrawer() {
  const toggle = document.querySelector<HTMLButtonElement>('[data-nav-toggle]');
  const nav = document.querySelector<HTMLElement>('[data-nav]');
  const backdrop = document.querySelector<HTMLElement>('[data-nav-backdrop]');
  if (!toggle || !nav) return;
  const main = document.getElementById('main');
  const footer = document.querySelector<HTMLElement>('.site-footer');

  const setOpen = (open: boolean, focusToggle = true) => {
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', (open ? toggle.dataset.labelClose : toggle.dataset.labelOpen) ?? '');
    nav.toggleAttribute('data-open', open);
    if (backdrop) backdrop.hidden = !open;
    document.documentElement.style.overflow = open ? 'hidden' : '';
    for (const el of [main, footer]) el?.toggleAttribute('inert', open);
    for (const el of document.querySelectorAll<HTMLElement>('.site-header__brand, .site-header__search, .site-header__links, [data-theme-toggle]')) {
      el.toggleAttribute('inert', open);
    }
    if (open) {
      const current = nav.querySelector<HTMLElement>('[aria-current="page"]') ?? nav.querySelector<HTMLElement>('a');
      current?.scrollIntoView({ block: 'center' });
      current?.focus({ preventScroll: true });
    } else if (focusToggle) {
      toggle.focus();
    }
  };

  toggle.addEventListener('click', () => setOpen(toggle.getAttribute('aria-expanded') !== 'true'));
  backdrop?.addEventListener('click', () => setOpen(false));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && nav.hasAttribute('data-open')) setOpen(false);
  });
  nav.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).closest('a') && !DESKTOP.matches) setOpen(false, false);
  });
  DESKTOP.addEventListener('change', () => {
    if (DESKTOP.matches && nav.hasAttribute('data-open')) setOpen(false, false);
  });
}

export function initSidebarGroups() {
  const key = 'nav-groups';
  let saved: Record<string, boolean> = {};
  try {
    saved = JSON.parse(sessionStorage.getItem(key) ?? '{}');
  } catch {
    saved = {};
  }
  for (const group of document.querySelectorAll<HTMLDetailsElement>('[data-nav-group]')) {
    const id = group.dataset.navGroup!;
    const hasCurrent = !!group.querySelector('[aria-current="page"]');
    if (!hasCurrent && id in saved) group.open = saved[id]!;
    group.addEventListener('toggle', () => {
      saved[id] = group.open;
      try {
        sessionStorage.setItem(key, JSON.stringify(saved));
      } catch {
        /* ignore */
      }
    });
  }
}
