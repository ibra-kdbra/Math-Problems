import { useId, type ReactNode } from 'react';
import styles from './frame.module.css';

export interface ExplorerFrameProps {
  title: string;
  /** One or two sentences under the title. */
  summary?: ReactNode;
  /** Governing formulas, usually <Formula display> elements. */
  formulas?: ReactNode;
  /** The <Stage>. */
  stage: ReactNode;
  /** <Transport>: playback controls kept directly under the stage, so they are visible together with it. */
  transport?: ReactNode;
  /** Legend or caption under the transport. */
  legend?: ReactNode;
  /** <Readouts>, shown next to or under the stage. */
  readouts?: ReactNode;
  /** <Transport>, presets and <ControlGroup>s. */
  controls?: ReactNode;
  /** Method notes, references, keyboard help. */
  footer?: ReactNode;
  /** Buttons at the right of the header. */
  actions?: ReactNode;
}

/**
 * Responsive layout of an explorer: title and summary, formulas, stage, readouts, controls, notes.
 * It lays itself out by its own width (container query), not the window's: one column up to
 * 52rem, then the stage with the readouts on the left and the controls in a column on the right.
 */
export function ExplorerFrame({ title, summary, formulas, stage, transport, legend, readouts, controls, footer, actions }: ExplorerFrameProps) {
  const id = useId();
  return (
    <section className={styles.frame} aria-labelledby={`${id}-title`} data-explorer-frame>
      <header className={styles.header}>
        <div>
          <h3 id={`${id}-title`} className={styles.title}>
            {title}
          </h3>
          {summary && <p className={styles.summary}>{summary}</p>}
        </div>
        {actions && <div className={styles.actions}>{actions}</div>}
      </header>
      {formulas && <div className={styles.formulas}>{formulas}</div>}
      <div className={styles.body}>
        <div className={styles.main}>
          {stage}
          {transport}
          {legend}
          {readouts}
        </div>
        {controls && <div className={styles.side}>{controls}</div>}
      </div>
      {footer && <footer className={styles.footer}>{footer}</footer>}
    </section>
  );
}
