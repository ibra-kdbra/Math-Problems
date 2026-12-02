import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Button } from './Button';
import { DockContext, FrameContext, type FrameContextValue } from './frameContext';
import { useStoredFlag } from './hooks/useStoredFlag';
import { Icon } from './Icon';
import { PanelSection } from './PanelSection';
import { formatValue } from './Readout';
import styles from './frame.module.css';
import panelStyles from './panel.module.css';

/** One value in the heads-up display over the stage. */
export interface HudItem {
  label: string;
  /** Numbers are formatted with `decimals`; anything else is shown as given. */
  value: ReactNode | number;
  decimals?: number;
  unit?: string;
}

/** One line of the "Keys" list: `keys: ['←', '→']`, `action: 'Rotate'`. */
export interface KeyHint {
  keys: string | readonly string[];
  action: string;
}

export interface ExplorerFrameProps {
  /** Short name of the explorer. */
  title: string;
  /** One sentence of at most 25 words, under the title. */
  summary?: ReactNode;
  /** Buttons or tabs at the right of the header (for example a mode switch). */
  actions?: ReactNode;
  /** The <Stage>: the hero of the frame. */
  stage: ReactNode;
  /** <Transport>: floats over the bottom of the stage. */
  transport?: ReactNode;
  /** Two to four key values, drawn over the top left of the stage (the visitor can hide them). */
  hud?: readonly HudItem[];
  /**
   * The panel's controls: a <Presets> first, then <PanelSection>s (essential ones open, advanced ones
   * closed). The frame appends "Values", "Model", "About this model" and "Keys" after them.
   */
  controls?: ReactNode;
  /** More live values than the HUD holds: one <Readouts>, shown as the panel's "Values" section. */
  readouts?: ReactNode;
  /** The model in more detail (formulas, derived numbers): the panel's "Model" section, closed by default. */
  model?: ReactNode;
  /** The governing formula as a slim strip under the stage (one or two <Formula>s, inline or display). */
  formulas?: ReactNode;
  /** Colour key, in a line under the stage. */
  legend?: ReactNode;
  /** "About this model": at most three sentences, in a closed disclosure at the end of the panel. */
  about?: ReactNode;
  /** The "Keys" list at the end of the panel (closed by default). */
  keys?: readonly KeyHint[];
  /** Older name of `about`: notes under the explorer now appear in the panel's "About this model". Write at most three sentences. */
  footer?: ReactNode;
  /** Heading of the panel (default "Controls"); also the name of the button that opens it on narrow frames. */
  panelTitle?: string;
}

/** The panel is open by default and the choice is remembered for every explorer on the site. */
const PANEL_KEY = 'mp-explorer-panel-open';
const HUD_KEY = 'mp-explorer-hud-shown';
/** Frame width (rem) from which the panel docks beside the stage; keep in sync with frame.module.css. */
const DOCK_REM = 44;

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function focusables(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => !el.closest('[inert], [hidden]') && el.getClientRects().length > 0);
}

/**
 * The workbench layout of an explorer. The stage is the hero. By frame width (a container query, so it
 * also works in a narrow column):
 *
 * - wide: the controls panel is docked at the right, as tall as the stage and scrolling on its own;
 *   it folds into a slim rail with a "Show controls" button, and the choice is remembered;
 * - narrow: the panel is a bottom sheet over the lower part of the stage, opened by a "Controls" button.
 *
 * On every size the full-screen button of the stage (or F) turns the frame into a viewport-filling
 * workbench: Esc or the close button leaves it, focus stays inside and returns to the button, and the
 * page behind does not scroll. The transport floats over the stage's bottom edge and `hud` over its
 * top left corner; formulas are a slim strip below; everything else lives in the panel.
 */
