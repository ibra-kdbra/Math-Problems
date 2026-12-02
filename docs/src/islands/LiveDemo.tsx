/**
 * Live demo island: a poster and a "Run live demo" button; the project's own browser app is loaded
 * into a sandboxed iframe only after the click. Rendered on the server (poster, button and a plain
 * "open in a new tab" link work without JavaScript) and hydrated when scrolled into view.
 *
 * Launching: any link or button with `data-launch-demo="<id>"` (the hero's "Run live demo", the poster,
 * the run button) starts it, also when pressed before this island hydrated; the click handler is in
 * Demo.astro.
 */
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Button } from './kit/Button';
import { Icon } from './kit/Icon';
import { useInView } from './kit/hooks/useInView';
import styles from './livedemo.module.css';

export interface LiveDemoProps {
  /** Project id (also the folder under /demos/). */
  id: string;
  /** Name of the program, used in labels. */
  title: string;
  /** URL of the demo page, such as /demos/fractal-gh/index.html (also the "open in a new tab" link). */
  src: string;
  /** Poster image shown before the demo is started. */
  poster?: string;
  /** Poster for the phone-shaped frame (below 34rem of width). */
  posterNarrow?: string;
}

/** The frame grows to the app's own height when that is at most this tall (px), so no panel is cut off. */
const GROW_CAP = 960;
const FOCUSABLE = 'a[href], button:not([disabled]), iframe, input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Everything a first-party demo needs, nothing more: scripts and same-origin storage and workers. */
const SANDBOX = 'allow-scripts allow-same-origin allow-forms allow-downloads allow-modals allow-pointer-lock allow-popups allow-popups-to-escape-sandbox';

