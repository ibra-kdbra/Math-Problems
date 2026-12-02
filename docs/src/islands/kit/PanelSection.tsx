import { useId, useState, type ReactNode } from 'react';
import { Icon } from './Icon';
import styles from './panel.module.css';

export interface PanelSectionProps {
  /** Short heading (one to three words): "Parameters", "Advanced", "View". */
  title: string;
  /** Open on first render (default true). Essential controls open, advanced ones closed. */
  defaultOpen?: boolean;
  /** Let the visitor fold the section (default true). false gives a plain heading. */
  collapsible?: boolean;
  /** Short text shown at the right of the heading while the section is closed, e.g. the current value. */
  summary?: ReactNode;
  children: ReactNode;
}

/**
 * A group of controls in the panel of an <ExplorerFrame>: a heading that folds the group, separated
 * from its neighbours by spacing and a hairline (never a box). Closed sections keep their children
 * mounted but hidden, so state and canvases inside are not lost.
 */
export function PanelSection({ title, defaultOpen = true, collapsible = true, summary, children }: PanelSectionProps) {
  const id = useId();
  const [open, setOpen] = useState(defaultOpen);
  const shown = !collapsible || open;
  return (
    <section className={styles.section} aria-labelledby={`${id}-title`} data-open={shown || undefined}>
      <h4 className={styles.sectionHeading} id={`${id}-title`}>
        {collapsible ? (
          <button type="button" className={styles.sectionToggle} aria-expanded={open} aria-controls={`${id}-body`} onClick={() => setOpen((v) => !v)}>
            <span>{title}</span>
            {!open && summary && <span className={styles.sectionSummary}>{summary}</span>}
            <Icon name="chevron" size={16} className={styles.sectionChevron} />
          </button>
        ) : (
          <span className={styles.sectionPlain}>{title}</span>
        )}
      </h4>
      <div id={`${id}-body`} className={styles.sectionBody} hidden={!shown}>
        {children}
      </div>
    </section>
  );
}
