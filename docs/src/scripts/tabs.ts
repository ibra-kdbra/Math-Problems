/** Builds accessible tab lists for <Tabs> (arrow keys move between tabs). */
let uid = 0;

export function initTabs() {
  for (const root of document.querySelectorAll<HTMLElement>('[data-tabs]')) {
    const list = root.querySelector<HTMLElement>('[role="tablist"]');
    const panels = [...root.querySelectorAll<HTMLElement>(':scope > [data-tab-panel]')];
    if (!list || !panels.length) continue;
    const tabs = panels.map((panel, i) => {
      const id = `tab-${++uid}`;
      panel.id ||= `${id}-panel`;
      panel.setAttribute('aria-labelledby', id);
      panel.tabIndex = 0;
      const tab = document.createElement('button');
      tab.type = 'button';
      tab.id = id;
      tab.role = 'tab';
      tab.textContent = panel.dataset.label ?? `Tab ${i + 1}`;
      tab.setAttribute('aria-controls', panel.id);
      list.append(tab);
      return tab;
    });
    const select = (index: number, focus = false) => {
      tabs.forEach((tab, i) => {
        const selected = i === index;
        tab.setAttribute('aria-selected', String(selected));
        tab.tabIndex = selected ? 0 : -1;
        panels[i]!.hidden = !selected;
      });
      if (focus) tabs[index]!.focus();
    };
    tabs.forEach((tab, i) => {
      tab.addEventListener('click', () => select(i));
      tab.addEventListener('keydown', (e) => {
        const delta = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        if (delta) select((i + delta + tabs.length) % tabs.length, true);
      });
    });
    list.hidden = false;
    root.dataset.ready = '';
    select(0);
  }
}
