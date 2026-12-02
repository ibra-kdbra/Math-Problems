import { useId } from 'react';
import type { Rgb } from './life';
import styles from './life.module.css';

export type ClickMode = 'add' | 'subtract' | 'zero';

const LETTERS = 'ABCDEFGH';
export const STEP = 0.2;

export const formatValue = (v: number): string => `${v < -0.0499 ? '−' : v > 0.0499 ? '+' : ''}${Math.abs(v) < 0.05 ? '0.0' : Math.abs(v).toFixed(1)}`;

/** The attraction matrix as a grid of buttons: row type feels column type; click to change. */
export function MatrixEditor({
  matrix,
  types,
  colors,
  mode,
  onEdit,
  caption = 'Attraction matrix: the row type is attracted to (positive) or repelled by (negative) the column type',
  help = 'The row type feels the column type: positive attracts, negative repels.',
}: {
  matrix: ArrayLike<number>;
  types: number;
  colors: Rgb[];
  mode: ClickMode;
  /** Called with the cell and the new value. */
  onEdit: (row: number, col: number, value: number) => void;
  caption?: string;
  help?: string;
}) {
  const id = useId();
  const next = (v: number, how: ClickMode) => {
    if (how === 'zero') return 0;
    const r = Math.round((v + (how === 'add' ? STEP : -STEP)) * 10) / 10;
    return Math.max(-1, Math.min(1, r));
  };
  const swatch = (i: number) => {
    const c = colors[i] ?? [1, 1, 1];
    return `rgb(${Math.round(c[0] * 255)} ${Math.round(c[1] * 255)} ${Math.round(c[2] * 255)})`;
  };
  return (
    <div className={styles.matrixWrap}>
      <div className={styles.matrixScroll}>
        <table className={styles.matrix} aria-describedby={`${id}-help`} style={{ ['--n' as string]: types }}>
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr>
              <td className={styles.corner} />
              {Array.from({ length: types }, (_, j) => (
                <th key={j} scope="col" className={styles.head}>
                  <span className={styles.dot} style={{ background: swatch(j) }} aria-hidden="true" />
                  {LETTERS[j]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: types }, (_, i) => (
              <tr key={i}>
                <th scope="row" className={styles.head}>
                  <span className={styles.dot} style={{ background: swatch(i) }} aria-hidden="true" />
                  {LETTERS[i]}
                </th>
                {Array.from({ length: types }, (_, j) => {
                  const v = matrix[i * types + j] ?? 0;
                  const mag = Math.min(1, Math.abs(v));
                  const tint = v >= 0 ? 'var(--domain-1)' : 'var(--domain-2)';
                  return (
                    <td key={j} className={styles.cellTd}>
                      <button
                        type="button"
                        className={styles.cell}
                        style={{ background: `color-mix(in srgb, ${tint} ${Math.round(mag * 45)}%, var(--color-surface))` }}
                        aria-label={`Type ${LETTERS[i]} and type ${LETTERS[j]}: ${formatValue(v)}, ${v > 0.049 ? 'attracted' : v < -0.049 ? 'repelled' : 'neutral'}`}
                        data-row={i}
                        data-col={j}
                        onClick={(e) => onEdit(i, j, next(v, e.shiftKey ? 'subtract' : e.altKey ? 'zero' : mode))}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          onEdit(i, j, next(v, 'subtract'));
                        }}
                        onAuxClick={(e) => {
                          if (e.button === 1) {
                            e.preventDefault();
                            onEdit(i, j, 0);
                          }
                        }}
                      >
                        {formatValue(v)}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p id={`${id}-help`} className={styles.matrixHelp}>
        {help}
      </p>
    </div>
  );
}
