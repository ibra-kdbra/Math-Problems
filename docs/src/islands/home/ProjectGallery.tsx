/**
 * The project gallery of the home page: every project as a card, grouped by domain, filtered by
 * domain chips, by "live demo" / "interactive" toggles and by a search box that answers as you type.
 *
 * The page renders it on the server with every card visible (links, titles and summaries work and
 * are indexable without JavaScript); the island then adds the filters. State is mirrored in the URL
 * (`?domain=fractals&q=set`) so that a filtered view can be shared. Cards with a clip play it while
 * hovered or focused, or while visible on touch screens, never with reduced motion.
 */
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties } from 'react';
import { artPath } from './art';
import styles from './gallery.module.css';
import type { GalleryDomain, GalleryProject } from './types';

interface Props {
  projects: GalleryProject[];
  domains: GalleryDomain[];
  /** Concept names per project id, searched but not shown. */
  keywords: Record<string, string>;
}

type Only = { demo: boolean; explorer: boolean };

function matches(p: GalleryProject, words: string[], keywords: string): boolean {
  if (words.length === 0) return true;
  const haystack = `${p.name} ${p.summary} ${p.languages.join(' ')} ${p.domainName} ${p.id} ${keywords}`.toLowerCase();
  return words.every((w) => haystack.includes(w));
}

function SparkIcon() {
  return (
    <svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor" aria-hidden="true" focusable="false">
      <path d="M12 2.5l2.2 6.3 6.3 2.2-6.3 2.2L12 19.5l-2.2-6.3L3.5 11l6.3-2.2L12 2.5Z" />
    </svg>
  );
}

function PlayIcon() {
  return (
    <svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor" aria-hidden="true" focusable="false">
      <path d="M7 4.5v15l12-7.5-12-7.5Z" />
    </svg>
  );
}

