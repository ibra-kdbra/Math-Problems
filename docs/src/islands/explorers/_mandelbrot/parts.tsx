/** Pieces shared by the two Mandelbrot explorers: depth gauge, navigation pad, places and the orbit readout. */
import { Button, Readout, Readouts, type ReadoutProps } from '../../kit';
import type { HistoryState, MandelController, ViewerInfo } from './MandelViewer';
import { RADIUS_MIN, formatCoordinate, formatMagnification, type View } from './mandelbrot';
import styles from './mandel.module.css';

export interface Place {
  id: string;
  name: string;
  note: string;
  view: View;
  iterations: number;
}

/** Places from the projects' READMEs and well-known landmarks of the set. */
export const PLACES: Place[] = [
  { id: 'whole', name: 'The whole set', note: 'Centre −0.75, radius 1.5: the view the Python explorer opens with.', view: { cx: -0.75, cy: 0, r: 1.5 }, iterations: 200 },
  { id: 'seahorse', name: 'Seahorse valley', note: 'Between the main cardioid and the period-2 disc, radius 0.003.', view: { cx: -0.7436, cy: 0.1318, r: 0.003 }, iterations: 800 },
  { id: 'spiral', name: 'Spirals', note: 'The README example: −0.74329 + 0.13125i, radius 0.001, 1500 iterations.', view: { cx: -0.74329, cy: 0.13125, r: 0.001 }, iterations: 1500 },
  { id: 'island', name: 'Period-3 island', note: 'A small copy of the whole set on the real axis, near −1.7549.', view: { cx: -1.7548776662466927, cy: 0, r: 0.012 }, iterations: 500 },
  { id: 'elephant', name: 'Elephant valley', note: 'The cusp of the cardioid at 1/4, between trunks and spirals.', view: { cx: 0.2735, cy: 0.0062, r: 0.012 }, iterations: 600 },
  { id: 'deep', name: 'Deep spiral', note: 'Radius 4×10⁻¹²: float32 alone would show blocks; the reference orbit keeps it sharp.', view: { cx: -0.7436438870371587, cy: 0.13182590420531198, r: 4e-12 }, iterations: 4000 },
  { id: 'misiurewicz', name: 'The point i', note: 'The tip of a dendrite, a pre-periodic point: its branching filaments repeat at every scale, so radius 2×10⁻⁹ needs only a few hundred iterations.', view: { cx: 0, cy: 1, r: 2e-9 }, iterations: 400 },
];

export function Places({ onPick, active }: { onPick: (p: Place) => void; active?: string | null }) {
  return (
    <div className={styles.presets} role="group" aria-label="Places">
      {PLACES.map((p) => (
        <button key={p.id} type="button" className={styles.presetButton} aria-pressed={active === p.id} onClick={() => onPick(p)}>
          <span className={styles.presetName}>{p.name}</span>
          <span className={styles.presetNote}>{p.note}</span>
        </button>
      ))}
    </div>
  );
}

/** Zoom depth from the whole set to the double-precision limit, with the precision regime. */
export function DepthGauge({ info }: { info: ViewerInfo | null }) {
  const depth = info?.depth ?? 0;
  const level = info?.precision ?? 'direct';
  const note =
    level === 'limit'
      ? 'Limit reached: below radius 10⁻¹³ the centre of the view can no longer be placed in double precision.'
      : level === 'perturbation'
        ? 'Past float32: each pixel is the offset from one reference orbit computed in double precision.'
        : 'Plain float32 arithmetic would still be exact enough here.';
  return (
    <div className={styles.gauge} data-testid="depth-gauge" role="group" aria-label="Zoom depth">
      <p className={styles.gaugeTitle}>
        <span>Zoom depth</span>
        <span>{info ? formatMagnification(info.view.r) : '–'}</span>
      </p>
      <div className={styles.gaugeBar} role="meter" aria-label="Zoom depth" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(depth * 100)} aria-valuetext={`${Math.round(depth * 100)} per cent of the way to the precision limit`}>
        <div className={styles.gaugeFill} style={{ inlineSize: `${(depth * 100).toFixed(1)}%` }} />
        <span className={styles.gaugeTick} style={{ insetInlineStart: `${(Math.log(4 / 2e-4) / Math.log(4 / RADIUS_MIN)) * 100}%` }} aria-hidden="true" />
      </div>
      <div className={styles.gaugeScale} aria-hidden="true">
        <span>radius 4</span>
        <span>2×10⁻⁴ float32 ends</span>
        <span>10⁻¹³</span>
      </div>
      <p className={styles.gaugeNote} data-level={level}>
        {note}
      </p>
    </div>
  );
}