export default function LiveDemo({ id, title, src, poster, posterNarrow }: LiveDemoProps) {
  // Inside the frame the demo drops its own start screen and chrome (?embed=1, see each project's page).
  const frameSrc = `${src}${src.includes('?') ? '&' : '?'}embed=1`;
  const headingId = useId();
  const [running, setRunning] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [reserved, setReserved] = useState<number | null>(null);
  const [grown, setGrown] = useState<number | null>(null);
  const [announce, setAnnounce] = useState('');
  const rootRef = useRef<HTMLDivElement | null>(null);
  const section = useRef<HTMLElement | null>(null);
  const viewport = useRef<HTMLDivElement | null>(null);
  const frame = useRef<HTMLIFrameElement | null>(null);
  const runButton = useRef<HTMLButtonElement | null>(null);
  const fullButton = useRef<HTMLButtonElement | null>(null);
  const closeButton = useRef<HTMLButtonElement | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const stopWatching = useRef<(() => void) | undefined>(undefined);
  const inView = useInView(viewport, '0px');

  const launch = useCallback(() => {
    setLoaded(false);
    setGrown(null);
    setRunning(true);
    setAnnounce(`Starting ${title}`);
  }, [title]);

  const stop = useCallback(() => {
    stopWatching.current?.();
    setFullscreen(false);
    setRunning(false);
    setLoaded(false);
    setGrown(null);
    setAnnounce('Demo stopped');
    requestAnimationFrame(() => runButton.current?.focus());
  }, []);

  // Launch requested by the page (hero button), also when it was pressed before this island hydrated.
  useEffect(() => {
    const root = document.documentElement;
    const request = (wanted: string | undefined) => {
      if (wanted === id) {
        delete root.dataset.launchDemo;
        launch();
      }
    };
    request(root.dataset.launchDemo);
    const onEvent = (e: Event) => request((e as CustomEvent<string>).detail);
    window.addEventListener('livedemo:launch', onEvent);
    return () => window.removeEventListener('livedemo:launch', onEvent);
  }, [id, launch]);

  // Tell the demo when it is scrolled out of sight so that it can pause itself (it may listen for
  // { type: 'docs-demo', visible: boolean }; demos that do not simply ignore it).
  useEffect(() => {
    if (running && loaded) frame.current?.contentWindow?.postMessage({ type: 'docs-demo', visible: inView }, window.location.origin);
  }, [inView, running, loaded]);

  const toggleFullscreen = useCallback(() => {
    setFullscreen((on) => {
      if (!on) {
        opener.current = document.activeElement as HTMLElement | null;
        // The frame leaves the flow while it fills the window: keep its space so the page does not jump.
        setReserved(rootRef.current?.offsetHeight ?? null);
      }
      return !on;
    });
  }, []);

  // Full screen (the workbench's own pattern): lock the page's scroll, move focus in, give it back on exit.
  useLayoutEffect(() => {
    if (!fullscreen) return;
    const html = document.documentElement;
    const previous = html.style.overflow;
    html.style.overflow = 'hidden';
    closeButton.current?.focus();
    const back = opener.current;
    return () => {
      html.style.overflow = previous;
      setReserved(null);
      const target = back?.isConnected ? back : fullButton.current;
      target?.focus();
    };
  }, [fullscreen]);

  // Esc leaves full screen, also while the focus is inside the demo (the frame is same-origin).
  useEffect(() => {
    if (!fullscreen) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') setFullscreen(false);
    };
    document.addEventListener('keydown', onKey);
    let inner: Window | null = null;
    try {
      inner = frame.current?.contentWindow ?? null;
      inner?.addEventListener('keydown', onKey);
    } catch {
      inner = null;
    }
    return () => {
      document.removeEventListener('keydown', onKey);
      try {
        inner?.removeEventListener('keydown', onKey);
      } catch {
        /* the frame is gone */
      }
    };
  }, [fullscreen, loaded]);

  // Keep Tab inside the frame while it is full screen.
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (!fullscreen || e.key !== 'Tab' || !section.current) return;
    const list = [...section.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.getClientRects().length > 0);
    if (list.length === 0) return;
    const first = list[0]!;
    const last = list[list.length - 1]!;
    const active = document.activeElement;
    if (e.shiftKey && active === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && active === last) {
      e.preventDefault();
      first.focus();
    }
  };

  // The demos are apps with their own panels. When the app is only a little taller than the frame, grow the
  // frame to fit it (a few times at most; the app's height can depend on the frame's), so that its controls
  // are in view without scrolling inside the frame.
  const watchContent = () => {
    let el: HTMLElement | null = null;
    try {
      el = frame.current?.contentDocument?.documentElement ?? null;
    } catch {
      el = null;
    }
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const target = el;
    let steps = 0;
    const measure = () => {
      const base = viewport.current?.clientHeight ?? 0;
      const wanted = Math.ceil(target.scrollHeight);
      if (steps < 4 && wanted > base + 2 && wanted <= GROW_CAP) {
        steps += 1;
        setGrown((g) => Math.max(g ?? 0, wanted));
      }
    };
    const observer = new ResizeObserver(measure);
    observer.observe(target);
    const timer = window.setTimeout(measure, 900);
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
    };
  };
  useEffect(() => () => stopWatching.current?.(), []);

  const onLoad = () => {
    setLoaded(true);
    setAnnounce(`${title} is running. Click inside it to use the keyboard.`);
    stopWatching.current?.();
    stopWatching.current = watchContent();
    // Hand keyboard focus to the demo, so that its own shortcuts work straight away.
    frame.current?.focus();
    try {
      frame.current?.contentWindow?.focus();
    } catch {
      /* cross-origin frames refuse; the iframe itself already has focus */
    }
  };

  return (
    <div ref={rootRef} className={styles.root} style={reserved ? { blockSize: reserved } : undefined}>
      <section
        ref={section}
        className={styles.demo}
        aria-labelledby={fullscreen ? undefined : headingId}
        aria-label={fullscreen ? `${title}: live demo` : undefined}
        role={fullscreen ? 'dialog' : undefined}
        aria-modal={fullscreen || undefined}
        data-live-demo={id}
        data-state={running ? (loaded ? 'running' : 'loading') : 'idle'}
        data-fullscreen={fullscreen || undefined}
        onKeyDown={onKeyDown}
      >
        <header className={styles.header}>
          <div className={styles.heading}>
            <h3 id={headingId} className={styles.title}>
              Live demo
            </h3>
            <p className={styles.summary}>The project&rsquo;s own web app, running in a sandboxed frame.</p>
          </div>
          <div className={styles.bar} role="toolbar" aria-label="Demo controls">
            {running ? (
              !fullscreen && (
                <Button key="stop" size="sm" icon="close" onClick={stop}>
                  Stop demo
                </Button>
              )
            ) : (
              <Button key="run" ref={runButton} size="sm" variant="primary" icon="play" onClick={launch} data-launch-demo={id} data-demo-run>
                Run live demo
              </Button>
            )}
            {running &&
              (fullscreen ? (
                <Button ref={closeButton} size="sm" icon="fullscreen-exit" onClick={toggleFullscreen} aria-keyshortcuts="Escape">
                  Close
                </Button>
              ) : (
                <Button ref={fullButton} size="sm" icon="fullscreen" onClick={toggleFullscreen}>
                  Full screen
                </Button>
              ))}
            <a className={styles.link} href={src} target="_blank" rel="noopener">
              <Icon name="external" size={16} />
              Open in a new tab
              <span className="sr-only"> (opens the demo on its own page)</span>
            </a>
          </div>
        </header>

        <div className={styles.viewport} ref={viewport} style={grown && !fullscreen ? { ['--demo-grown' as string]: `${grown}px` } : undefined}>
          {running ? (
            <>
              <iframe
                ref={frame}
                className={styles.frame}
                src={frameSrc}
                title={`${title}: live demo`}
                sandbox={SANDBOX}
                allow="fullscreen; clipboard-write; autoplay"
                referrerPolicy="no-referrer"
                onLoad={onLoad}
              />
              {!loaded && (
                <div className={styles.loading} aria-hidden="true">
                  <span className={styles.spinner} />
                </div>
              )}
            </>
          ) : (
            <button type="button" className={styles.poster} onClick={launch} data-launch-demo={id} aria-label={`Run live demo: ${title}`} data-demo-poster>
              {poster ? (
                <picture style={{ display: 'contents' }}>
                  {posterNarrow && <source media="(max-width: 34rem)" srcSet={posterNarrow} />}
                  <img className={styles.posterImage} src={poster} alt={`Screenshot of ${title}`} loading="lazy" decoding="async" />
                </picture>
              ) : (
                <span className={styles.posterEmpty} aria-hidden="true" />
              )}
              <span className={styles.posterPlay} aria-hidden="true">
                <Icon name="play" size={22} />
                <span>Run live demo</span>
              </span>
            </button>
          )}
        </div>
        <span className="sr-only" role="status">
          {announce}
        </span>
      </section>
    </div>
  );
}
