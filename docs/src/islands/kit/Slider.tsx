import { useEffect, useId, useState, type ReactNode } from 'react';
import { Formula } from './Formula';
import { numberCodec, useShareValue } from './share';
import styles from './controls.module.css';

export interface SliderProps {
  /** Plain-text name; the accessible name of both the slider and the number field. */
  label: string;
  /** Optional TeX shown as the visible symbol (for example `\sigma`); `label` is then the caption. */
  tex?: string;
  value: number;
  onChange: (value: number) => void;
  min: number;
  max: number;
  step?: number;
  /** Logarithmic scale: the slider position is proportional to log(value). Needs min > 0. */
  log?: boolean;
  /** Unit text after the number, for example `s`, `px` or `time units`. */
  unit?: string;
  /** Decimals shown in the number field (default: derived from step). */
  decimals?: number;
  /** Shown under the control; also wired as aria-describedby. */
  hint?: ReactNode;
  disabled?: boolean;
  /** Keep the number field read-only (value display only). */
  hideInput?: boolean;
}

function decimalsFor(step: number): number {
  if (!Number.isFinite(step) || step <= 0) return 2;
  const text = step.toString();
  if (text.includes('e-')) return Number(text.split('e-')[1]);
  return text.split('.')[1]?.length ?? 0;
}

/**
 * Labelled slider with a numeric field. Both stay in sync, the field accepts typed values (clamped
 * to the range on commit), arrow keys step the slider, and the filled part of the track follows the
 * value. Works with touch and keyboard; the label is the accessible name of both inputs.
 */
export function Slider({ label, tex, value, onChange, min, max, step = 0.01, log = false, unit, decimals, hint, disabled, hideInput }: SliderProps) {
  const id = useId();
  useShareValue(label, value, onChange, numberCodec(min, max));
  const digits = decimals ?? decimalsFor(step);
  const toPos = (v: number) => (log ? (Math.log(v) - Math.log(min)) / (Math.log(max) - Math.log(min)) : (v - min) / (max - min));
  const fromPos = (p: number) => {
    const raw = log ? Math.exp(Math.log(min) + p * (Math.log(max) - Math.log(min))) : min + p * (max - min);
    // Snap to the step grid, keeping logarithmic values at three significant figures.
    if (log) return Math.min(max, Math.max(min, Number(raw.toPrecision(3))));
    return Math.min(max, Math.max(min, Math.round((raw - min) / step) * step + min));
  };

  const shown = value.toFixed(digits);
  const [draft, setDraft] = useState<string | null>(null);
  useEffect(() => setDraft(null), [value]);

  const commit = (text: string) => {
    const parsed = Number(text.replace(',', '.'));
    if (Number.isFinite(parsed)) onChange(Math.min(max, Math.max(min, parsed)));
    setDraft(null);
  };

  const pos = Math.min(1, Math.max(0, toPos(value)));
  return (
    <div className={styles.field} data-disabled={disabled || undefined}>
      <div className={styles.fieldHead}>
        <label htmlFor={`${id}-range`} className={styles.fieldLabel}>
          {tex && (
            <span className={styles.symbol} aria-hidden="true">
              <Formula tex={tex} />
            </span>
          )}
          <span>{label}</span>
        </label>
        {!hideInput && (
          <span className={styles.numberWrap}>
            <input
              id={`${id}-number`}
              className={styles.number}
              type="text"
              inputMode="decimal"
              aria-label={`${label}, value`}
              value={draft ?? shown}
              disabled={disabled}
              style={{ ['--chars' as string]: Math.max(4, (draft ?? shown).length) }}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={(e) => draft !== null && commit(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commit((e.target as HTMLInputElement).value);
                if (e.key === 'Escape' && draft !== null) {
                  // First Escape only drops the typed text; it must not also close a full-screen workbench.
                  e.preventDefault();
                  setDraft(null);
                }
              }}
            />
            {unit && <span className={styles.unit}>{unit}</span>}
          </span>
        )}
      </div>
      <input
        id={`${id}-range`}
        className={styles.range}
        type="range"
        min={log ? 0 : min}
        max={log ? 1 : max}
        step={log ? 0.001 : step}
        value={log ? pos : value}
        disabled={disabled}
        aria-valuetext={`${shown}${unit ? ` ${unit}` : ''}`}
        aria-describedby={hint ? `${id}-hint` : undefined}
        style={{ ['--fill' as string]: `${(pos * 100).toFixed(2)}%` }}
        onChange={(e) => {
          const raw = Number(e.target.value);
          onChange(log ? fromPos(raw) : Math.min(max, Math.max(min, Number(raw.toFixed(Math.max(digits, 6))))));
        }}
      />
      {hint && (
        <p id={`${id}-hint`} className={styles.hint}>
          {hint}
        </p>
      )}
    </div>
  );
}
