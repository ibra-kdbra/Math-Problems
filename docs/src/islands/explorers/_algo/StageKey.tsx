import type { ReactNode } from 'react';
import { ramp } from './ramp';
import styles from './algo.module.css';

export interface KeyItem {
  label: ReactNode;
  /** Any CSS colour; `var(--domain-1)` follows the theme. */
  color: string;
  /** How the mark is drawn on the stage. */
  mark?: 'line' | 'dashed' | 'dot' | 'ring' | 'cross' | 'square' | 'ramp';
  /** Dots and crosses that sit on a heat map are drawn light with a dark outline; this draws the key the same way. */
  outline?: boolean;
}

const INK = 'rgba(8, 10, 16, 0.85)';

function Mark({ color, mark = 'line', outline }: Pick<KeyItem, 'color' | 'mark' | 'outline'>) {
  return (
    <svg className={styles.keyMark} width="18" height="14" viewBox="0 0 18 14" aria-hidden="true">
      {mark === 'line' && <line x1="1" y1="7" x2="17" y2="7" stroke={color} strokeWidth="3" strokeLinecap="round" />}
      {mark === 'dashed' && <line x1="1" y1="7" x2="17" y2="7" stroke={color} strokeWidth="2.5" strokeDasharray="4 3" />}
      {mark === 'dot' && <circle cx="9" cy="7" r={outline ? 4.5 : 4} fill={color} stroke={outline ? INK : 'none'} strokeWidth="1.5" />}
      {mark === 'square' && <rect x="4" y="2" width="10" height="10" rx="2" fill={color} stroke={outline ? INK : 'none'} strokeWidth="1.5" />}
      {mark === 'ramp' && (
        <>
          <defs>
            <linearGradient id="algo-key-ramp" x1="0" x2="1" y1="0" y2="0">
              {[0.1, 0.4, 0.7, 1].map((t) => {
                const [r, g, b] = ramp(t);
                return <stop key={t} offset={(t - 0.1) / 0.9} stopColor={`rgb(${r | 0} ${g | 0} ${b | 0})`} />;
              })}
            </linearGradient>
          </defs>
          <rect x="1" y="3" width="16" height="8" rx="2" fill="url(#algo-key-ramp)" />
        </>
      )}
      {mark === 'ring' && (
        <>
          {outline && <circle cx="9" cy="7" r="5.5" fill="none" stroke="rgba(255,255,255,0.95)" strokeWidth="3.5" />}
          <circle cx="9" cy="7" r="5.5" fill="none" stroke={color} strokeWidth="2" />
        </>
      )}
      {mark === 'cross' && (
        <>
          {outline && <path d="M3 7h12M9 1v12" stroke={INK} strokeWidth="4" strokeLinecap="round" />}
          <path d="M3 7h12M9 1v12" stroke={color} strokeWidth="2" strokeLinecap="round" />
        </>
      )}
    </svg>
  );
}

/** The key under a stage: marks that look like the ones on the stage (light marks keep a dark outline), then a short label. */
export function StageKey({ items, label = 'Stage key' }: { items: readonly KeyItem[]; label?: string }) {
  return (
    <ul className={styles.key} aria-label={label}>
      {items.map((item, i) => (
        <li key={i}>
          <Mark color={item.color} mark={item.mark} outline={item.outline} />
          <span>{item.label}</span>
        </li>
      ))}
    </ul>
  );
}