function Card({ project }: { project: GalleryProject }) {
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
    <article ref={ref} className={styles.card} data-project-card={project.id} style={{ '--hue': `var(--domain-${project.hue})` } as CSSProperties}>
      <div className={styles.media}>
        {img ? (
          <img
            src={img.src}
            srcSet={img.srcset}
            sizes="(min-width: 75rem) 22rem, (min-width: 44rem) 42vw, 92vw"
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
        {(project.demo || project.explorer) && (
          <ul className={styles.badges} aria-label="Ways to try it">
            {project.demo && (
              <li className={styles.badge} data-badge="demo">
                <PlayIcon />
                Live demo
              </li>
            )}
            {project.explorer && (
              <li className={styles.badge} data-badge="explorer">
                <SparkIcon />
                Interactive
              </li>
            )}
          </ul>
        )}
      </div>
      <div className={styles.body}>
        <p className={styles.domainName}>
          <span className="dot" style={{ '--dot-color': 'var(--hue)' } as CSSProperties} aria-hidden="true" />
          {project.domainName}
        </p>
        <h4 className={styles.title}>
          <a className={styles.link} href={project.url}>
            {project.name}
          </a>
        </h4>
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
}

export default function ProjectGallery({ projects, domains, keywords }: Props) {
  const searchId = useId();
  const [query, setQuery] = useState('');
  const [domain, setDomain] = useState<string | null>(null);
  const [only, setOnly] = useState<Only>({ demo: false, explorer: false });
  const [ready, setReady] = useState(false);

  // Read the filters from the URL once the island is running (the server render shows everything).
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const d = params.get('domain');
    if (d && domains.some((x) => x.id === d)) setDomain(d);
    setQuery(params.get('q') ?? '');
    setOnly({ demo: params.get('demo') === '1', explorer: params.get('interactive') === '1' });
    setReady(true);
  }, [domains]);

  // Mirror them back, without adding history entries.
  useEffect(() => {
    if (!ready) return;
    const params = new URLSearchParams(window.location.search);
    const set = (key: string, value: string | null) => (value ? params.set(key, value) : params.delete(key));
    set('domain', domain);
    set('q', query.trim() || null);
    set('demo', only.demo ? '1' : null);
    set('interactive', only.explorer ? '1' : null);
    const search = params.toString();
    const url = `${window.location.pathname}${search ? `?${search}` : ''}${window.location.hash}`;
    window.history.replaceState(null, '', url);
  }, [ready, domain, query, only]);

  const words = useMemo(() => query.toLowerCase().split(/\s+/).filter(Boolean), [query]);

  /** Projects passing everything except the domain chip, so that chip counts follow the other filters. */
  const passing = useMemo(
    () => projects.filter((p) => matches(p, words, keywords[p.id] ?? '') && (!only.demo || p.demo) && (!only.explorer || p.explorer)),
    [projects, words, keywords, only],
  );
  const visible = domain ? passing.filter((p) => p.domain === domain) : passing;
  const countByDomain = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of passing) m.set(p.domain, (m.get(p.domain) ?? 0) + 1);
    return m;
  }, [passing]);

  const groups = domains
    .map((d) => ({ domain: d, items: visible.filter((p) => p.domain === d.id) }))
    .filter((g) => g.items.length > 0);

  const filtered = Boolean(domain) || words.length > 0 || only.demo || only.explorer;
  const reset = () => {
    setQuery('');
    setDomain(null);
    setOnly({ demo: false, explorer: false });
  };
  const status = visible.length === 0 ? 'No projects match.' : filtered ? `Showing ${visible.length} of ${projects.length} projects` : `All ${projects.length} projects`;

  return (
    <div className={styles.gallery} data-gallery data-ready={ready}>
      <div className={styles.toolbar}>
        <div className={styles.controls}>
          <div className={styles.search}>
            <label htmlFor={searchId} className={styles.searchLabel}>
              Search projects
            </label>
            <svg viewBox="0 0 24 24" width="18" height="18" className={styles.searchIcon} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden="true" focusable="false">
              <circle cx="11" cy="11" r="6.5" />
              <path d="m16 16 4.5 4.5" />
            </svg>
            <input
              id={searchId}
              type="search"
              className={styles.searchInput}
              placeholder="Search by name, topic or language"
              value={query}
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && query) {
                  e.preventDefault();
                  setQuery('');
                }
              }}
              data-gallery-search
            />
          </div>
          <div className={styles.toggles} role="group" aria-label="Show only">
            <button type="button" className={styles.toggle} aria-pressed={only.demo} onClick={() => setOnly((o) => ({ ...o, demo: !o.demo }))} data-gallery-only="demo">
              <PlayIcon />
              Live demo
            </button>
            <button type="button" className={styles.toggle} aria-pressed={only.explorer} onClick={() => setOnly((o) => ({ ...o, explorer: !o.explorer }))} data-gallery-only="explorer">
              <SparkIcon />
              Interactive
            </button>
          </div>
        </div>
        <div className={styles.chips} role="group" aria-label="Filter by domain">
          <button type="button" className={styles.chip} aria-pressed={domain === null} onClick={() => setDomain(null)} data-domain-chip="all">
            All <span className={styles.count}>{passing.length}</span>
          </button>
          {domains.map((d) => {
            const n = countByDomain.get(d.id) ?? 0;
            return (
              <button
                key={d.id}
                type="button"
                className={styles.chip}
                aria-pressed={domain === d.id}
                data-empty={n === 0}
                data-domain-chip={d.id}
                style={{ '--hue': `var(--domain-${d.hue})` } as CSSProperties}
                onClick={() => setDomain(domain === d.id ? null : d.id)}
              >
                <span className="dot" style={{ '--dot-color': 'var(--hue)' } as CSSProperties} aria-hidden="true" />
                {d.name}
                <span className={styles.count}>{n}</span>
              </button>
            );
          })}
        </div>
        <p className={styles.statusRow}>
          <span className={styles.status} role="status" aria-live="polite" data-gallery-status>
            {status}
          </span>
          {filtered && (
            <button type="button" className={styles.reset} onClick={reset} data-gallery-reset>
              Clear filters
            </button>
          )}
        </p>
      </div>

      {groups.map(({ domain: d, items }) => (
        <section key={d.id} className={styles.group} aria-labelledby={`group-${d.id}`} data-domain-group={d.id} style={{ '--hue': `var(--domain-${d.hue})` } as CSSProperties}>
          <header className={styles.groupHead}>
            <h3 id={`group-${d.id}`} className={styles.groupTitle}>
              <span className="dot" style={{ '--dot-color': 'var(--hue)' } as CSSProperties} aria-hidden="true" />
              {d.name}
            </h3>
            <span className={styles.groupCount}>
              {items.length} of {d.projects}
            </span>
            <a className={styles.groupLink} href={d.url}>
              Domain page<span className={styles.visuallyHidden}> for {d.name}</span>
              <span aria-hidden="true"> →</span>
            </a>
          </header>
          <div className={styles.grid}>
            {items.map((p) => (
              <Card key={p.id} project={p} />
            ))}
          </div>
        </section>
      ))}

      {visible.length === 0 && (
        <div className={styles.empty}>
          <p>
            Nothing matches <strong>{query.trim() || 'these filters'}</strong>. Try a broader word such as “fractal”, “prime” or “C++”.
          </p>
          <button type="button" className="button" onClick={reset}>
            Show every project
          </button>
        </div>
      )}
    </div>
  );
}
