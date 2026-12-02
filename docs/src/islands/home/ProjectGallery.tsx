/**
 * The project gallery of the home page: a faceted catalogue. On wide screens a filter rail (areas,
 * how a project runs, languages) sits beside one flat grid of tiles; below 1024px the same rail is a
 * bottom sheet behind a "Filters" button. A search box answers as you type, a live count says how many
 * projects remain, and active filters show as removable chips.
 *
 * The page renders it on the server with every tile visible (links, titles and summaries work and are
 * indexable without JavaScript); the island then adds the filters. State is mirrored in the URL
 * (`?domain=fractals,cryptography&lang=Python&runs=demo&q=set`) so a view can be shared, and the hero
 * links here with `/?domain=<id>#projects`. Tiles with a clip play it while hovered or focused, or
 * while visible on touch screens, never with reduced motion.
 */
import { memo, useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { artPath } from './art';
import styles from './gallery.module.css';
import type { GalleryDomain, GalleryProject } from './types';

interface Props {
  projects: GalleryProject[];
  domains: GalleryDomain[];
  /** Concept names per project id, searched but not shown. */
  keywords: Record<string, string>;
}

type Run = 'demo' | 'explorer';

interface Filters {
  domains: string[];
  runs: Run[];
  langs: string[];
  query: string;
}

const EMPTY: Filters = { domains: [], runs: [], langs: [], query: '' };

const RUNS: { id: Run; label: string; hint: string }[] = [
  { id: 'demo', label: 'Live demo', hint: 'the real program' },
  { id: 'explorer', label: 'Explorer', hint: 'interactive model' },
];

const TOP_LANGS = 5;

type Skip = 'domain' | 'runs' | 'lang';

function words(query: string): string[] {
  return query.toLowerCase().split(/\s+/).filter(Boolean);
}

function matches(p: GalleryProject, f: Filters, w: string[], keywords: string, skip?: Skip): boolean {
  if (skip !== 'domain' && f.domains.length > 0 && !f.domains.includes(p.domain)) return false;
  if (skip !== 'runs' && f.runs.length > 0 && !f.runs.some((r) => (r === 'demo' ? p.demo : p.explorer))) return false;
  if (skip !== 'lang' && f.langs.length > 0 && !f.langs.some((l) => p.languages.includes(l))) return false;
  if (w.length === 0) return true;
  const haystack = `${p.name} ${p.summary} ${p.languages.join(' ')} ${p.domainName} ${p.domainLabel} ${p.id} ${keywords}`.toLowerCase();
  return w.every((x) => haystack.includes(x));
}

function isFiltered(f: Filters): boolean {
  return f.domains.length > 0 || f.runs.length > 0 || f.langs.length > 0 || f.query.trim() !== '';
}

function toggle<T>(list: T[], item: T): T[] {
  return list.includes(item) ? list.filter((x) => x !== item) : [...list, item];
}

/* ---- URL ----------------------------------------------------------------------------------- */

const OWN_PARAMS = ['domain', 'q', 'lang', 'runs', 'demo', 'interactive'];

function readUrl(domains: GalleryDomain[], languages: string[]): Filters {
  const params = new URLSearchParams(window.location.search);
  const list = (key: string) =>
    (params.get(key) ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  const runs: Run[] = list('runs').filter((r): r is Run => r === 'demo' || r === 'explorer');
  // The earlier toggles, so old links keep working.
  if (params.get('demo') === '1' && !runs.includes('demo')) runs.push('demo');
  if (params.get('interactive') === '1' && !runs.includes('explorer')) runs.push('explorer');
  const langs = list('lang')
    .map((l) => languages.find((x) => x === l || x === l.replace(/ /g, '+') || x.toLowerCase() === l.toLowerCase()))
    .filter((l): l is string => Boolean(l));
  return {
    domains: domains.map((d) => d.id).filter((id) => list('domain').includes(id)),
    runs,
    langs: [...new Set(langs)],
    query: params.get('q') ?? '',
  };
}

function writeUrl(f: Filters) {
  const params = new URLSearchParams(window.location.search);
  for (const key of OWN_PARAMS) params.delete(key);
  const parts = [params.toString()];
  const add = (key: string, values: string[]) => values.length > 0 && parts.push(`${key}=${values.map(encodeURIComponent).join(',')}`);
  add('domain', f.domains);
  add('runs', f.runs);
  add('lang', f.langs);
  if (f.query.trim()) parts.push(`q=${encodeURIComponent(f.query.trim())}`);
  const search = parts.filter(Boolean).join('&');
  window.history.replaceState(null, '', `${window.location.pathname}${search ? `?${search}` : ''}${window.location.hash}`);
}

/* ---- Icons ---------------------------------------------------------------------------------- */

function Svg({ children, size = 16 }: { children: ReactNode; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {children}
    </svg>
  );
}

const SearchIcon = () => (
  <Svg size={18}>
    <circle cx="11" cy="11" r="6.5" />
    <path d="m16 16 4.5 4.5" />
  </Svg>
);
const CloseIcon = () => (
  <Svg size={14}>
    <path d="m6 6 12 12M18 6 6 18" />
  </Svg>
);
const SlidersIcon = () => (
  <Svg size={18}>
    <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
    <circle cx="15" cy="7" r="2" />
    <circle cx="9" cy="17" r="2" />
  </Svg>
);

function PlayIcon() {
  return (
    <svg viewBox="0 0 24 24" width="11" height="11" fill="currentColor" aria-hidden="true" focusable="false">
      <path d="M7 4.5v15l12-7.5-12-7.5Z" />
    </svg>
  );
}

/* ---- Tile ----------------------------------------------------------------------------------- */

const Tile = memo(function Tile({ project }: { project: GalleryProject }) {
  const ref = useRef<HTMLElement | null>(null);
  const video = useRef<HTMLVideoElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const clip = project.clip;

  useEffect(() => {
    const el = ref.current;
    const v = video.current;
    if (!clip || !el || !v) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const hover = window.matchMedia('(hover: hover)').matches;
    const play = () => {
      v.play().then(
        () => setPlaying(true),
        () => setPlaying(false),
      );
    };
    const stop = () => {
      v.pause();
      setPlaying(false);
    };
    if (hover) {
      el.addEventListener('pointerenter', play);
      el.addEventListener('pointerleave', stop);
      el.addEventListener('focusin', play);
      el.addEventListener('focusout', stop);
      return () => {
        el.removeEventListener('pointerenter', play);
        el.removeEventListener('pointerleave', stop);
        el.removeEventListener('focusin', play);
        el.removeEventListener('focusout', stop);
        v.pause();
      };
    }
    const observer = new IntersectionObserver((entries) => (entries[entries.length - 1]!.isIntersecting ? play() : stop()), { threshold: 0.7 });
    observer.observe(el);
    return () => {
      observer.disconnect();
      v.pause();
    };
  }, [clip]);

  const img = project.image;
  return (
    <article ref={ref} className={styles.tile} data-project-card={project.id} data-hue={project.hue}>
      <div className={styles.media}>
        {img ? (
          <img
            src={img.src}
            srcSet={img.srcset}
            sizes="(min-width: 64rem) 18rem, (min-width: 40rem) 45vw, 7rem"
            width={img.width}
            height={img.height}
            alt=""
            loading="lazy"
            decoding="async"
            className={styles.image}
          />
        ) : (
          <svg className={styles.art} viewBox="0 0 100 62" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
            <path d={artPath(project.id)} />
          </svg>
        )}
        {clip && (
          <video ref={video} className={styles.clip} data-playing={playing} muted loop playsInline preload="none" poster={img?.src} aria-hidden="true" tabIndex={-1}>
            <source src={clip.src} type={clip.type} />
          </video>
        )}
        {project.demo && (
          <span className={styles.marker} data-badge="demo">
            <PlayIcon />
            Live demo
          </span>
        )}
      </div>
      <div className={styles.body}>
        <p className={styles.label}>
          <span className="dot" aria-hidden="true" />
          {project.domainLabel}
        </p>
        <h3 className={styles.title}>
          <a className={styles.link} href={project.url}>
            {project.name}
          </a>
        </h3>
        <p className={styles.summary}>{project.summary}</p>
        <ul className={styles.langs} aria-label="Languages">
          {project.languages.slice(0, 3).map((l) => (
            <li key={l}>{l}</li>
          ))}
          {project.languages.length > 3 && <li>+{project.languages.length - 3}</li>}
          {project.broken && <li className={styles.broken}>needs attention</li>}
        </ul>
      </div>
    </article>
  );
});

/* ---- Gallery -------------------------------------------------------------------------------- */

export default function ProjectGallery({ projects, domains, keywords }: Props) {
  const uid = useId();
  const [filters, setFilters] = useState<Filters>(EMPTY);
  const [ready, setReady] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [narrow, setNarrow] = useState(false);
  const [moreLangs, setMoreLangs] = useState(false);

  const searchRef = useRef<HTMLInputElement>(null);
  const filtersButton = useRef<HTMLButtonElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const mainRef = useRef<HTMLDivElement>(null);
  const chipsRef = useRef<HTMLUListElement>(null);
  const afterRemove = useRef<number | null>(null);
  const returnFocusRef = useRef(false);

  const languages = useMemo(() => {
    const n = new Map<string, number>();
    for (const p of projects) for (const l of p.languages) n.set(l, (n.get(l) ?? 0) + 1);
    return [...n.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([l]) => l);
  }, [projects]);

  // Read the filters from the URL once the island is running (the server render shows everything).
  useEffect(() => {
    setFilters(readUrl(domains, languages));
    setReady(true);
  }, [domains, languages]);

  // Mirror them back, without adding history entries.
  useEffect(() => {
    if (ready) writeUrl(filters);
  }, [ready, filters]);

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 63.99rem)');
    const update = () => setNarrow(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  const sheetOpen = sheet && narrow;
  const closeSheet = useCallback((returnFocus = true) => {
    // Focus goes back once the page behind the sheet is live again (see the effect below).
    returnFocusRef.current = returnFocus;
    setSheet(false);
  }, []);

  // The sheet: focus goes in, Tab stays inside, Esc closes, the page behind does not scroll.
  useEffect(() => {
    if (!sheetOpen) return;
    const root = document.documentElement;
    const previous = root.style.overflow;
    root.style.overflow = 'hidden';
    const main = mainRef.current;
    if (main) main.inert = true;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeSheet();
        return;
      }
      if (e.key !== 'Tab' || !sheetRef.current) return;
      const focusable = [...sheetRef.current.querySelectorAll<HTMLElement>('button, input, a[href]')].filter((el) => !el.hasAttribute('disabled'));
      if (focusable.length === 0) return;
      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      const active = document.activeElement;
      if (e.shiftKey && (active === first || !sheetRef.current.contains(active))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || !sheetRef.current.contains(active))) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      root.style.overflow = previous;
      if (main) main.inert = false;
      if (returnFocusRef.current) filtersButton.current?.focus();
      returnFocusRef.current = false;
    };
  }, [sheetOpen, closeSheet]);

  // Growing past the breakpoint turns the sheet back into the rail.
  useEffect(() => {
    if (!narrow && sheet) setSheet(false);
  }, [narrow, sheet]);

  const w = useMemo(() => words(filters.query), [filters.query]);

  const visible = useMemo(() => projects.filter((p) => matches(p, filters, w, keywords[p.id] ?? '')), [projects, filters, w, keywords]);

  /** Counts beside each option: what the option would show given every OTHER filter. */
  const counts = useMemo(() => {
    const domain = new Map<string, number>();
    const run = new Map<Run, number>();
    const lang = new Map<string, number>();
    for (const p of projects) {
      const kw = keywords[p.id] ?? '';
      if (matches(p, filters, w, kw, 'domain')) domain.set(p.domain, (domain.get(p.domain) ?? 0) + 1);
      if (matches(p, filters, w, kw, 'runs')) {
        if (p.demo) run.set('demo', (run.get('demo') ?? 0) + 1);
        if (p.explorer) run.set('explorer', (run.get('explorer') ?? 0) + 1);
      }
      if (matches(p, filters, w, kw, 'lang')) for (const l of p.languages) lang.set(l, (lang.get(l) ?? 0) + 1);
    }
    let all = 0;
    for (const n of domain.values()) all += n;
    return { domain, run, lang, all };
  }, [projects, filters, w, keywords]);

  const runnable = projects.filter((p) => p.demo || p.explorer).length;
  const filtered = isFiltered(filters);
  const domainById = useMemo(() => new Map(domains.map((d) => [d.id, d])), [domains]);
  const single = filters.domains.length === 1 ? domainById.get(filters.domains[0]!) : undefined;

  // Active chips, in the order of the rail.
  const chips = [
    ...filters.domains.map((id) => ({ key: `d:${id}`, label: domainById.get(id)?.label ?? id, hue: domainById.get(id)?.hue, remove: () => setFilters((f) => ({ ...f, domains: f.domains.filter((x) => x !== id) })) })),
    ...filters.runs.map((r) => ({ key: `r:${r}`, label: RUNS.find((x) => x.id === r)!.label, hue: undefined, remove: () => setFilters((f) => ({ ...f, runs: f.runs.filter((x) => x !== r) })) })),
    ...filters.langs.map((l) => ({ key: `l:${l}`, label: l, hue: undefined, mono: true, remove: () => setFilters((f) => ({ ...f, langs: f.langs.filter((x) => x !== l) })) })),
    ...(filters.query.trim() ? [{ key: 'q', label: `“${filters.query.trim()}”`, hue: undefined, remove: () => setFilters((f) => ({ ...f, query: '' })) }] : []),
  ] as { key: string; label: string; hue?: number; mono?: boolean; remove: () => void }[];
  const activeCount = chips.length;

  const removeChip = (index: number, remove: () => void) => {
    afterRemove.current = index;
    remove();
  };
  // After a chip goes, focus moves to its neighbour (or to the search field), never to the page top.
  useEffect(() => {
    const i = afterRemove.current;
    if (i === null) return;
    afterRemove.current = null;
    const buttons = chipsRef.current?.querySelectorAll<HTMLButtonElement>('button');
    const target = buttons && buttons.length > 0 ? buttons[Math.min(i, buttons.length - 1)] : searchRef.current;
    target?.focus();
  }, [filters]);

  const clearAll = () => {
    setFilters(EMPTY);
    if (!sheetOpen) searchRef.current?.focus();
  };

  const status = !filtered ? `All ${projects.length} projects` : `${visible.length} of ${projects.length} projects`;

  const sheetProps = sheetOpen ? { role: 'dialog', 'aria-modal': true, 'aria-label': 'Filters' } : { role: 'group', 'aria-label': 'Filters' };

  return (
    <div className={styles.gallery} data-gallery data-ready={ready}>
      <header className={styles.head}>
        <h2 id="projects-title" className={styles.heading}>
          Projects
        </h2>
        <p className={styles.lead}>
          {runnable === projects.length ? `All ${projects.length} run in your browser.` : `${runnable} of ${projects.length} run in your browser.`}
        </p>
      </header>

      <div className={styles.layout} data-gallery-layout>
        {sheetOpen && <div className={styles.scrim} onClick={() => closeSheet()} aria-hidden="true" />}

        <div ref={sheetRef} className={styles.rail} data-gallery-filters data-open={sheetOpen} {...sheetProps}>
          <div className={styles.railHead}>
            <p className={styles.railTitle}>Filters</p>
            <button ref={closeRef} type="button" className={styles.closeButton} onClick={() => closeSheet()} data-gallery-close>
              <CloseIcon />
              Close
            </button>
          </div>

          <div className={styles.railBody}>
            <div role="group" aria-labelledby={`${uid}-area`} className={styles.facet}>
              <p id={`${uid}-area`} className={styles.facetTitle}>
                Area
              </p>
              <button type="button" className={styles.row} aria-pressed={filters.domains.length === 0} onClick={() => setFilters((f) => ({ ...f, domains: [] }))} data-area="all">
                <span className={styles.rowLabel}>All areas</span>
                <span className={styles.rowCount}>{counts.all}</span>
              </button>
              {domains.map((d) => {
                const n = counts.domain.get(d.id) ?? 0;
                return (
                  <button
                    key={d.id}
                    type="button"
                    className={styles.row}
                    data-hue={d.hue}
                    data-area={d.id}
                    data-empty={n === 0}
                    aria-pressed={filters.domains.includes(d.id)}
                    onClick={() => setFilters((f) => ({ ...f, domains: toggle(f.domains, d.id) }))}
                  >
                    <span className="dot" aria-hidden="true" />
                    <span className={styles.rowLabel}>{d.label}</span>
                    <span className={styles.rowCount}>{n}</span>
                  </button>
                );
              })}
            </div>

            <fieldset className={styles.facet}>
              <legend className={styles.facetTitle}>Runs as</legend>
              {RUNS.map((r) => (
                <label key={r.id} className={styles.check} data-empty={(counts.run.get(r.id) ?? 0) === 0 && !filters.runs.includes(r.id)}>
                  <input type="checkbox" checked={filters.runs.includes(r.id)} onChange={() => setFilters((f) => ({ ...f, runs: toggle(f.runs, r.id) }))} data-runs={r.id} />
                  <span className={styles.checkText}>
                    <span className={styles.checkName}>{r.label}</span>
                    <span className={styles.checkHint}>{r.hint}</span>
                  </span>
                  <span className={styles.rowCount}>{counts.run.get(r.id) ?? 0}</span>
                </label>
              ))}
            </fieldset>

            <fieldset className={styles.facet}>
              <legend className={styles.facetTitle}>Language</legend>
              {languages.filter((l, i) => moreLangs || i < TOP_LANGS || filters.langs.includes(l)).map((l) => (
                <label key={l} className={styles.check} data-compact data-empty={(counts.lang.get(l) ?? 0) === 0 && !filters.langs.includes(l)}>
                  <input type="checkbox" checked={filters.langs.includes(l)} onChange={() => setFilters((f) => ({ ...f, langs: toggle(f.langs, l) }))} data-lang={l} />
                  <span className={styles.checkText}>
                    <span className={`${styles.checkName} ${styles.mono}`}>{l}</span>
                  </span>
                  <span className={styles.rowCount}>{counts.lang.get(l) ?? 0}</span>
                </label>
              ))}
              {languages.length > TOP_LANGS && (
                <button type="button" className={styles.moreButton} aria-expanded={moreLangs} onClick={() => setMoreLangs((m) => !m)}>
                  {moreLangs ? 'Show fewer' : `Show ${languages.length - TOP_LANGS} more`}
                </button>
              )}
            </fieldset>
          </div>

          <div className={styles.railFoot}>
            <button type="button" className={styles.showButton} onClick={() => closeSheet()}>
              Show {visible.length} {visible.length === 1 ? 'project' : 'projects'}
            </button>
            <button type="button" className={styles.textButton} onClick={clearAll} disabled={!filtered}>
              Clear all
            </button>
          </div>
        </div>

        <div ref={mainRef} className={styles.main}>
          <div className={styles.bar}>
            <div className={styles.search}>
              <label htmlFor={`${uid}-search`} className={styles.srOnly}>
                Search projects
              </label>
              <span className={styles.searchIcon}>
                <SearchIcon />
              </span>
              <input
                ref={searchRef}
                id={`${uid}-search`}
                type="search"
                className={styles.searchInput}
                placeholder="Search name, topic or language"
                value={filters.query}
                autoComplete="off"
                spellCheck={false}
                onChange={(e) => setFilters((f) => ({ ...f, query: e.target.value }))}
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && filters.query) {
                    e.preventDefault();
                    setFilters((f) => ({ ...f, query: '' }));
                  }
                }}
                data-gallery-search
              />
            </div>
            <button
              ref={filtersButton}
              type="button"
              className={styles.filtersButton}
              aria-haspopup="dialog"
              aria-expanded={sheetOpen}
              onClick={() => setSheet(true)}
              data-gallery-filters-button
            >
              <SlidersIcon />
              Filters
              {activeCount > 0 && (
                <span className={styles.badge} aria-label={`${activeCount} active`}>
                  {activeCount}
                </span>
              )}
            </button>
            <p className={styles.status} role="status" aria-live="polite" data-gallery-status>
              {status}
            </p>
          </div>

          {activeCount > 0 && (
            <div className={styles.active}>
              <ul ref={chipsRef} className={styles.chips} aria-label="Active filters">
                {chips.map((c, i) => (
                  <li key={c.key}>
                    <button
                      type="button"
                      className={`${styles.chip} ${c.mono ? styles.mono : ''}`}
                      data-hue={c.hue}
                      data-chip={c.key}
                      onClick={() => removeChip(i, c.remove)}
                      aria-label={`Remove filter: ${c.label}`}
                    >
                      {c.hue !== undefined && <span className="dot" aria-hidden="true" />}
                      {c.label}
                      <CloseIcon />
                    </button>
                  </li>
                ))}
              </ul>
              <button type="button" className={styles.textButton} onClick={clearAll} data-gallery-reset>
                Clear all
              </button>
            </div>
          )}

          {single && (
            <div className={styles.domainHead} data-hue={single.hue} data-domain-head={single.id}>
              <p className={styles.domainName}>
                <span className="dot" aria-hidden="true" />
                {single.name}
              </p>
              {single.blurb && <p className={styles.domainBlurb}>{single.blurb}</p>}
              <a className={styles.domainLink} href={single.url}>
                Domain page<span className={styles.srOnly}> for {single.name}</span>
                <span aria-hidden="true"> →</span>
              </a>
            </div>
          )}

          {visible.length > 0 ? (
            <div className={styles.grid} data-gallery-grid>
              {visible.map((p) => (
                <Tile key={p.id} project={p} />
              ))}
            </div>
          ) : (
            <div className={styles.empty} data-gallery-empty>
              <p className={styles.emptyTitle}>No project matches these filters.</p>
              <p className={styles.emptyText}>Remove a filter, or try a broader word such as “fractal”, “prime” or “C++”.</p>
              <button type="button" className={styles.showButton} onClick={clearAll}>
                Clear filters
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