export function ExplorerFrame({ title, summary, actions, stage, transport, hud, controls, readouts, model, formulas, legend, about, keys, footer, panelTitle = 'Controls' }: ExplorerFrameProps) {
  const id = useId();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const frameRef = useRef<HTMLElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const sheetButtonRef = useRef<HTMLButtonElement | null>(null);
  const sheetCloseRef = useRef<HTMLButtonElement | null>(null);
  const sheetWasOpen = useRef(false);
  const [panelOpen, setPanelOpen] = useStoredFlag(PANEL_KEY, true);
  const [hudShown, setHudShown] = useStoredFlag(HUD_KEY, true);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [workbench, setWorkbench] = useState(false);
  const [docked, setDocked] = useState(true);
  const [reserved, setReserved] = useState<number | null>(null);

  const hasPanel = Boolean(controls || readouts || model || about || footer || keys?.length);
  const items = hud?.slice(0, 4);

  // Which presentation the container is in, for focus and accessibility (the CSS decides the layout itself).
  useLayoutEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const measure = () => {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      setDocked(el.clientWidth >= DOCK_REM * rem);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const toggleWorkbench = useCallback((opener?: HTMLElement | null) => {
    setWorkbench((on) => {
      if (!on) {
        openerRef.current = opener ?? (document.activeElement as HTMLElement | null);
        // The frame leaves the flow while it is full screen: keep its space so the page does not jump.
        setReserved(rootRef.current?.offsetHeight ?? null);
      }
      return !on;
    });
  }, []);
  const context = useMemo<FrameContextValue>(() => ({ workbench, toggleWorkbench }), [workbench, toggleWorkbench]);

  // Full-screen workbench: lock the page's scroll, move focus in, give it back on exit.
  useEffect(() => {
    if (!workbench) return;
    const html = document.documentElement;
    const previous = html.style.overflow;
    html.style.overflow = 'hidden';
    closeRef.current?.focus();
    const opener = openerRef.current;
    return () => {
      html.style.overflow = previous;
      setReserved(null);
      if (opener?.isConnected) opener.focus();
    };
  }, [workbench]);

  // Opening the sheet moves focus into it; closing it gives focus back to the "Controls" button.
  useEffect(() => {
    if (sheetOpen) sheetCloseRef.current?.focus();
    else if (sheetWasOpen.current) sheetButtonRef.current?.focus();
    sheetWasOpen.current = sheetOpen;
  }, [sheetOpen]);

  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.defaultPrevented) return;
    if (e.key === 'Escape' && !docked && sheetOpen) {
      e.preventDefault();
      setSheetOpen(false);
      return;
    }
    if (!workbench) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      setWorkbench(false);
    } else if (e.key === 'Tab' && frameRef.current) {
      const list = focusables(frameRef.current);
      if (list.length === 0) return;
      const first = list[0]!;
      const last = list[list.length - 1]!;
      const active = document.activeElement;
      if (e.shiftKey && (active === first || !frameRef.current.contains(active))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || !frameRef.current.contains(active))) {
        e.preventDefault();
        first.focus();
      }
    }
  };

  // The sheet closes when the frame becomes wide enough to dock the panel.
  useEffect(() => {
    if (docked) setSheetOpen(false);
  }, [docked]);

  const panelId = `${id}-panel`;
  const panelHidden = docked ? !panelOpen : !sheetOpen;
  const aboutBody = about ?? footer;

  return (
    <div ref={rootRef} className={styles.root} style={reserved ? { blockSize: reserved } : undefined}>
      <FrameContext.Provider value={context}>
        <section
          ref={frameRef}
          className={styles.frame}
          aria-labelledby={workbench ? undefined : `${id}-title`}
          aria-label={workbench ? title : undefined}
          role={workbench ? 'dialog' : undefined}
          aria-modal={workbench || undefined}
          data-explorer-frame
          data-workbench={workbench || undefined}
          onKeyDown={onKeyDown}
        >
          <header className={styles.header}>
            <div className={styles.heading}>
              <h3 id={`${id}-title`} className={styles.title}>
                {title}
              </h3>
              {summary && <p className={styles.summary}>{summary}</p>}
            </div>
            <div className={styles.actions}>
              {actions}
              {workbench && (
                <Button ref={closeRef} size="sm" icon="close" onClick={() => setWorkbench(false)}>
                  Close
                </Button>
              )}
            </div>
          </header>

          <div className={styles.workbench} data-has-panel={hasPanel || undefined} data-panel={panelOpen ? 'open' : 'closed'} data-sheet={sheetOpen ? 'open' : 'closed'}>
            <div className={styles.pane}>
              {stage}
              {items && items.length > 0 && (
                <div className={styles.hud} data-hidden={!hudShown || undefined} role="group" aria-label="Live values">
                  {hudShown ? (
                    <>
                      <div className={styles.hudHead}>
                        <span className={styles.hudTitle}>Values</span>
                        <button type="button" className={styles.hudButton} aria-label="Hide live values" title="Hide live values" onClick={() => setHudShown(false)}>
                          <Icon name="eye-off" size={16} />
                        </button>
                      </div>
                      <dl className={styles.hudList}>
                        {items.map((item) => (
                          <div key={item.label} className={styles.hudItem}>
                            <dt>{item.label}</dt>
                            <dd>
                              <span data-testid="readout-value">{formatValue(item.value, item.decimals ?? 2)}</span>
                              {item.unit && <span className={styles.hudUnit}> {item.unit}</span>}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    </>
                  ) : (
                    <button type="button" className={styles.hudChip} onClick={() => setHudShown(true)}>
                      <Icon name="eye" size={16} />
                      <span>Show values</span>
                    </button>
                  )}
                </div>
              )}
              {(transport || (hasPanel && !docked)) && (
                <div className={styles.dock}>
                  <div className={styles.dockBar}>
                    <DockContext.Provider value>{transport}</DockContext.Provider>
                    {hasPanel && !docked && (
                      <button ref={sheetButtonRef} type="button" className={styles.sheetButton} aria-expanded={sheetOpen} aria-controls={panelId} onClick={() => setSheetOpen((v) => !v)}>
                        <Icon name="sliders" size={18} />
                        <span>{panelTitle}</span>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            {hasPanel && (
              <div className={styles.panelCell}>
                <div id={panelId} className={styles.panel} role="group" aria-label={panelTitle} data-collapsed={(docked && !panelOpen) || undefined} data-open={(!docked && sheetOpen) || undefined}>
                  <div className={styles.panelHead}>
                    <h4 className={styles.panelTitle}>{panelTitle}</h4>
                    <Button
                      ref={sheetCloseRef}
                      size="sm"
                      variant="ghost"
                      icon={docked ? 'chevron-right' : 'close'}
                      label={docked ? `Hide ${panelTitle.toLowerCase()}` : `Close ${panelTitle.toLowerCase()}`}
                      onClick={() => (docked ? setPanelOpen(false) : setSheetOpen(false))}
                      aria-expanded={docked ? true : undefined}
                      aria-controls={docked ? panelId : undefined}
                      inert={panelHidden}
                    />
                  </div>
                  <div className={styles.panelBody} inert={panelHidden} tabIndex={-1}>
                    {controls}
                    {readouts && <PanelSection title="Values">{readouts}</PanelSection>}
                    {model && (
                      <PanelSection title="Model" defaultOpen={false}>
                        {model}
                      </PanelSection>
                    )}
                    {aboutBody && (
                      <PanelSection title="About this model" defaultOpen={false}>
                        {aboutBody}
                      </PanelSection>
                    )}
                    {keys && keys.length > 0 && (
                      <PanelSection title="Keys" defaultOpen={false}>
                        <dl className={panelStyles.keys}>
                          {keys.map((k, n) => (
                            <div key={`${n}-${k.action}`} className={panelStyles.keyRow}>
                              <dt>
                                {(Array.isArray(k.keys) ? k.keys : [k.keys]).map((key) => (
                                  <kbd key={key}>{key}</kbd>
                                ))}
                              </dt>
                              <dd>{k.action}</dd>
                            </div>
                          ))}
                        </dl>
                      </PanelSection>
                    )}
                  </div>
                  {docked && !panelOpen && (
                    <button type="button" className={styles.rail} aria-expanded={false} aria-controls={panelId} onClick={() => setPanelOpen(true)}>
                      <Icon name="sliders" size={20} />
                      <span className={styles.railText}>Show {panelTitle.toLowerCase()}</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {(legend || formulas) && (
            <div className={styles.caption}>
              {legend && <div className={styles.legend}>{legend}</div>}
              {formulas && (
                <div className={styles.formulas} role="group" aria-label="Governing formula" tabIndex={0}>
                  {formulas}
                </div>
              )}
            </div>
          )}
        </section>
      </FrameContext.Provider>
    </div>
  );
}
