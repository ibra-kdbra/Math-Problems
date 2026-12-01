import type { ReactNode } from 'react';
import { Formula } from './Formula';
import styles from './readout.module.css';

export interface ReadoutProps {
  label: string;
  /** Optional TeX symbol shown after the label. */
  tex?: string;
  /** The value; strings are shown as given, numbers are formatted with `decimals`. */
  value: ReactNode | number;
  decimals?: number;
  unit?: string;
  /** Small text under the value (for example a regime or a formula). */
  note?: ReactNode;
  /** Wider cell (spans two columns). */
  wide?: boolean;
}

/** One live value: label, tabular number, unit. Use inside <Readouts>. */
export function Readout({ label, tex, value, decimals = 3, unit, note, wide }: ReadoutProps) {
  const text = typeof value === 'number' ? (Number.isFinite(value) ? value.toFixed(decimals) : '–') : value;
  return (
    <div className={styles.readout} data-wide={wide || undefined}>
      <dt>
        {label}
        {tex && (
          <>
            {' '}
            <Formula tex={tex} />
          </>
        )}
      </dt>
      <dd>
        <span className={styles.value} data-testid="readout-value">
          {text}
        </span>
        {unit && <span className={styles.unit}> {unit}</span>}
        {note && <span className={styles.note}>{note}</span>}
      </dd>
    </div>
  );
}

/**
 * Grid of <Readout>s (a description list). Values are not announced as they change (they update
 * several times a second); give the group a `label` and put important state changes in a separate
 * aria-live element.
 */
export function Readouts({ children, label = 'Live values' }: { children: ReactNode; label?: string }) {
  return (
    <section aria-label={label} className={styles.readouts}>
      <dl className={styles.grid}>{children}</dl>
    </section>
  );
}
