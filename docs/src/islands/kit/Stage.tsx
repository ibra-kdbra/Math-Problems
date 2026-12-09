import { useCallback, useEffect, useId, useRef, useState, type RefObject, type ReactNode } from 'react';
import { Button } from './Button';
import { useFrame } from './frameContext';
import { useShare } from './share';
import { SharePopover } from './SharePopover';
import styles from './stage.module.css';

export interface StageProps {
  /** Accessible name of the whole figure, for example "Lorenz attractor, three-dimensional view". */
  label: string;
  /** Reserved shape as `width / height` (CSS aspect-ratio), so nothing shifts when it loads. */
  aspect?: string;
  /** Shape used below 30rem of width (phones); defaults to `aspect`. */
  narrowAspect?: string;
  /** Upper bound for the height on tall screens (CSS length). */
  maxHeight?: string;
  /** The drawing surface: a <canvas> or <svg> filling the stage (width and height 100%). */
  children: ReactNode;
  /** Extra buttons for the toolbar (shown after the built-in ones). */
  toolbar?: ReactNode;
  /** Content drawn over the surface, for example a hint or a status chip. */
  overlay?: ReactNode;
  /**
   * What a finger does on the stage. 'scroll' (default): a vertical swipe scrolls the page, horizontal drags and
   * two-finger gestures reach the explorer, and everything reaches it in the full-screen workbench. 'capture':
   * the stage always takes every touch (use only when the picture is a drawing surface, and say so in the hint).
   */
  touch?: 'scroll' | 'capture';
  /** Hide the full-screen / snapshot buttons. */
  fullscreen?: boolean;
  snapshot?: boolean;
  /** File name (without extension) of the PNG snapshot. */
  snapshotName?: string;
  /** Override what the snapshot captures; default: the first <canvas> or <svg> in the stage. */
  getSnapshot?: () => HTMLCanvasElement | null;
  className?: string;
  /** Receives the stage element (for useAnimationLoop's `target`, or measuring). */
  containerRef?: RefObject<HTMLDivElement | null>;
}

/** Copies the computed paint properties onto an SVG clone so that it renders alone in an <img>. */
function inlineSvgStyles(source: SVGElement, clone: SVGElement) {
  const props = ['fill', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-opacity', 'stroke-dasharray', 'opacity', 'font-family', 'font-size', 'font-weight', 'text-anchor', 'dominant-baseline'];
  const cs = getComputedStyle(source);
  clone.setAttribute('style', props.map((p) => `${p}:${cs.getPropertyValue(p)}`).join(';'));
  const a = source.children;
  const b = clone.children;
  for (let i = 0; i < a.length; i++) if (a[i] instanceof SVGElement && b[i] instanceof SVGElement) inlineSvgStyles(a[i] as SVGElement, b[i] as SVGElement);
}

async function snapshotOf(stage: HTMLElement, override?: () => HTMLCanvasElement | null): Promise<Blob | null> {
  const canvasSource = override?.() ?? stage.querySelector('canvas');
  const svg = canvasSource ? null : stage.querySelector('svg[data-stage-surface], svg:not([aria-hidden="true"])');
  const rect = (canvasSource ?? svg)?.getBoundingClientRect();
  if (!rect || (!canvasSource && !svg)) return null;
  const scale = Math.min(window.devicePixelRatio || 1, 2);
  const out = document.createElement('canvas');
  out.width = Math.round(rect.width * scale);
  out.height = Math.round(rect.height * scale);
  const ctx = out.getContext('2d');
  if (!ctx) return null;
  // Opaque background in the stage's own colour, so the PNG looks like the screen in either theme.
  ctx.fillStyle = getComputedStyle(stage).backgroundColor || '#000';
  ctx.fillRect(0, 0, out.width, out.height);
  if (canvasSource) {
    ctx.drawImage(canvasSource, 0, 0, out.width, out.height);
  } else if (svg) {
    const clone = svg.cloneNode(true) as SVGSVGElement;
    inlineSvgStyles(svg as SVGElement, clone);
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('width', String(rect.width));
    clone.setAttribute('height', String(rect.height));
    const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(clone)], { type: 'image/svg+xml' }));
    try {
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('svg snapshot failed'));
        img.src = url;
      });
      ctx.drawImage(img, 0, 0, out.width, out.height);
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  return new Promise((resolve) => out.toBlob(resolve, 'image/png'));
}

