import type { ReactNode, Ref } from 'react';
import styles from './algo.module.css';

/**
 * The content of a <Stage> that is HTML rather than a canvas. It fills the stage, scrolls inside it, and
 * keeps clear of the toolbar, the floating transport and (on narrow stages) the values box.
 */
export function HtmlStage({
  children,
  hudRows = 3,
  beside,
  testId,
  innerRef,
  label,
}: {
  children: ReactNode;
  /** Number of values in the frame's HUD, so that the content clears it. */
  hudRows?: number;
  /** The content sits beside the values box on wide stages (it only has to clear the toolbar there). */
  beside?: boolean;
  testId?: string;
  innerRef?: Ref<HTMLDivElement>;
  /** Names the scrolling region (it takes focus so that the keyboard can scroll it). */
  label: string;
}) {
  return (
    <div ref={innerRef} className={styles.htmlStage} style={{ ['--hud-rows' as string]: hudRows }} data-testid={testId} data-beside={beside || undefined} role="region" aria-label={label} tabIndex={0}>
      {children}
    </div>
  );
}
