import { choiceCodec, useShareValue } from '../../kit/share';
import styles from './segmented.module.css';

export interface SegmentedProps<T extends string> {
  /** Accessible name of the group. */
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
  /** Hide the visible caption (it stays the accessible name). */
  hideLabel?: boolean;
}

/** A compact segmented control: one option is pressed. Buttons, so keyboard and touch work as usual. */
export function Segmented<T extends string>({ label, value, options, onChange, hideLabel }: SegmentedProps<T>) {
  useShareValue<T | null>(label, value, onChange as (v: T | null) => void, choiceCodec(options.map((o) => o.value)), 0);
  return (
    <div className={styles.wrap}>
      {!hideLabel && <span className={styles.caption}>{label}</span>}
      <div className={styles.group} role="group" aria-label={label}>
        {options.map((o) => (
          <button key={o.value} type="button" className={styles.segment} aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}
