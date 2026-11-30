/**
 * Interactive knowledge graph for /graph/ (issue #386): SVG rendering of a d3-force simulation that
 * starts from the build-time layout, with pan/zoom (wheel, drag, pinch, buttons), node dragging,
 * neighbourhood highlighting on hover, search, type and domain filters, and click-through.
 * With reduced motion the simulation never animates; dragging moves only the dragged node.
 */
import {
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  type Simulation,
  type SimulationLinkDatum,
  type SimulationNodeDatum,
} from 'd3-force';

type NodeType = 'project' | 'concept' | 'domain';
type EdgeType = 'uses' | 'related' | 'in-domain' | 'broader';

interface GNode extends SimulationNodeDatum {
  id: string;
  type: NodeType;
  label: string;
  url: string;
  domain: string;
  hue: number;
  x: number;
  y: number;
  r: number;
  degree: number;
  summary: string;
  languages: string[];
  el?: SVGGElement;
  hidden?: boolean;
}

interface GEdge extends SimulationLinkDatum<GNode> {
  s: number;
  t: number;
  type: EdgeType;
  source: GNode;
  target: GNode;
  el?: SVGLineElement;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const LINK_DISTANCE: Record<EdgeType, number> = { 'in-domain': 70, broader: 34, uses: 46, related: 60 };

export function initGraphView() {
  const app = document.querySelector<HTMLElement>('[data-graph-app]');
  const raw = document.getElementById('graph-data')?.textContent;
  if (!app || !raw) return;
  const data = JSON.parse(raw) as { nodes: GNode[]; edges: { s: number; t: number; type: EdgeType }[] };
  const nodes = data.nodes;
  const edges: GEdge[] = data.edges.map((e) => ({ ...e, source: nodes[e.s]!, target: nodes[e.t]! }));
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const neighbours = new Map<GNode, Set<GNode>>(nodes.map((n) => [n, new Set<GNode>()]));
  const incident = new Map<GNode, GEdge[]>(nodes.map((n) => [n, []]));
  for (const e of edges) {
    neighbours.get(e.source)!.add(e.target);
    neighbours.get(e.target)!.add(e.source);
    incident.get(e.source)!.push(e);
    incident.get(e.target)!.push(e);
  }

  const TYPE_LABEL: Record<NodeType, string> = {
    project: app.dataset.labelProject ?? 'Project',
    concept: app.dataset.labelConcept ?? 'Concept',
    domain: app.dataset.labelDomain ?? 'Domain',
  };
  const stage = app.querySelector<HTMLElement>('[data-graph-stage]')!;
  const svg = app.querySelector<SVGSVGElement>('[data-graph-svg]')!;
  const viewport = app.querySelector<SVGGElement>('[data-graph-viewport]')!;
  const edgeLayer = app.querySelector<SVGGElement>('[data-graph-edges]')!;
  const nodeLayer = app.querySelector<SVGGElement>('[data-graph-nodes]')!;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---- Build the SVG ---------------------------------------------------------------------------
  for (const e of edges) {
    const line = document.createElementNS(SVG_NS, 'line');
    line.setAttribute('class', `ge ge--${e.type}`);
    e.el = line;
    edgeLayer.append(line);
  }
  for (const n of nodes) {
    const g = document.createElementNS(SVG_NS, 'g');
    g.setAttribute('class', `gn gn--${n.type}`);
    g.setAttribute('style', `--node-color: var(--domain-${n.hue})`);
    g.dataset.id = n.id;
    const hit = document.createElementNS(SVG_NS, 'circle');
    hit.setAttribute('class', 'gn-hit');
    hit.setAttribute('r', String(n.r + 7));
    const dot = document.createElementNS(SVG_NS, 'circle');
    dot.setAttribute('class', 'gn-dot');
    dot.setAttribute('r', String(n.r));
    const text = document.createElementNS(SVG_NS, 'text');
    text.setAttribute('x', String(n.r + 4));
    text.setAttribute('dy', '0.35em');
    text.textContent = n.label;
    g.append(hit, dot, text);
    if (n.type === 'domain') {
      // A one-word label for when the whole graph is shown on a small screen.
      text.classList.add('gn-full');
      const short = document.createElementNS(SVG_NS, 'text');
      short.setAttribute('class', 'gn-short');
      short.setAttribute('x', String(n.r + 4));
      short.setAttribute('dy', '0.35em');
      short.textContent = n.label.split(/[ ,]/)[0]!;
      g.append(short);
    }
    n.el = g;
    nodeLayer.append(g);
  }

  const render = () => {
    for (const e of edges) {
      const l = e.el!;
      l.setAttribute('x1', e.source.x.toFixed(1));
      l.setAttribute('y1', e.source.y.toFixed(1));
      l.setAttribute('x2', e.target.x.toFixed(1));
      l.setAttribute('y2', e.target.y.toFixed(1));
    }
    for (const n of nodes) n.el!.setAttribute('transform', `translate(${n.x.toFixed(1)},${n.y.toFixed(1)})`);
  };

  // ---- Simulation (same forces as the build-time layout) -----------------------------------------
  const simulation: Simulation<GNode, GEdge> = forceSimulation<GNode>(nodes)
    .force(
      'link',
      forceLink<GNode, GEdge>(edges)
        .distance((l) => LINK_DISTANCE[l.type])
        .strength((l) => (l.type === 'in-domain' ? 0.35 : l.type === 'related' ? 0.25 : 0.6)),
    )
    .force('charge', forceManyBody<GNode>().strength((d) => (d.type === 'domain' ? -560 : d.type === 'project' ? -182 : -140)))
    .force('collide', forceCollide<GNode>((d) => d.r + 4).iterations(2))
    .force('x', forceX<GNode>(0).strength(0.05))
    .force('y', forceY<GNode>(0).strength(0.07))
    .alpha(0)
    .stop();
  simulation.on('tick', render);

  // ---- View transform ----------------------------------------------------------------------------
  const view = { k: 1, x: 0, y: 0 };
  const applyView = () => {
    viewport.setAttribute('transform', `translate(${view.x},${view.y}) scale(${view.k})`);
    svg.style.setProperty('--k', String(view.k));
    viewport.classList.toggle('show-project-labels', view.k >= 0.95);
    viewport.classList.toggle('show-all-labels', view.k >= 1.9);
    viewport.classList.toggle('zoomed-out', view.k < 0.6);
  };
  const size = () => ({ w: stage.clientWidth, h: stage.clientHeight });
  const fit = (subset: GNode[] = nodes.filter((n) => !n.hidden), animate = false) => {
    if (!subset.length) return;
    const { w, h } = size();
    const xs = subset.map((n) => n.x);
    const ys = subset.map((n) => n.y);
    const minX = Math.min(...xs) - 30;
    const maxX = Math.max(...xs) + 150;
    const minY = Math.min(...ys) - 30;
    const maxY = Math.max(...ys) + 30;
    const k = Math.min(2.4, Math.max(0.2, Math.min(w / (maxX - minX), h / (maxY - minY))));
    const target = { k, x: w / 2 - ((minX + maxX) / 2) * k, y: h / 2 - ((minY + maxY) / 2) * k };
    transition(target, animate);
  };
  let anim = 0;
  const transition = (target: { k: number; x: number; y: number }, animate: boolean) => {
    cancelAnimationFrame(anim);
    if (!animate || reduceMotion) {
      Object.assign(view, target);
      applyView();
      return;
    }
    const from = { ...view };
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / 380);
      const e = 1 - Math.pow(1 - t, 3);
      view.k = from.k + (target.k - from.k) * e;
      view.x = from.x + (target.x - from.x) * e;
      view.y = from.y + (target.y - from.y) * e;
      applyView();
      if (t < 1) anim = requestAnimationFrame(step);
    };
    anim = requestAnimationFrame(step);
  };
  const zoomAt = (factor: number, sx: number, sy: number, animate = false) => {
    const k = Math.min(6, Math.max(0.15, view.k * factor));
    const gx = (sx - view.x) / view.k;
    const gy = (sy - view.y) / view.k;
    transition({ k, x: sx - gx * k, y: sy - gy * k }, animate);
  };
  const centerOn = (n: GNode) => {
    const { w, h } = size();
    const k = Math.max(view.k, 1.3);
    transition({ k, x: w / 2 - n.x * k, y: h / 2 - n.y * k }, true);
  };

  // ---- Highlighting and the info card -------------------------------------------------------------
  let selected: GNode | null = null;
  let hovered: GNode | null = null;
  const card = app.querySelector<HTMLElement>('[data-graph-card]')!;
  const cardType = card.querySelector<HTMLElement>('[data-card-type]')!;
  const cardTitle = card.querySelector<HTMLElement>('[data-card-title]')!;
  const cardSummary = card.querySelector<HTMLElement>('[data-card-summary]')!;
  const cardMeta = card.querySelector<HTMLElement>('[data-card-meta]')!;
  const cardLink = card.querySelector<HTMLAnchorElement>('[data-card-link]')!;

  const domainName = (id: string) => byId.get(`domain:${id}`)?.label ?? id;
  const showCard = (n: GNode | null) => {
    if (!n) {
      card.hidden = true;
      return;
    }
    cardType.innerHTML = '';
    const dot = document.createElement('span');
    dot.className = 'dot';
    dot.style.setProperty('--dot-color', `var(--domain-${n.hue})`);
    cardType.append(dot, `${TYPE_LABEL[n.type]}${n.type === 'domain' ? '' : ` · ${domainName(n.domain)}`}`);
    cardTitle.textContent = n.label;
    cardSummary.textContent = n.summary;
    cardSummary.hidden = !n.summary;
    const links = neighbours.get(n)!.size;
    cardMeta.textContent = [`${links} ${links === 1 ? (app.dataset.labelLink ?? 'link') : (app.dataset.labelLinks ?? 'links')}`, n.languages.join(', ')].filter(Boolean).join(' · ');
    cardLink.href = n.url;
    card.hidden = false;
  };

  const highlight = () => {
    const focus = hovered ?? selected;
    viewport.classList.toggle('is-focused', !!focus);
    for (const n of nodes) {
      n.el!.classList.remove('is-lit');
      n.el!.classList.toggle('is-current', n === selected);
    }
    for (const e of edges) e.el!.classList.remove('is-lit');
    if (focus) {
      focus.el!.classList.add('is-lit');
      for (const m of neighbours.get(focus)!) m.el!.classList.add('is-lit');
      for (const e of incident.get(focus)!) e.el!.classList.add('is-lit');
      // Bring the focused group to the front.
      nodeLayer.append(focus.el!);
    }
    showCard(focus);
  };

  const select = (n: GNode | null, center = false) => {
    selected = n;
    highlight();
    if (n && center) centerOn(n);
    const url = new URL(location.href);
    if (n) url.searchParams.set('focus', n.id);
    else url.searchParams.delete('focus');
    history.replaceState(null, '', url);
  };

  // ---- Pointer interaction ------------------------------------------------------------------------
  const pointers = new Map<number, { x: number; y: number }>();
  let drag: { node: GNode; moved: boolean; startX: number; startY: number; pointerType: string } | null = null;
  let pan: { x: number; y: number; vx: number; vy: number; moved: boolean } | null = null;
  let pinch: { dist: number; k: number } | null = null;

  const local = (ev: PointerEvent | WheelEvent) => {
    const rect = svg.getBoundingClientRect();
    return { x: ev.clientX - rect.left, y: ev.clientY - rect.top };
  };
  const nodeFrom = (target: EventTarget | null) => {
    const g = (target as Element | null)?.closest?.('.gn') as SVGGElement | null;
    return g ? byId.get(g.dataset.id!) ?? null : null;
  };

  svg.addEventListener('pointerdown', (ev) => {
    svg.setPointerCapture(ev.pointerId);
    const p = local(ev);
    pointers.set(ev.pointerId, p);
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = { dist: Math.hypot(a!.x - b!.x, a!.y - b!.y), k: view.k };
      drag = null;
      pan = null;
      return;
    }
    const n = nodeFrom(ev.target);
    if (n) {
      drag = { node: n, moved: false, startX: p.x, startY: p.y, pointerType: ev.pointerType };
    } else {
      pan = { x: p.x, y: p.y, vx: view.x, vy: view.y, moved: false };
    }
  });

  svg.addEventListener('pointermove', (ev) => {
    const p = local(ev);
    if (pointers.has(ev.pointerId)) pointers.set(ev.pointerId, p);
    if (pinch && pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const dist = Math.hypot(a!.x - b!.x, a!.y - b!.y);
      const factor = (pinch.k * (dist / pinch.dist)) / view.k;
      zoomAt(factor, (a!.x + b!.x) / 2, (a!.y + b!.y) / 2);
      return;
    }
    if (drag) {
      if (!drag.moved && Math.hypot(p.x - drag.startX, p.y - drag.startY) < 4) return;
      drag.moved = true;
      const n = drag.node;
      n.fx = (p.x - view.x) / view.k;
      n.fy = (p.y - view.y) / view.k;
      if (reduceMotion) {
        n.x = n.fx;
        n.y = n.fy;
        render();
      } else {
        simulation.alphaTarget(0.25).restart();
      }
      return;
    }
    if (pan) {
      const dx = p.x - pan.x;
      const dy = p.y - pan.y;
      if (!pan.moved && Math.hypot(dx, dy) < 3) return;
      pan.moved = true;
      view.x = pan.vx + dx;
      view.y = pan.vy + dy;
      applyView();
      return;
    }
    if (ev.pointerType === 'mouse') {
      const n = nodeFrom(ev.target);
      if (n !== hovered) {
        hovered = n && !n.hidden ? n : null;
        highlight();
      }
    }
  });

  const end = (ev: PointerEvent) => {
    pointers.delete(ev.pointerId);
    if (pinch) {
      if (pointers.size < 2) pinch = null;
      return;
    }
    if (drag) {
      const n = drag.node;
      if (drag.moved) {
        n.fx = null;
        n.fy = null;
        simulation.alphaTarget(0);
      } else if (ev.type === 'pointerup') {
        if (drag.pointerType === 'mouse' && !ev.ctrlKey && !ev.metaKey && !ev.shiftKey) {
          window.location.href = n.url;
        } else if (drag.pointerType === 'mouse') {
          window.open(n.url, '_blank', 'noopener');
        } else if (selected === n) {
          window.location.href = n.url;
        } else {
          select(n);
        }
      }
      drag = null;
      return;
    }
    if (pan) {
      if (!pan.moved && ev.type === 'pointerup') select(null);
      pan = null;
    }
  };
  svg.addEventListener('pointerup', end);
  svg.addEventListener('pointercancel', end);
  svg.addEventListener('pointerleave', () => {
    if (hovered) {
      hovered = null;
      highlight();
    }
  });
  svg.addEventListener(
    'wheel',
    (ev) => {
      ev.preventDefault();
      const p = local(ev);
      const factor = Math.exp(-ev.deltaY * (ev.deltaMode === 1 ? 0.05 : 0.0018) * (ev.ctrlKey ? 2.5 : 1));
      zoomAt(factor, p.x, p.y);
    },
    { passive: false },
  );

  for (const button of app.querySelectorAll<HTMLButtonElement>('[data-graph-zoom]')) {
    button.addEventListener('click', () => {
      const { w, h } = size();
      const kind = button.dataset.graphZoom;
      if (kind === 'in') zoomAt(1.4, w / 2, h / 2, true);
      else if (kind === 'out') zoomAt(1 / 1.4, w / 2, h / 2, true);
      else fit(undefined, true);
    });
  }

  // ---- Filters ------------------------------------------------------------------------------------
  const typeBoxes = [...app.querySelectorAll<HTMLInputElement>('[data-graph-type]')];
  const domainBoxes = [...app.querySelectorAll<HTMLInputElement>('[data-graph-domain]')];
  const applyFilters = () => {
    const types = new Set(typeBoxes.filter((b) => b.checked).map((b) => b.dataset.graphType));
    const domains = new Set(domainBoxes.filter((b) => b.checked).map((b) => b.dataset.graphDomain));
    for (const n of nodes) {
      n.hidden = !types.has(n.type) || !domains.has(n.domain);
      n.el!.style.display = n.hidden ? 'none' : '';
    }
    for (const e of edges) e.el!.style.display = e.source.hidden || e.target.hidden ? 'none' : '';
    if (selected?.hidden) select(null);
  };
  for (const box of [...typeBoxes, ...domainBoxes]) box.addEventListener('change', applyFilters);
  for (const button of app.querySelectorAll<HTMLButtonElement>('[data-graph-domains]')) {
    button.addEventListener('click', () => {
      for (const box of domainBoxes) box.checked = button.dataset.graphDomains === 'all';
      applyFilters();
    });
  }

  // ---- Search (combobox) ------------------------------------------------------------------------------
  const input = app.querySelector<HTMLInputElement>('[data-graph-search]')!;
  const list = app.querySelector<HTMLUListElement>('[data-graph-results]')!;
  let matches: GNode[] = [];
  let active = -1;
  const fold = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');
  const renderMatches = () => {
    list.replaceChildren(
      ...matches.map((n, i) => {
        const li = document.createElement('li');
        li.id = `gs-${i}`;
        li.setAttribute('role', 'option');
        li.setAttribute('aria-selected', String(i === active));
        const dot = document.createElement('span');
        dot.className = 'dot';
        dot.style.setProperty('--dot-color', `var(--domain-${n.hue})`);
        const type = document.createElement('span');
        type.className = 'gs-type';
        type.textContent = TYPE_LABEL[n.type];
        li.append(dot, n.label, type);
        li.addEventListener('mousedown', (e) => {
          e.preventDefault();
          choose(i);
        });
        return li;
      }),
    );
    if (!matches.length && input.value.trim()) {
      const li = document.createElement('li');
      li.textContent = app.dataset.noMatch ?? 'No node matches.';
      list.append(li);
    }
    list.hidden = !input.value.trim();
    input.setAttribute('aria-expanded', String(!list.hidden));
    if (active >= 0) input.setAttribute('aria-activedescendant', `gs-${active}`);
    else input.removeAttribute('aria-activedescendant');
  };
  const choose = (i: number) => {
    const n = matches[i];
    if (!n) return;
    if (n.hidden) {
      for (const b of typeBoxes) if (b.dataset.graphType === n.type) b.checked = true;
      for (const b of domainBoxes) if (b.dataset.graphDomain === n.domain) b.checked = true;
      applyFilters();
    }
    input.value = n.label;
    matches = [];
    active = -1;
    renderMatches();
    list.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    select(n, true);
  };
  input.addEventListener('input', () => {
    const q = fold(input.value.trim());
    matches = q
      ? nodes
          .filter((n) => fold(n.label).includes(q) || fold(n.id).includes(q))
          .sort((a, b) => Number(!fold(a.label).startsWith(q)) - Number(!fold(b.label).startsWith(q)) || b.degree - a.degree)
          .slice(0, 8)
      : [];
    active = matches.length ? 0 : -1;
    renderMatches();
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!matches.length) return;
      active = (active + (e.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length;
      renderMatches();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (active >= 0) choose(active);
      else if (selected) window.location.href = selected.url;
    } else if (e.key === 'Escape') {
      input.value = '';
      matches = [];
      renderMatches();
      select(null);
    }
  });
  input.addEventListener('blur', () => {
    window.setTimeout(() => {
      list.hidden = true;
      input.setAttribute('aria-expanded', 'false');
    }, 120);
  });

  // Filters start collapsed on small screens so the graph is visible first.
  const filtersBox = app.querySelector<HTMLDetailsElement>('[data-graph-filters]');
  if (filtersBox && window.matchMedia('(max-width: 63.999rem)').matches) filtersBox.open = false;

  // ---- Start ----------------------------------------------------------------------------------------
  // On a portrait screen, turn the (landscape) layout a quarter turn so the graph fills the stage.
  if (stage.clientHeight > stage.clientWidth * 1.15) {
    for (const n of nodes) [n.x, n.y] = [-n.y, n.x];
  }
  render();
  fit();
  new ResizeObserver(() => {
    if (!selected) fit();
  }).observe(stage);
  const focusId = new URLSearchParams(location.search).get('focus');
  const initial = focusId ? byId.get(focusId) : undefined;
  if (initial) {
    select(initial, true);
    input.value = initial.label;
  }
  app.dataset.ready = '';
}
