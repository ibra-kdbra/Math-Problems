/** Scrollspy for the "On this page" rail: marks the section currently being read. */
export function initToc() {
  const toc = document.querySelector<HTMLElement>('[data-toc]');
  if (!toc) return;
  const links = new Map<string, HTMLAnchorElement>();
  for (const a of toc.querySelectorAll<HTMLAnchorElement>('[data-toc-link]')) links.set(a.dataset.tocLink!, a);
  const headings = [...links.keys()].map((id) => document.getElementById(id)).filter((h): h is HTMLElement => !!h);
  if (!headings.length) return;

  let active: HTMLAnchorElement | undefined;
  const setActive = (id: string | undefined) => {
    const link = id ? links.get(id) : undefined;
    if (link === active) return;
    active?.removeAttribute('aria-current');
    active = link;
    link?.setAttribute('aria-current', 'true');
  };

  const update = () => {
    const offset = (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--header-height')) || 3.75) * 16 + 32;
    let current: string | undefined;
    for (const h of headings) {
      if (h.getBoundingClientRect().top - offset <= 0) current = h.id;
      else break;
    }
    if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) current = headings.at(-1)!.id;
    setActive(current ?? headings[0]!.id);
  };

  let ticking = false;
  window.addEventListener(
    'scroll',
    () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        update();
        ticking = false;
      });
    },
    { passive: true },
  );
  update();
}
