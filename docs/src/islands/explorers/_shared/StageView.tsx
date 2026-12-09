import { useContext, useEffect, useState, type KeyboardEventHandler, type ReactNode, type RefObject } from 'react';
import { Icon, useStoredFlag, type IconName } from '../../kit';
import { DockContext } from '../../kit/frameContext';
import { choiceCodec, useShareValue } from '../../kit/share';
import styles from './stageView.module.css';

/** Width of an element in CSS pixels, kept current with a ResizeObserver (`fallback` until measured). */
export function useElementWidth(ref: RefObject<HTMLElement | null>, fallback = 720, active = true): number {
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el || !active) return;
    const measure = () => setWidth(Math.round(el.getBoundingClientRect().width) || fallback);
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    measure();
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ref, active]);
  return width;
}

export interface ViewSwitchItem<T extends string> {
  id: T;
  /** One or two words. */
  label: string;
}

export interface ViewSwitchProps<T extends string> {
  /** Accessible name of the group, for example "View" or "Algorithm". */
  label: string;
  items: readonly ViewSwitchItem<T>[];
  value: T;
  onChange: (id: T) => void;
  /** 'stage' sits on the stage's surface (the floating dock); 'panel' on the frame's surface. Defaults to 'stage' inside the dock. */
  tone?: 'stage' | 'panel';
  /** 'sm' is a small boxed group for a second switch in the frame header, beside a mode switch. */
  size?: 'md' | 'sm';
  className?: string;
}

/** A segmented control (a group of toggle buttons): for the views of a stage, or the modes of an explorer. */
export function ViewSwitch<T extends string>({ label, items, value, onChange, tone, size, className }: ViewSwitchProps<T>) {
  const docked = useContext(DockContext);
  useShareValue<T | null>(label, value, onChange as (v: T | null) => void, choiceCodec(items.map((i) => i.id)), 0);
  const kind = tone ?? (docked ? 'stage' : 'panel');
  return (
    <div className={[styles.switch, className ?? ''].join(' ').trim()} data-tone={kind} data-size={size === 'sm' ? 'sm' : undefined} role="group" aria-label={label}>
      {items.map((item) => (
        <button key={item.id} type="button" aria-pressed={item.id === value} onClick={() => onChange(item.id)}>
          {item.label}
        </button>
      ))}
    </div>
  );
}

/** A live value that is too long for a row (a hash, a key, a ciphertext): label above, the value wrapped below. Use inside <Readouts>. */
export function LongReadout({ label, value, note }: { label: string; value: ReactNode; note?: ReactNode }) {
  return (
    <div className={styles.longReadout}>
      <dt>{label}</dt>
      <dd>
        <span className={styles.longValue} data-testid="readout-value">
          {value}
        </span>
      </dd>
      {note && <dd className={styles.longNote}>{note}</dd>}
    </div>
  );
}

export interface DockToolItem {
  /** Accessible name (also the tooltip). */
  label: string;
  /** Visible short caption; leave out for an icon-only tool. */
  text?: string;
  icon?: IconName;
  onClick: () => void;
  pressed?: boolean;
  disabled?: boolean;
}

/** A row of action buttons for the floating dock over the stage (zoom, fit, reset). */
export function DockTools({ label, items }: { label: string; items: readonly DockToolItem[] }) {
  return (
    <div className={styles.switch} data-tone="stage" role="toolbar" aria-label={label}>
      {items.map((item) => (
        <button key={item.label} type="button" aria-label={item.label} title={item.label} aria-pressed={item.pressed} disabled={item.disabled} onClick={item.onClick}>
          {item.icon && <Icon name={item.icon} size={18} />}
          {item.text && <span>{item.text}</span>}
        </button>
      ))}
    </div>
  );
}

/** The HUD of the frame is shown or hidden by the visitor (one key for every explorer); panes keep clear of it. */
const HUD_KEY = 'mp-explorer-hud-shown';

export interface StagePaneProps {
  /** Accessible name; the pane scrolls by keyboard, so it is a focusable group. */
  label: string;
  children: ReactNode;
  /** Number of values the frame's HUD shows over this pane (0 when it shows none): the content starts below them. */
  hud?: number;
  /** Centre the content horizontally (a diagram that is narrower than the stage). */
  center?: boolean;
  onKeyDown?: KeyboardEventHandler<HTMLDivElement>;
  className?: string;
  /** Marks the pane for tests. */
  testId?: string;
  /** False when no transport floats at the bottom of the stage: the content then runs to the bottom edge. Default true. */
  dock?: boolean;
}

/**
 * An HTML view filling the stage (a table, a diagram, a list): it scrolls inside the stage and keeps its
 * content clear of the HUD and the toolbar at the top and of the floating dock at the bottom.
 */
export function StagePane({ label, children, hud = 0, center, onKeyDown, className, testId, dock = true }: StagePaneProps) {
  const [hudShown] = useStoredFlag(HUD_KEY, true);
  const items = hud > 0 && hudShown ? Math.min(4, hud) : 0;
  return (
    <div
      className={[styles.pane, className ?? ''].join(' ').trim()}
      role="group"
      aria-label={label}
      tabIndex={0}
      data-hud={items || undefined}
      data-center={center || undefined}
      data-nodock={dock ? undefined : ''}
      data-testid={testId}
      onKeyDown={onKeyDown}
    >
      <div className={styles.paneBody}>{children}</div>
    </div>
  );
}
