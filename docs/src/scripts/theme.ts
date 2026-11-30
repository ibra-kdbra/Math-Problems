/** Colour theme switch: system -> light -> dark, persisted in localStorage. */
type Pref = 'system' | 'light' | 'dark';
const ORDER: Pref[] = ['system', 'light', 'dark'];
const media = window.matchMedia('(prefers-color-scheme: dark)');

function current(): Pref {
  const p = document.documentElement.dataset.themePref;
  return p === 'light' || p === 'dark' ? p : 'system';
}

function apply(pref: Pref) {
  const root = document.documentElement;
  const dark = pref === 'dark' || (pref === 'system' && media.matches);
  root.dataset.theme = dark ? 'dark' : 'light';
  root.dataset.themePref = pref;
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-theme-toggle]')) {
    const label = `${button.dataset.labelPrefix}: ${button.dataset[`label${pref[0]!.toUpperCase()}${pref.slice(1)}` as 'labelSystem']}`;
    button.setAttribute('aria-label', label);
    button.title = label;
  }
  document.dispatchEvent(new CustomEvent('themechange', { detail: { theme: root.dataset.theme } }));
}

export function initTheme() {
  apply(current());
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-theme-toggle]')) {
    button.addEventListener('click', () => {
      const next = ORDER[(ORDER.indexOf(current()) + 1) % ORDER.length]!;
      try {
        if (next === 'system') localStorage.removeItem('theme');
        else localStorage.setItem('theme', next);
      } catch {
        /* storage unavailable: the choice lasts for this page only */
      }
      apply(next);
    });
  }
  media.addEventListener('change', () => {
    if (current() === 'system') apply('system');
  });
}
