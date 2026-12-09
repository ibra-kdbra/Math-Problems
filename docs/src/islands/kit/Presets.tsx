import { useId } from 'react';
import { choiceCodec, useShareValue } from './share';
import styles from './panel.module.css';

export interface PresetItem<T extends string = string> {
  id: T;
  /** One to three words. */
  label: string;
  /** One short sentence, shown under the chips while this preset is selected. */
  hint?: string;
}

export interface PresetsProps<T extends string = string> {
  items: readonly PresetItem<T>[];
  /** The selected preset, or null once the visitor has changed a parameter by hand. */
  value: T | null;
  onChange: (id: T) => void;
  label?: string;
}

/** Preset chips (toggle buttons) for the top of the panel; the selected one explains itself in a line. */
export function Presets<T extends string = string>({ items, value, onChange, label = 'Presets' }: PresetsProps<T>) {
  const id = useId();
  useShareValue<T | null>(label, value, onChange as (v: T | null) => void, choiceCodec(items.map((i) => i.id)), 1);
  const current = items.find((i) => i.id === value);
  return (
    <div className={styles.presets}>
      <div className={styles.chips} role="group" aria-label={label} aria-describedby={current?.hint ? `${id}-hint` : undefined}>
        {items.map((item) => (
          <button key={item.id} type="button" className={styles.chip} aria-pressed={item.id === value} onClick={() => onChange(item.id)}>
            {item.label}
          </button>
        ))}
      </div>
      {current?.hint && (
        <p id={`${id}-hint`} className={styles.presetHint}>
          {current.hint}
        </p>
      )}
    </div>
  );
}
