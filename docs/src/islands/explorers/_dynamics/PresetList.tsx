import styles from './shared.module.css';

export interface PresetItem {
  id: string;
  name: string;
  note: string;
}

/** A column of preset buttons with a name and a one-line note; the active one has aria-pressed. */
export function PresetList({ items, active, onPick, label = 'Presets' }: { items: readonly PresetItem[]; active: string | null; onPick: (id: string) => void; label?: string }) {
  return (
    <div className={styles.presets} role="group" aria-label={label}>
      {items.map((p) => (
        <button key={p.id} type="button" className={styles.presetButton} aria-pressed={active === p.id} onClick={() => onPick(p.id)}>
          <span className={styles.presetName}>{p.name}</span>
          <span className={styles.presetNote}>{p.note}</span>
        </button>
      ))}
    </div>
  );
}
