import { useId, type ReactNode } from 'react';
import styles from './shared.module.css';

export interface TextFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** Several lines (a textarea). */
  rows?: number;
  hint?: ReactNode;
  /** Message shown under the field; marks the field invalid. */
  error?: string | null;
  placeholder?: string;
  name?: string;
}

/** Labelled monospace text field (or textarea) with a hint and an error line, in the kit's style. */
export function TextField({ label, value, onChange, rows, hint, error, placeholder, name }: TextFieldProps) {
  const id = useId();
  const describedBy = [hint ? `${id}-hint` : '', error ? `${id}-error` : ''].filter(Boolean).join(' ') || undefined;
  const common = {
    id,
    name,
    value,
    placeholder,
    spellCheck: false,
    autoComplete: 'off',
    autoCapitalize: 'off',
    className: styles.textInput,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': describedBy,
  } as const;
  return (
    <div className={styles.textField}>
      <label htmlFor={id} className={styles.textLabel}>
        {label}
      </label>
      {rows ? (
        <textarea {...common} rows={rows} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <input {...common} type="text" onChange={(e) => onChange(e.target.value)} />
      )}
      {hint && (
        <p id={`${id}-hint`} className={styles.textHint}>
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className={styles.textError} role="status">
          {error}
        </p>
      )}
    </div>
  );
}
