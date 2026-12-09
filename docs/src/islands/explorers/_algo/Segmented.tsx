import type { ReactNode } from 'react';
import { choiceCodec, useShareValue } from '../../kit/share';
import styles from './algo.module.css';

export interface SegmentOption<T extends string | number> {
  value: T;
  label: string;
  title?: string;
}

/** A row of toggle buttons, one pressed (aria-pressed), for choosing among a few named options. */
export function Segmented<T extends string | number>({
  label,
  value,
  options,
  onChange,
  tight,
}: {
  label: string;
  value: T;
  options: readonly SegmentOption<T>[];
  onChange: (v: T) => void;
  /** Narrower buttons, for a switch in the frame's header. */
  tight?: boolean;
}) {
  useShareValue<T | null>(label, value, onChange as (v: T | null) => void, choiceCodec(options.map((o) => o.value)), 0);
  return (
    <div className={styles.segmented} role="group" aria-label={label} data-size={tight ? 'tight' : undefined}>
      {options.map((o) => (
        <button key={String(o.value)} type="button" className={styles.segment} aria-pressed={o.value === value} title={o.title} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** A chart with a caption: flat, for the panel's Values section or a stage view. */
export function ChartBlock({ title, children }: { title: string; children: ReactNode }) {
  return (
    <figure className={styles.figure}>
      <figcaption className={styles.figureTitle}>{title}</figcaption>
      {children}
    </figure>
  );
}