/**
 * The drawing area of an explorer: a figure with a reserved aspect ratio (no layout shift), a
 * full-screen button and a PNG snapshot button. Put a canvas or SVG inside and size it to 100%.
 * Inside an <ExplorerFrame> the full-screen button (and F) open the whole workbench, stage and controls
 * panel together; on its own the stage uses the Fullscreen API. The snapshot is composited on the
 * stage's background colour so it looks the same in light and dark themes.
 */
export function Stage({
  label,
  aspect = '4 / 3',
  narrowAspect,
  maxHeight,
  children,
  toolbar,
  overlay,
  touch = 'scroll',
  fullscreen = true,
  snapshot = true,
  snapshotName = 'explorer',
  getSnapshot,
  className,
  containerRef,
}: StageProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const id = useId();
  const frame = useFrame();
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [canFullscreen, setCanFullscreen] = useState(false);
  const [status, setStatus] = useState('');
  const share = useShare();
  const [sharing, setSharing] = useState(false);
  const shareButton = useRef<HTMLButtonElement | null>(null);
  const closeShare = useCallback(() => setSharing(false), []);

  useEffect(() => {
    setCanFullscreen(Boolean(document.fullscreenEnabled));
    const onChange = () => setIsFullscreen(document.fullscreenElement === ref.current);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  const toggleFullscreen = useCallback(async (opener?: HTMLElement | null) => {
    // Inside an <ExplorerFrame> the stage goes full screen together with the controls panel.
    if (frame) {
      frame.toggleWorkbench(opener ?? (document.activeElement as HTMLElement | null));
      return;
    }
    const el = ref.current;
    if (!el) return;
    try {
      if (document.fullscreenElement === el) await document.exitFullscreen();
      else await el.requestFullscreen();
    } catch {
      setStatus('Fullscreen is not available here.');
    }
  }, [frame]);

  const takeSnapshot = useCallback(async () => {
    const el = ref.current;
    if (!el) return;
    try {
      const blob = await snapshotOf(el, getSnapshot);
      if (!blob) throw new Error('empty');
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${snapshotName}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      setStatus(`Saved ${snapshotName}.png`);
    } catch {
      setStatus('The snapshot could not be created.');
    }
  }, [getSnapshot, snapshotName]);

  const on = frame ? frame.workbench : isFullscreen;
  return (
    <div
      ref={(el) => {
        ref.current = el;
        if (containerRef) containerRef.current = el;
      }}
      className={[styles.stage, className ?? ''].join(' ').trim()}
      role="group"
      aria-label={label}
      aria-describedby={`${id}-status`}
      data-fullscreen={isFullscreen || undefined}
      data-framed={frame ? '' : undefined}
      data-workbench={frame?.workbench ? '' : undefined}
      onKeyDown={(e) => {
        const target = e.target as HTMLElement;
        if (e.key.toLowerCase() === 'f' && !e.ctrlKey && !e.metaKey && !e.altKey && !/^(INPUT|SELECT|TEXTAREA)$/.test(target.tagName)) {
          e.preventDefault();
          void toggleFullscreen();
        }
      }}
      style={{ ['--stage-aspect' as string]: aspect, ['--stage-aspect-narrow' as string]: narrowAspect ?? aspect, ['--stage-max-height' as string]: maxHeight ?? '78vh' }}
    >
      <div className={styles.surface} data-touch={touch}>
        {children}
      </div>
      {overlay && <div className={styles.overlay}>{overlay}</div>}
      <div className={styles.toolbar} role="toolbar" aria-label={`${label}: tools`}>
        {toolbar}
        {share && (
          <Button
            ref={shareButton}
            size="sm"
            variant="ghost"
            icon="link"
            label="Share this view"
            aria-expanded={sharing}
            aria-haspopup="dialog"
            onClick={() => setSharing((open) => !open)}
            data-share-button
          />
        )}
        {snapshot && <Button size="sm" variant="ghost" icon="camera" label="Save a PNG snapshot" onClick={takeSnapshot} />}
        {fullscreen && (frame || canFullscreen) && (
          <Button
            size="sm"
            variant="ghost"
            icon={on ? 'fullscreen-exit' : 'fullscreen'}
            label={on ? 'Exit full screen' : 'Full screen'}
            onClick={(e) => void toggleFullscreen(e.currentTarget)}
            aria-keyshortcuts="F"
          />
        )}
      </div>
      {share && sharing && <SharePopover share={share} opener={shareButton.current} onClose={closeShare} />}
      <span id={`${id}-status`} className="sr-only" role="status">
        {status}
      </span>
    </div>
  );
}
