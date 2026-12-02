/** Crosshair tooltip, point markers and series toggles for <Chart> (progressive enhancement). */

/** Builds an element from text and child nodes; text is never parsed as HTML. */
function el(tag: string, className: string, ...children: (Node | string)[]): HTMLElement {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children);
  return node;
}

/** The coloured dot of series i in the tooltip. */
function seriesDot(i: number): HTMLElement {
  const dot = el('span', 'tt-dot');
  dot.style.setProperty('--c', `var(--series-${(i % 4) + 1})`);
  return dot;
}
interface Payload {
  type: 'line' | 'scatter' | 'phase';
  x: [number, number];
  y: [number, number];
  series: { name: string; points: [number, number][] }[];
}

const fmt = (v: number) => {
  const abs = Math.abs(v);
  if (abs !== 0 && (abs >= 1e5 || abs < 1e-3)) return v.toExponential(2);
  return String(Number(v.toPrecision(4)));
};

export function initCharts() {
  for (const chart of document.querySelectorAll<HTMLElement>('[data-chart]:not([data-ready])')) {
    chart.dataset.ready = '';
    const raw = chart.querySelector('[data-chart-data]')?.textContent;
    const plot = chart.querySelector<HTMLElement>('[data-chart-plot]');
    if (!raw || !plot) continue;
    const data = JSON.parse(raw) as Payload;
    const tooltip = chart.querySelector<HTMLElement>('[data-chart-tooltip]')!;
    const cursor = chart.querySelector<SVGLineElement>('[data-chart-cursor]')!;
    const hidden = new Set<number>();
    const markers = data.series.map((_, i) => {
      const m = document.createElement('span');
      m.className = 'chart__marker';
      m.style.setProperty('--c', `var(--series-${(i % 4) + 1})`);
      m.hidden = true;
      plot.append(m);
      return m;
    });
    const px = (v: number) => ((v - data.x[0]) / (data.x[1] - data.x[0])) * 100;
    const py = (v: number) => 100 - ((v - data.y[0]) / (data.y[1] - data.y[0])) * 100;

    const hide = () => {
      tooltip.hidden = true;
      cursor.setAttribute('visibility', 'hidden');
      for (const m of markers) m.hidden = true;
    };

    const show = (clientX: number, clientY: number) => {
      const rect = plot.getBoundingClientRect();
      const fx = (clientX - rect.left) / rect.width;
      const fy = (clientY - rect.top) / rect.height;
      if (fx < 0 || fx > 1 || fy < 0 || fy > 1) return hide();
      const xv = data.x[0] + fx * (data.x[1] - data.x[0]);
      const rows: Node[] = [];
      let anchorX = fx * 100;
      let anchorY = fy * 100;
      if (data.type === 'line') {
        data.series.forEach((s, i) => {
          const m = markers[i]!;
          if (hidden.has(i) || !s.points.length) {
            m.hidden = true;
            return;
          }
          let best = s.points[0]!;
          for (const p of s.points) if (Math.abs(p[0] - xv) < Math.abs(best[0] - xv)) best = p;
          m.hidden = false;
          m.style.left = `${px(best[0])}%`;
          m.style.top = `${py(best[1])}%`;
          anchorX = px(best[0]);
          rows.push(el('span', 'tt-row', seriesDot(i), s.name, el('b', '', fmt(best[1]))));
        });
        cursor.setAttribute('x1', String(anchorX * 10));
        cursor.setAttribute('x2', String(anchorX * 10));
        cursor.setAttribute('visibility', 'visible');
        rows.unshift(el('span', 'tt-x', `x = ${fmt(xv)}`));
      } else {
        // Nearest point in screen space.
        let best: { i: number; p: [number, number]; d: number } | null = null;
        data.series.forEach((s, i) => {
          if (hidden.has(i)) return;
          for (const p of s.points) {
            const dx = (px(p[0]) / 100 - fx) * rect.width;
            const dy = (py(p[1]) / 100 - fy) * rect.height;
            const d = dx * dx + dy * dy;
            if (!best || d < best.d) best = { i, p, d };
          }
        });
        markers.forEach((m) => (m.hidden = true));
        const found = best as { i: number; p: [number, number]; d: number } | null;
        if (!found || found.d > 40 * 40) return hide();
        const m = markers[found.i]!;
        m.hidden = false;
        m.style.left = `${px(found.p[0])}%`;
        m.style.top = `${py(found.p[1])}%`;
        anchorX = px(found.p[0]);
        anchorY = py(found.p[1]);
        rows.push(
          el('span', 'tt-row', seriesDot(found.i), data.series[found.i]!.name),
          el('span', 'tt-x', `(${fmt(found.p[0])}, ${fmt(found.p[1])})`),
        );
      }
      tooltip.replaceChildren(...rows);
      tooltip.hidden = false;
      const left = anchorX > 60;
      tooltip.style.left = left ? '' : `calc(${anchorX}% + 12px)`;
      tooltip.style.right = left ? `calc(${100 - anchorX}% + 12px)` : '';
      tooltip.style.top = `${Math.min(Math.max(anchorY, 5), 70)}%`;
    };

    plot.addEventListener('pointermove', (e) => show(e.clientX, e.clientY));
    plot.addEventListener('pointerleave', hide);
    plot.addEventListener('pointerdown', (e) => show(e.clientX, e.clientY));

    for (const key of chart.querySelectorAll<HTMLButtonElement>('.chart__key')) {
      key.addEventListener('click', () => {
        const i = Number(key.dataset.series);
        const on = key.getAttribute('aria-pressed') !== 'true';
        key.setAttribute('aria-pressed', String(on));
        if (on) hidden.delete(i);
        else hidden.add(i);
        chart.querySelector(`.chart__series[data-series="${i}"]`)?.toggleAttribute('data-hidden', !on);
        hide();
      });
    }
  }
}
