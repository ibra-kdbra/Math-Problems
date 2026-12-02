import { useId, type CSSProperties, type ReactNode } from 'react';
import styles from './frame.module.css';

/**
 * What the page shows before an explorer has loaded (and without JavaScript): the same frame as the
 * real explorer (header, a stage of the same shape holding the explorer's own static picture, the
 * panel's place beside it), so nothing moves when the explorer arrives. It is rendered on the server,
 * so search engines and Pagefind see the text. Whatever the aspect, it is never wider than its column.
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
    <div className={styles.root}>
      <section className={styles.frame} aria-labelledby={`${id}-title`} aria-busy={state === 'loading'} data-explorer-skeleton>
        <header className={styles.header}>
          <div className={styles.heading}>
            <h3 id={`${id}-title`} className={styles.title}>
              {title}
            </h3>
            <p className={styles.summary}>{summary}</p>
          </div>
        </header>
        <div className={styles.workbench} data-has-panel data-panel="open" data-skeleton>
          <div className={styles.pane}>
            <div className={styles.skeletonStage} style={{ '--sk-aspect': aspect } as CSSProperties}>
              {children}
              <p className={styles.skeletonNote} role={state === 'failed' ? 'alert' : 'status'}>
                {state === 'failed' ? 'The interactive explorer could not be loaded. Reload the page to try again.' : <span className={styles.loadingText}>Loading the interactive explorer…</span>}
                <span className={styles.noScriptText}>This explorer needs JavaScript.</span>
              </p>
            </div>
          </div>
          <div className={styles.panelCell} data-skeleton aria-hidden="true">
            <div className={styles.skeletonPanel}>
              <span className={styles.skeletonBar} style={{ inlineSize: '40%' }} />
              <span className={styles.skeletonBar} style={{ inlineSize: '90%' }} />
              <span className={styles.skeletonBar} style={{ inlineSize: '75%' }} />
              <span className={styles.skeletonBar} style={{ inlineSize: '85%' }} />
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
