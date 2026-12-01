/**
 * Live demo island: a poster and a "Run live demo" button; the project's own browser app is loaded
 * into a sandboxed iframe only after the click. Rendered on the server (poster, button and a plain
 * "open in a new tab" link work without JavaScript) and hydrated when scrolled into view.
 *
 * Launching: any link or button with `data-launch-demo="<id>"` (the hero's "Run live demo", the poster,
 * the run button) starts it, also when pressed before this island hydrated; the click handler is in
 * Demo.astro.
 */
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Button } from './kit/Button';
import { Icon } from './kit/Icon';
import { useInView } from './kit/hooks/useInView';
import styles from './kit/demo.module.css';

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
  /** Shape of the frame as `width / height`. */
  aspect?: string;
  /** Shape below 34rem of width, where the demos' own layouts turn into a single column. */
  narrowAspect?: string;
}

/** Everything a first-party demo needs, nothing more: scripts and same-origin storage and workers. */
const SANDBOX = 'allow-scripts allow-same-origin allow-forms allow-downloads allow-modals allow-pointer-lock allow-popups allow-popups-to-escape-sandbox';

export default function LiveDemo({ id, title, src, poster, posterNarrow, aspect = '16 / 10', narrowAspect = '4 / 5' }: LiveDemoProps) {
  // Inside the frame the demo drops its own start screen and chrome (?embed=1, see each project's page).
  const frameSrc = `${src}${src.includes('?') ? '&' : '?'}embed=1`;
  const headingId = useId();
  const [running, setRunning] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [canFullscreen, setCanFullscreen] = useState(false);
  const [announce, setAnnounce] = useState('');
  const viewport = useRef<HTMLDivElement | null>(null);
  const frame = useRef<HTMLIFrameElement | null>(null);
  const runButton = useRef<HTMLButtonElement | null>(null);
  const inView = useInView(viewport, '0px');

  const launch = useCallback(() => {
    setLoaded(false);
    setRunning(true);
    setAnnounce(`Starting ${title}`);
  }, [title]);

  const stop = useCallback(() => {
    if (document.fullscreenElement === viewport.current) void document.exitFullscreen();
    setRunning(false);
    setLoaded(false);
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

  useEffect(() => {
    setCanFullscreen(Boolean(document.fullscreenEnabled));
    const onChange = () => setFullscreen(document.fullscreenElement === viewport.current);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  // Tell the demo when it is scrolled out of sight so that it can pause itself (it may listen for
  // { type: 'docs-demo', visible: boolean }; demos that do not simply ignore it).
  useEffect(() => {
    if (running && loaded) frame.current?.contentWindow?.postMessage({ type: 'docs-demo', visible: inView }, window.location.origin);
  }, [inView, running, loaded]);

  const toggleFullscreen = async () => {
    const el = viewport.current;
    if (!el) return;
    try {
      if (document.fullscreenElement === el) await document.exitFullscreen();
      else await el.requestFullscreen();
    } catch {
      setAnnounce('Fullscreen is not available here. Use "Open in a new tab".');
    }
  };

  const onLoad = () => {
    setLoaded(true);
    setAnnounce(`${title} is running. Click inside it to use the keyboard.`);
    // Hand keyboard focus to the demo, so that its own shortcuts work straight away.
    frame.current?.focus();
    try {
      frame.current?.contentWindow?.focus();
    } catch {
      /* cross-origin frames refuse; the iframe itself already has focus */
    }
  };

  return (
    <section
      className={styles.demo}
      aria-labelledby={headingId}
      data-live-demo={id}
      data-state={running ? (loaded ? 'running' : 'loading') : 'idle'}
      style={{ ['--demo-aspect' as string]: aspect, ['--demo-aspect-narrow' as string]: narrowAspect }}
    >
      <header className={styles.header}>
        <div>
          <h3 id={headingId} className={styles.title}>
            Live demo
          </h3>
          <p className={styles.summary}>The project&rsquo;s own browser app, running in a sandboxed frame on this page.</p>
        </div>
        <div className={styles.bar} role="toolbar" aria-label="Demo controls">
          {running ? (
            <Button key="stop" size="sm" icon="close" onClick={stop}>
              Stop demo
            </Button>
          ) : (
            <Button key="run" ref={runButton} size="sm" variant="primary" icon="play" onClick={launch} data-launch-demo={id} data-demo-run>
              Run live demo
            </Button>
          )}
          {canFullscreen && running && (
            <Button size="sm" icon={fullscreen ? 'fullscreen-exit' : 'fullscreen'} onClick={toggleFullscreen} aria-keyshortcuts="F">
              {fullscreen ? 'Exit fullscreen' : 'Fullscreen'}
            </Button>
          )}
          <a className={styles.link} href={src} target="_blank" rel="noopener">
            <Icon name="external" size={16} />
            Open in a new tab
            <span className="sr-only"> (opens the demo on its own page)</span>
          </a>
        </div>
      </header>

      <div className={styles.viewport} ref={viewport}>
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
              <>
                <img className={styles.posterBackdrop} src={poster} alt="" aria-hidden="true" loading="lazy" decoding="async" />
                <picture style={{ display: 'contents' }}>
                  {posterNarrow && <source media="(max-width: 34rem)" srcSet={posterNarrow} />}
                  <img className={styles.posterImage} src={poster} alt={`Screenshot of ${title}`} loading="lazy" decoding="async" />
                </picture>
              </>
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

      <p className={styles.hint}>
        Click inside the demo to use the keyboard; press <kbd>Esc</kbd> to leave fullscreen. Nothing is loaded until you start it.
      </p>
      <span className="sr-only" role="status">
        {announce}
      </span>
    </section>
  );
}
