/**
 * The one island that hosts every explorer. The page renders it with `client:visible`; it loads the
 * explorer chunk for `id` through import.meta.glob (a separate chunk per explorer, found
 * automatically) and swaps it in for the server-rendered placeholder passed as children.
 */
import { Component, useEffect, useState, type ComponentType, type ErrorInfo, type ReactNode } from 'react';
import { ExplorerSkeleton } from './kit/ExplorerSkeleton';
import type { ExplorerModule, ExplorerProps } from './kit/types';

const loaders = import.meta.glob<ExplorerModule>('./explorers/*/index.tsx');

interface Props {
  id: string;
  title: string;
  summary: string;
  aspect?: string;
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

export default function ExplorerHost({ id, title, summary, aspect, children }: Props) {
  const [Explorer, setExplorer] = useState<ComponentType<ExplorerProps> | null>(null);
  const [failed, setFailed] = useState(false);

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

  const placeholder = (
    <ExplorerSkeleton title={title} summary={summary} aspect={aspect} state={failed ? 'failed' : 'loading'}>
      {children}
    </ExplorerSkeleton>
  );
  return (
    <div data-explorer={id} data-state={Explorer ? 'ready' : failed ? 'failed' : 'loading'}>
      {Explorer ? (
        <Boundary fallback={placeholder}>
          <Explorer id={id} />
        </Boundary>
      ) : (
        placeholder
      )}
    </div>
  );
}
