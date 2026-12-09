import { useId, type ReactNode } from 'react';
import { Icon } from './Icon';
import { choiceCodec, useShareValue } from './share';
import styles from './controls.module.css';

export interface SelectOption<T extends string | number> {
  value: T;
  label: string;
}

export interface SelectProps<T extends string | number> {
  label: string;
  value: T;
  options: readonly SelectOption<T>[];
  onChange: (value: T) => void;
  hint?: ReactNode;
  disabled?: boolean;
  /** Hide the visible label (it stays the accessible name). */
  hideLabel?: boolean;
}

/** Native select with the site's styling: keyboard, touch and screen readers work as in the browser. */
export function Select<T extends string | number>({ label, value, options, onChange, hint, disabled, hideLabel }: SelectProps<T>) {
  const id = useId();
  useShareValue<T | null>(label, value, onChange as (v: T | null) => void, choiceCodec(options.map((o) => o.value)), 0);
  return (
    <div className={styles.field} data-disabled={disabled || undefined}>
      <label htmlFor={id} className={hideLabel ? 'sr-only' : styles.fieldLabel}>
        {label}
      </label>
      <span className={styles.selectWrap}>
        <select
          id={id}
          className={styles.select}
          value={String(value)}
          disabled={disabled}
          aria-describedby={hint ? `${id}-hint` : undefined}
          onChange={(e) => {
            const picked = options.find((o) => String(o.value) === e.target.value);
            if (picked) onChange(picked.value);
          }}
        >
          {options.map((o) => (
            <option key={String(o.value)} value={String(o.value)}>
              {o.label}
            </option>
          ))}
        </select>
        <Icon name="chevron" size={16} className={styles.selectIcon} />
      </span>
      {hint && (
        <p id={`${id}-hint`} className={styles.hint}>
          {hint}
        </p>
      )}
    </div>
  );
}
