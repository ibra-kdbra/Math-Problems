import type { ReactNode } from 'react';
import styles from './readout.module.css';

export interface LegendItem {
  label: ReactNode;
  /** Any CSS colour, usually `var(--domain-1)` so it follows the theme. */
  color: string;
  shape?: 'line' | 'dot' | 'square' | 'dashed';
}

/** Key to the colours and marks drawn in a stage. Never rely on colour alone: labels are required. */
export function Legend({ items, label = 'Legend' }: { items: readonly LegendItem[]; label?: string }) {
  return (
    <ul className={styles.legend} aria-label={label}>
      {items.map((item, i) => (
        <li key={i}>
          <span className={styles.swatch} data-shape={item.shape ?? 'line'} style={{ ['--swatch' as string]: item.color }} aria-hidden="true" />
          <span>{item.label}</span>
        </li>
      ))}
    </ul>
  );
}