export function NavPad({ handle, history }: { handle: React.RefObject<MandelController | null>; history: HistoryState }) {
  const c = () => handle.current;
  return (
    <>
      <div className={styles.viewPad} role="group" aria-label="Move and zoom">
        <Button icon="arrow-left" label="Move left" onClick={() => c()?.pan(-0.25, 0)} />
        <Button icon="arrow-right" label="Move right" onClick={() => c()?.pan(0.25, 0)} />
        <Button icon="arrow-up" label="Move up" onClick={() => c()?.pan(0, 0.25)} />
        <Button icon="arrow-down" label="Move down" onClick={() => c()?.pan(0, -0.25)} />
        <Button icon="zoom-in" label="Zoom in" onClick={() => c()?.zoom(2)} />
        <Button icon="zoom-out" label="Zoom out" onClick={() => c()?.zoom(0.5)} />
        <Button icon="reset" label="First view" onClick={() => c()?.home()} />
        <Button icon="close" label="Clear the orbit" onClick={() => c()?.clearOrbit()} />
      </div>
      <div className={styles.viewPad} role="group" aria-label="History of views" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
        <Button icon="arrow-left" disabled={!history.canBack} onClick={() => c()?.back()}>
          Previous view
        </Button>
        <Button icon="arrow-right" disabled={!history.canForward} onClick={() => c()?.forward()}>
          Next view
        </Button>
      </div>
    </>
  );
}

/** Live values of the view, the clicked point and the render cost. */
export function ViewReadouts({ info, limit }: { info: ViewerInfo | null; limit: number }) {
  if (!info) return null;
  const r = info.view.r;
  const sign = (v: number) => (v < 0 ? '−' : '+');
  const coordinate = (x: number, y: number) => `${formatCoordinate(x, r)} ${sign(y)} ${formatCoordinate(Math.abs(y), r)}i`;
  const o = info.orbitSample;
  const h = info.hoverSample;
  const items: ReadoutProps[] = [
    { label: 'Centre', tex: 'c_0', value: coordinate(info.view.cx, info.view.cy), wide: true },
    { label: 'Radius', value: r < 1e-3 ? r.toExponential(3) : r.toPrecision(4) },
    { label: 'Magnification', value: formatMagnification(r) },
    { label: 'Iteration limit', tex: 'N', value: String(limit) },
    {
      label: 'Clicked point',
      tex: 'c',
      wide: true,
      value: info.orbitPoint ? coordinate(info.orbitPoint[0], info.orbitPoint[1]) : 'Click the picture',
      note: o ? (o.inside ? `Not escaped within ${limit} steps: in the set` : `Escapes at n = ${o.count}, ν = ${o.nu.toFixed(3)}`) : 'The orbit of 0 is drawn on the picture',
    },
    {
      label: 'Julia point',
      tex: 'c_J',
      wide: true,
      value: info.hover ? coordinate(info.hover[0], info.hover[1]) : '–',
      note: h ? (h.inside ? 'In the set: its Julia set is connected' : 'Outside the set: its Julia set is dust') : undefined,
    },
    {
      label: 'Resolution',
      value: info.renderScale >= 0.995 ? 'full' : `${Math.round(info.renderScale * 100)}% while moving`,
      note: `${info.renderMs.toFixed(0)} ms per frame at ${info.width}×${info.height}`,
    },
  ];
  return (
    <Readouts label="Live values">
      {items.map((p) => (
        <Readout key={p.label} {...p} />
      ))}
    </Readouts>
  );
}
