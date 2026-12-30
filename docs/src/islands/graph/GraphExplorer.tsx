/**
 * The knowledge graph (/graph/): a Canvas 2D graph with a live force simulation (engine.ts), search,
 * filters, a side panel for the focused node, a minimap, keyboard navigation and a URL that remembers
 * the focused node (?focus=project:lenia). The server renders the sidebar and an empty stage; the
 * accessible list view below the island (graph.astro) links every node without JavaScript.
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
// Direct imports, not the kit barrel: the barrel also brings the formula renderer (KaTeX), which the graph never uses.
import { useReducedMotion } from '../kit/hooks/useReducedMotion';
import { useThemeColors } from '../kit/hooks/useThemeColors';
import { GraphEngine, type GraphColors } from './engine';
import { GraphIcon } from './icons';
import { Panel, type Relation } from './Panel';
import { searchNodes } from './search';
import styles from './graph.module.css';
import type { GraphData, GraphLabels, NodeType } from './types';

const SPEC = {
  bg: '--stage-bg',
  bg2: '--stage-bg-2',
  grid: '--stage-grid',
  ink: '--stage-ink',
  muted: '--stage-ink-muted',
  edge: '--graph-edge',
  edgeStrong: '--graph-edge-strong',
  accent: '--color-accent',
  d1: '--domain-1',
  d2: '--domain-2',
  d3: '--domain-3',
  d4: '--domain-4',
  d5: '--domain-5',
  d6: '--domain-6',
  d7: '--domain-7',
  d8: '--domain-8',
  d9: '--domain-9',
  d10: '--domain-10',
  d11: '--domain-11',
  d12: '--domain-12',
} as const;

const TYPES: NodeType[] = ['project', 'concept', 'domain'];

interface Props {
  data: GraphData;
  labels: GraphLabels;
}

export default function GraphExplorer({ data, labels }: Props) {
  const reduced = useReducedMotion();
  const { colors, ready } = useThemeColors(SPEC);
  const ids = useId();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const miniRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const engineRef = useRef<GraphEngine | null>(null);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [listOpen, setListOpen] = useState(false);
  const [types, setTypes] = useState<Set<NodeType>>(() => new Set(TYPES));
  const [domains, setDomains] = useState<Set<string>>(() => new Set(data.domains.map((d) => d.id)));
  const [labelsOn, setLabelsOn] = useState(true);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [announce, setAnnounce] = useState('');
  const [hasEngine, setHasEngine] = useState(false);
  const [minimapOn, setMinimapOn] = useState(true);
  const [hintSeen, setHintSeen] = useState(false);

  const byId = useMemo(() => new Map(data.nodes.map((n) => [n.id, n])), [data]);
  const domainName = useCallback((id: string) => data.domains.find((d) => d.id === id)?.name ?? id, [data]);
  const relationsById = useMemo(() => {
    const map = new Map<string, Relation[]>(data.nodes.map((n) => [n.id, []]));
    for (const e of data.edges) {
      const a = data.nodes[e.s]!;
      const b = data.nodes[e.t]!;
      map.get(a.id)!.push({ type: e.type, dir: 'out', node: b });
      map.get(b.id)!.push({ type: e.type, dir: 'in', node: a });
    }
    return map;
  }, [data]);
  const counts = useMemo(() => {
    const c: Record<NodeType, number> = { project: 0, concept: 0, domain: 0 };
    for (const n of data.nodes) c[n.type]++;
    return c;
  }, [data]);

  const matches = useMemo(() => (query.trim() ? searchNodes(data.nodes, query, domainName, 8) : []), [data, query, domainName]);
  const selected = selectedId ? (byId.get(selectedId) ?? null) : null;

  const select = useCallback((id: string | null) => setSelectedId(id), []);
  const open = useCallback(
    (id: string) => {
      const node = byId.get(id);
      if (node && !node.url.startsWith('/graph/')) window.location.href = node.url;
    },
    [byId],
  );
  const callbacks = useRef({ select, open });
  callbacks.current = { select, open };

  // ---- Engine lifecycle ------------------------------------------------------------------------------
  useEffect(() => {
    const canvas = canvasRef.current!;
    const engine = new GraphEngine(canvas, miniRef.current, data, {
      reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      onSelect: (id) => callbacks.current.select(id),
      onOpen: (id) => callbacks.current.open(id),
    });
    engineRef.current = engine;
    (canvas as HTMLCanvasElement & { __engine?: GraphEngine }).__engine = engine;
    setHasEngine(true);
    // Start from the URL: ?focus=project:lenia (or #project:lenia).
    const params = new URLSearchParams(window.location.search);
    const wanted = params.get('focus') ?? decodeURIComponent(window.location.hash.slice(1));
    if (wanted && data.nodes.some((n) => n.id === wanted)) setSelectedId(wanted);
    return () => {
      engine.destroy();
      engineRef.current = null;
    };
  }, [data]);

  useEffect(() => {
    engineRef.current?.setReducedMotion(reduced);
  }, [reduced]);

  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || !ready) return;
    const rgb = (c: { r: number; g: number; b: number }) => [c.r, c.g, c.b] as const;
    const apply = () => {
      const palette: GraphColors = {
        bg: rgb(colors.bg),
        bg2: rgb(colors.bg2),
        grid: colors.grid.css,
        ink: rgb(colors.ink),
        muted: rgb(colors.muted),
        edge: colors.edge.css,
        edgeStrong: rgb(colors.edgeStrong),
        accent: rgb(colors.accent),
        domain: [colors.d1, colors.d2, colors.d3, colors.d4, colors.d5, colors.d6, colors.d7, colors.d8, colors.d9, colors.d10, colors.d11, colors.d12].map(rgb),
        font: getComputedStyle(document.body).fontFamily || 'sans-serif',
      };
      engine.setColors(palette);
    };
    apply();
    // Labels are measured with the web font: redo once it is loaded.
    void document.fonts?.ready.then(apply);
  }, [colors, ready, hasEngine]);

  // Selection: camera, URL, announcement.
  useEffect(() => {
    const engine = engineRef.current;
    const stage = stageRef.current;
    if (!engine || !stage) return;
    const wide = window.matchMedia('(min-width: 64rem)').matches;
    const rect = stage.getBoundingClientRect();
    engine.setInsets(
      selectedId
        ? wide
          ? { left: 0, right: Math.min(380, rect.width * 0.4) + 12, top: 0, bottom: 0 }
          : { left: 0, right: 0, top: 0, bottom: Math.round(rect.height * 0.46) }
        : { left: 0, right: 0, top: 0, bottom: 0 },
    );
    engine.setSelected(selectedId, true);
    const url = new URL(window.location.href);
    if (selectedId) url.searchParams.set('focus', selectedId);
    else url.searchParams.delete('focus');
    url.hash = '';
    window.history.replaceState(null, '', url);
    const node = selectedId ? byId.get(selectedId) : null;
    setAnnounce(node ? `${node.label}, ${node.type}, ${relationsById.get(node.id)?.length ?? 0} links` : '');
  }, [selectedId, byId, relationsById, hasEngine]);

  useEffect(() => {
    engineRef.current?.setFilter(types, domains);
    // A focused node that the filters now hide is no longer focused.
    const node = selectedId ? byId.get(selectedId) : null;
    if (node && (!types.has(node.type) || !domains.has(node.domain))) setSelectedId(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [types, domains, hasEngine]);

  useEffect(() => {
    engineRef.current?.setLabels(labelsOn);
  }, [labelsOn, hasEngine]);

  useEffect(() => {
    engineRef.current?.setQuery(matches.length ? matches.map((m) => m.node.id) : null);
  }, [matches, hasEngine]);

  // The minimap is a convenience for wide stages.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const observer = new ResizeObserver(() => setMinimapOn(stage.clientWidth >= 640 && stage.clientHeight >= 380));
    observer.observe(stage);
    return () => observer.disconnect();
  }, []);

  // ---- Search ----------------------------------------------------------------------------------------
  const choose = (index: number) => {
    const hit = matches[index];
    if (!hit) return;
    const n = hit.node;
    if (!types.has(n.type)) setTypes((t) => new Set(t).add(n.type));
    if (!domains.has(n.domain)) setDomains((d) => new Set(d).add(n.domain));
    setQuery(n.label);
    setListOpen(false);
    setSelectedId(n.id);
  };

  const onSearchKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!matches.length) return;
      setListOpen(true);
      setActive((a) => (a + (e.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length);
    } else if (e.key === 'Home' && matches.length && listOpen) {
      e.preventDefault();
      setActive(0);
    } else if (e.key === 'End' && matches.length && listOpen) {
      e.preventDefault();
      setActive(matches.length - 1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (listOpen && matches.length) choose(active);
      else if (selected) open(selected.id);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      if (query) {
        setQuery('');
        setListOpen(false);
      } else {
        setSelectedId(null);
        inputRef.current?.blur();
      }
    }
  };

  // ---- Canvas keyboard -------------------------------------------------------------------------------
  const onCanvasKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    setHintSeen(true);
    const engine = engineRef.current;
    if (!engine || e.altKey || e.ctrlKey || e.metaKey) return;
    const dirs: Record<string, 'left' | 'right' | 'up' | 'down' | undefined> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
    const dir = dirs[e.key];
    if (dir) {
      e.preventDefault();
      if (e.shiftKey) {
        engine.panBy(dir === 'left' ? 80 : dir === 'right' ? -80 : 0, dir === 'up' ? 80 : dir === 'down' ? -80 : 0);
        return;
      }
      const next = engine.neighbourInDirection(dir);
      if (next) setSelectedId(next);
    } else if (e.key === 'Enter' && selected) {
      e.preventDefault();
      open(selected.id);
    } else if (e.key === 'Escape') {
      if (selectedId) {
        e.preventDefault();
        setSelectedId(null);
      }
    } else if (e.key === '+' || e.key === '=') {
      e.preventDefault();
      engine.zoomBy(1.4);
    } else if (e.key === '-' || e.key === '_') {
      e.preventDefault();
      engine.zoomBy(1 / 1.4);
    } else if (e.key === '0') {
      e.preventDefault();
      setSelectedId(null);
      engine.fit(true);
    }
  };

  // ---- Filters ---------------------------------------------------------------------------------------
  const toggleType = (t: NodeType) =>
    setTypes((prev) => {
      const next = new Set(prev);
      if (next.has(t)) next.delete(t);
      else next.add(t);
      return next;
    });
  const toggleDomain = (id: string) =>
    setDomains((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const reset = () => {
    setTypes(new Set(TYPES));
    setDomains(new Set(data.domains.map((d) => d.id)));
    setSelectedId(null);
    setQuery('');
    engineRef.current?.fit(true);
  };

  const listboxId = `${ids}-results`;
  const hintId = `${ids}-hint`;
  const showList = listOpen && query.trim().length > 0;

  return (
    <div className={styles.app} data-graph-app data-ready={hasEngine ? '' : undefined}>
      <aside className={styles.sidebar} aria-label={labels.title}>
        <div className={styles.intro}>
          <h1 className={styles.title}>{labels.title}</h1>
          <p className={styles.description}>{labels.description}</p>
          <p className={styles.stats}>{labels.stats}</p>
        </div>

        <div className={styles.search}>
          <label htmlFor={`${ids}-q`} className={styles.fieldLabel}>
            {labels.search}
          </label>
          <div className={styles.searchField}>
            <GraphIcon name="search" size={16} />
            <input
              ref={inputRef}
              id={`${ids}-q`}
              type="search"
              autoComplete="off"
              spellCheck={false}
              placeholder={labels.searchPlaceholder}
              value={query}
              role="combobox"
              aria-expanded={showList}
              aria-controls={listboxId}
              aria-autocomplete="list"
              aria-activedescendant={showList && matches.length ? `${ids}-opt-${active}` : undefined}
              data-graph-search
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
                setListOpen(true);
              }}
              onFocus={() => setListOpen(true)}
              onBlur={() => window.setTimeout(() => setListOpen(false), 120)}
              onKeyDown={onSearchKey}
            />
          </div>
          <ul id={listboxId} role="listbox" aria-label={labels.search} className={styles.results} hidden={!showList} data-graph-results>
            {matches.map((m, i) => (
              <li
                key={m.node.id}
                id={`${ids}-opt-${i}`}
                role="option"
                aria-selected={i === active}
                className={styles.option}
                style={{ ['--hue' as string]: `var(--domain-${m.node.hue})` }}
                onMouseDown={(e) => {
                  e.preventDefault();
                  choose(i);
                }}
                onMouseEnter={() => setActive(i)}
              >
                <span className={`${styles.nodeKey} ${styles[`key_${m.node.type}`]}`} aria-hidden="true" />
                <span className={styles.optionLabel}>{m.node.label}</span>
                <span className={styles.optionType}>{m.node.type === 'project' ? labels.typeOneProject : m.node.type === 'concept' ? labels.typeOneConcept : labels.typeOneDomain}</span>
              </li>
            ))}
            {showList && matches.length === 0 && <li className={styles.noMatch}>{labels.noMatch}</li>}
          </ul>
        </div>

        <button type="button" className={styles.filtersToggle} aria-expanded={filtersOpen} aria-controls={`${ids}-filters`} onClick={() => setFiltersOpen((o) => !o)}>
          <GraphIcon name="filter" size={16} />
          {labels.filters}
          <GraphIcon name="chevron" size={16} className={filtersOpen ? styles.flip : undefined} />
        </button>

        <div id={`${ids}-filters`} className={styles.filters} data-open={filtersOpen} data-graph-filters>
          <fieldset className={styles.fieldset}>
            <legend>{labels.types}</legend>
            {TYPES.map((t) => (
              <label key={t} className={styles.check}>
                <input type="checkbox" checked={types.has(t)} onChange={() => toggleType(t)} data-graph-type={t} />
                <span className={`${styles.nodeKey} ${styles[`key_${t}`]} ${styles.neutralKey}`} aria-hidden="true" />
                <span>{t === 'project' ? labels.typeProject : t === 'concept' ? labels.typeConcept : labels.typeDomain}</span>
                <span className={styles.count}>{counts[t]}</span>
              </label>
            ))}
          </fieldset>
          <fieldset className={styles.fieldset}>
            <legend>
              {labels.domains}
              <span className={styles.bulk}>
                <button type="button" onClick={() => setDomains(new Set(data.domains.map((d) => d.id)))} data-graph-domains="all">
                  {labels.all}
                </button>
                <button type="button" onClick={() => setDomains(new Set())} data-graph-domains="none">
                  {labels.none}
                </button>
              </span>
            </legend>
            {data.domains.map((d) => (
              <label key={d.id} className={styles.check} style={{ ['--hue' as string]: `var(--domain-${d.hue})` }}>
                <input type="checkbox" checked={domains.has(d.id)} onChange={() => toggleDomain(d.id)} data-graph-domain={d.id} />
                <span className={styles.dot} aria-hidden="true" />
                <span>{d.name}</span>
                <span className={styles.count}>{d.projects + d.concepts}</span>
              </label>
            ))}
          </fieldset>
          <label className={styles.switchRow}>
            <input type="checkbox" checked={labelsOn} onChange={(e) => setLabelsOn(e.target.checked)} data-graph-labels />
            <span>Show labels</span>
          </label>
          <div className={styles.legend} role="group" aria-label={labels.legend}>
            <span>
              <svg width="30" height="8" aria-hidden="true">
                <line x1="1" y1="4" x2="29" y2="4" className={styles.lkUses} />
              </svg>
              {labels.edgeUses}
            </span>
            <span>
              <svg width="30" height="8" aria-hidden="true">
                <line x1="1" y1="4" x2="29" y2="4" className={styles.lkRelated} />
              </svg>
              {labels.edgeRelated}
            </span>
            <span>
              <svg width="30" height="8" aria-hidden="true">
                <line x1="1" y1="4" x2="29" y2="4" className={styles.lkBroader} />
              </svg>
              {labels.edgeBroader}
            </span>
            <span>
              <svg width="30" height="8" aria-hidden="true">
                <line x1="1" y1="4" x2="29" y2="4" className={styles.lkDomain} />
              </svg>
              {labels.edgeInDomain}
            </span>
          </div>
        </div>
        <a className={styles.listLink} href="#graph-list">
          <GraphIcon name="list" size={16} />
          {labels.listView}
        </a>
      </aside>

      <div className={styles.stage} ref={stageRef} data-graph-stage data-has-selection={selected ? '' : undefined}>
        <div
          ref={wrapRef}
          className={styles.canvasWrap}
          role="application"
          aria-roledescription="knowledge graph"
          aria-label={labels.canvasLabel}
          aria-describedby={hintId}
          tabIndex={0}
          onKeyDown={onCanvasKey}
          onPointerDown={() => setHintSeen(true)}
          onWheel={() => setHintSeen(true)}
          data-graph-canvas
        >
          <canvas ref={canvasRef} className={styles.canvas} />
        </div>

        <div className={styles.tools} role="group" aria-label="View">
          <button type="button" className={styles.tool} onClick={() => engineRef.current?.zoomBy(1.4)} aria-label={labels.zoomIn} data-graph-zoom="in">
            <GraphIcon name="plus" />
          </button>
          <button type="button" className={styles.tool} onClick={() => engineRef.current?.zoomBy(1 / 1.4)} aria-label={labels.zoomOut} data-graph-zoom="out">
            <GraphIcon name="minus" />
          </button>
          <button type="button" className={styles.tool} onClick={reset} aria-label={labels.reset} data-graph-zoom="reset">
            <GraphIcon name="fit" />
          </button>
        </div>

        <div className={styles.minimap} aria-hidden="true" hidden={!minimapOn} data-graph-minimap>
          <canvas ref={miniRef} className={styles.minimapCanvas} />
        </div>

        <p id={hintId} className={styles.hint} hidden={hintSeen}>
          Drag to pan, scroll or pinch to zoom, select a node to focus it. With the keyboard: arrow keys move between nodes, Enter opens the page, + and − zoom, 0 fits everything.
        </p>

        {selected && <Panel node={selected} data={data} relations={relationsById.get(selected.id) ?? []} labels={labels} onSelect={select} onClose={() => setSelectedId(null)} />}

        <p className="sr-only" role="status" aria-live="polite">
          {announce}
        </p>
      </div>
    </div>
  );
}

