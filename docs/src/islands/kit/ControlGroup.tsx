import type { ReactNode } from 'react';
import { PanelSection } from './PanelSection';
import styles from './controls.module.css';

/**
 * A titled group of related controls. Kept for explorers written before the workbench frame: it is a
 * <PanelSection> that stays open and cannot be folded. New code uses <PanelSection> directly, with
 * advanced groups closed by default.
 */
export function ControlGroup({ title, children, defaultOpen = true, collapsible = false }: { title: string; children: ReactNode; /** Kept for older callers; ignored. */ columns?: 1 | 2; defaultOpen?: boolean; collapsible?: boolean }) {
  return (
    <PanelSection title={title} defaultOpen={defaultOpen} collapsible={collapsible}>
      {children}
    </PanelSection>
  );
}

/** A row of buttons (presets, actions) that wraps on narrow screens. */
export function ButtonRow({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <div className={styles.buttonRow} role={label ? 'group' : undefined} aria-label={label}>
      {children}
    </div>
  );
}
