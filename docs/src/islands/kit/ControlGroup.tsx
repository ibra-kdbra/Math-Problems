import type { ReactNode } from 'react';
import styles from './controls.module.css';

/** A titled group of related controls (a fieldset, so screen readers announce the group). */
export function ControlGroup({ title, children, columns }: { title: string; children: ReactNode; columns?: 1 | 2 }) {
  return (
    <fieldset className={styles.group} data-columns={columns}>
      <legend className={styles.groupTitle}>{title}</legend>
      <div className={styles.groupBody}>{children}</div>
    </fieldset>
  );
}

/** A row of buttons (presets, actions) that wraps on narrow screens. */
export function ButtonRow({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <div className={styles.buttonRow} role={label ? 'group' : undefined} aria-label={label}>
      {children}
    </div>
  );
}
