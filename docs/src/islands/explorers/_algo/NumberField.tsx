import { useId, type ReactNode } from 'react';
import styles from './algo.module.css';

/** A labelled text field for the controls panel (minterms, big integers): monospace, a hint and an error line. */
export function NumberField({
  id,
  label,
  value,
  onChange,
  hint,
  error,
  placeholder,
  inputMode = 'numeric',
}: {
  /** Element id (tests and labels refer to it); default: generated. */
  id?: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  hint?: ReactNode;
  error?: string | null;
  placeholder?: string;
  inputMode?: 'numeric' | 'text';
}) {
  const auto = useId();
  const key = id ?? auto;
  return (
    <div className={styles.field}>
      <label className={styles.fieldLabel} htmlFor={key}>
        {label}
      </label>
      <input
        id={key}
        className={styles.input}
        inputMode={inputMode}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={hint ? `${key}-hint` : undefined}
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
      />
      {hint && (
        <p id={`${key}-hint`} className={styles.fieldHint}>
          {hint}
        </p>
      )}
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
