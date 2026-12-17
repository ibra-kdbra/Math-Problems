/**
 * The one island that hosts every explorer. The page renders it with `client:visible`; it loads the
 * explorer chunk for `id` through import.meta.glob (a separate chunk per explorer, found
 * automatically) and swaps it in for the server-rendered placeholder passed as children.
 */
import { Component, useEffect, useMemo, useState, type ComponentType, type ErrorInfo, type ReactNode } from 'react';
import { ExplorerSkeleton } from './kit/ExplorerSkeleton';
import { ShareProvider, type ShareInfo } from './kit/share';
import type { ExplorerModule, ExplorerProps } from './kit/types';

const loaders = import.meta.glob<ExplorerModule>('./explorers/*/index.tsx');

interface Props {
  id: string;
  title: string;
  summary: string;
  aspect?: string;
  /** Path of the page that presents the explorer (the project page); shared links point there. */
  page: string;
  /** Element id on that page that links scroll to. */
  anchor?: string;
  /** Settings to open with, in share-link form ("presets=periodic&rayleigh-number=100.5"); the address wins. */
  initial?: string;
  /** Server-rendered stand-in (the explorer's `Fallback`), shown until the explorer has loaded. */
  children?: ReactNode;
}

class Boundary extends Component<{ children: ReactNode; fallback: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.warn('Explorer crashed', error, info.componentStack);
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

export default function ExplorerHost({ id, title, summary, aspect, page, anchor, initial, children }: Props) {
  const [Explorer, setExplorer] = useState<ComponentType<ExplorerProps> | null>(null);
  const [failed, setFailed] = useState(false);
  // Settings from the address or `initial` that no control took (exposed for tests and authors).
  const [unused, setUnused] = useState<string | null>(null);

  useEffect(() => {
    const load = loaders[`./explorers/${id}/index.tsx`];
    if (!load) {
      setFailed(true);
      return;
    }
    let cancelled = false;
    load().then(
      (mod) => !cancelled && setExplorer(() => mod.default),
      () => !cancelled && setFailed(true),
    );
    return () => {
      cancelled = true;
    };
  }, [id]);

  // Built in the browser only (the explorer itself only renders there).
  const share = useMemo<ShareInfo | null>(() => {
    if (!Explorer) return null;
    const origin = window.location.origin;
    const pageUrl = new URL(page, origin);
    if (anchor) pageUrl.hash = anchor;
    const embed = new URL(`${import.meta.env.BASE_URL.replace(/\/?$/, '/')}embed/${id}/`, origin);
    return { id, title, page: pageUrl.href, embed: embed.href, initial };
  }, [Explorer, id, title, page, anchor, initial]);

  const placeholder = (
    <ExplorerSkeleton title={title} summary={summary} aspect={aspect} state={failed ? 'failed' : 'loading'}>
      {children}
    </ExplorerSkeleton>
  );
  return (
    <div data-explorer={id} data-state={Explorer ? 'ready' : failed ? 'failed' : 'loading'} data-share-unused={unused ?? undefined}>
      {Explorer ? (
        <Boundary fallback={placeholder}>
          <ShareProvider
            info={share!}
            onSettled={(keys) => {
              if (keys.length) console.warn(`Explorer ${id}: no control took the setting(s) ${keys.join(', ')}`);
              setUnused(keys.join(','));
            }}
          >
            <Explorer id={id} />
          </ShareProvider>
        </Boundary>
      ) : (
        placeholder
      )}
    </div>
  );
}
