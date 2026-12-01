import styles from './algo.module.css';

export interface SegmentOption<T extends string | number> {
  value: T;
  label: string;
  title?: string;
}

/** A row of toggle buttons, one pressed (aria-pressed), for choosing among a few named options. */
export function Segmented<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: readonly SegmentOption<T>[]; onChange: (v: T) => void }) {
  return (
    <div className={styles.segmented} role="group" aria-label={label}>
      {options.map((o) => (
        <button key={String(o.value)} type="button" className={styles.segment} aria-pressed={o.value === value} title={o.title} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** A chart with a caption, in the shared bordered block. */
export function ChartBlock({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className={styles.chartBlock}>
      <p className={styles.chartTitle}>{title}</p>
      {children}
    </div>
  );
}
