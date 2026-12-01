import { useId, type ReactNode } from 'react';
import styles from './frame.module.css';

/**
 * What the page shows before an explorer has loaded (and without JavaScript): the title and summary,
 * a stage of the right shape holding the explorer's own static picture, and a note. It is rendered
 * on the server, so search engines and Pagefind see the text.
 */
export function ExplorerSkeleton({
  title,
  summary,
  aspect = '4 / 3',
  state = 'loading',
  children,
}: {
  title: string;
  summary: string;
  aspect?: string;
  state?: 'loading' | 'failed';
  children?: ReactNode;
}) {
  const id = useId();
  return (
    <section className={styles.frame} aria-labelledby={`${id}-title`} aria-busy={state === 'loading'} data-explorer-skeleton>
      <header className={styles.header}>
        <div>
          <h3 id={`${id}-title`} className={styles.title}>
            {title}
          </h3>
          <p className={styles.summary}>{summary}</p>
        </div>
      </header>
      <div className={styles.skeletonStage} style={{ aspectRatio: aspect }}>
        {children}
        <p className={styles.skeletonNote} role={state === 'failed' ? 'alert' : 'status'}>
          {state === 'failed' ? 'The interactive explorer could not be loaded. Reload the page to try again.' : <span className={styles.loadingText}>Loading the interactive explorer…</span>}
          <span className={styles.noScriptText}>This explorer needs JavaScript.</span>
        </p>
      </div>
    </section>
  );
}
