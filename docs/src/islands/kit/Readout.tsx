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
  /** One short line under the value (a regime, a derived number). Keep it under about 8 words. */
  note?: ReactNode;
  /** Kept for older explorers; rows no longer need it. */
  wide?: boolean;
}

/** Text of a readout value: numbers use `decimals` (an en dash when not finite), anything else is shown as given. */
export function formatValue(value: ReactNode | number, decimals = 3): ReactNode {
  return typeof value === 'number' ? (Number.isFinite(value) ? value.toFixed(decimals) : '\u2013') : value;
}

/** One live value: label, tabular number, unit. Use inside <Readouts> (the panel's "Values" section). */
export function Readout({ label, tex, value, decimals = 3, unit, note }: ReadoutProps) {
  return (
    <div className={styles.readout}>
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
          {formatValue(value, decimals)}
        </span>
        {unit && <span className={styles.unit}> {unit}</span>}
      </dd>
      {note && <dd className={styles.note}>{note}</dd>}
    </div>
  );
}

/**
 * The rows of a "Values" list (a description list). Values are not announced as they change (they
 * update several times a second); give the group a `label` and put important state changes in a
 * separate aria-live element. Give the frame's `readouts` prop one <Readouts>.
 */
export function Readouts({ children, label = 'Live values' }: { children: ReactNode; label?: string }) {
  return (
    <section aria-label={label} className={styles.readouts}>
      <dl className={styles.grid}>{children}</dl>
    </section>
  );
}
