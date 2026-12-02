/** Pieces shared by the two Mandelbrot explorers: places, HUD values, depth gauge, navigation pad and the live values. */
import { Button, Readout, Readouts, type HudItem, type PresetItem, type ReadoutProps } from '../../kit';
import type { HistoryState, MandelController, ViewerInfo } from './MandelViewer';
import { RADIUS_MIN, formatCoordinate, formatMagnification, type View } from './mandelbrot';
import styles from './mandel.module.css';

export interface Place {
  id: string;
  name: string;
  /** One short sentence for the chip's hint. */
  note: string;
  view: View;
  iterations: number;
}

/** Places from the projects' READMEs and well-known landmarks of the set. */
export const PLACES: Place[] = [
  { id: 'whole', name: 'The whole set', note: 'Centre −0.75, radius 1.5, as the Python explorer opens.', view: { cx: -0.75, cy: 0, r: 1.5 }, iterations: 200 },
  { id: 'seahorse', name: 'Seahorse valley', note: 'Between the main cardioid and the period-2 disc.', view: { cx: -0.7436, cy: 0.1318, r: 0.003 }, iterations: 800 },
  { id: 'spiral', name: 'Spirals', note: 'The README example, radius 0.001, 1500 iterations.', view: { cx: -0.74329, cy: 0.13125, r: 0.001 }, iterations: 1500 },
  { id: 'island', name: 'Period-3 island', note: 'A small copy of the set on the real axis.', view: { cx: -1.7548776662466927, cy: 0, r: 0.012 }, iterations: 500 },
  { id: 'elephant', name: 'Elephant valley', note: 'The cusp of the cardioid at 1/4.', view: { cx: 0.2735, cy: 0.0062, r: 0.012 }, iterations: 600 },
  { id: 'deep', name: 'Deep spiral', note: 'Radius 4×10⁻¹²: sharp only thanks to the reference orbit.', view: { cx: -0.7436438870371587, cy: 0.13182590420531198, r: 4e-12 }, iterations: 4000 },
  { id: 'misiurewicz', name: 'The point i', note: 'A dendrite tip whose filaments repeat at every scale.', view: { cx: 0, cy: 1, r: 2e-9 }, iterations: 400 },
];

export const PLACE_ITEMS: PresetItem[] = PLACES.map((p) => ({ id: p.id, label: p.name, hint: p.note }));

/** Whether the view in `info` is (still) the view of a place: the preset chip stays pressed until the visitor moves away. */
export function atPlace(info: ViewerInfo | null, view: View): boolean {
  if (!info) return true;
  const v = info.view;
  return Math.abs(v.cx - view.cx) < view.r * 0.02 && Math.abs(v.cy - view.cy) < view.r * 0.02 && Math.abs(Math.log(v.r / view.r)) < 0.02;
}

const radiusText = (r: number) => (r < 1e-3 ? r.toExponential(3) : r.toPrecision(4));

/** Zoom, radius and precision: the values of the view that stay over the stage. */
export function viewHud(info: ViewerInfo | null, home: View): HudItem[] {
  const r = info?.view.r ?? home.r;
  const level = info?.precision ?? 'direct';
  return [
    { label: 'Zoom', value: formatMagnification(r, home.r) },
    { label: 'Radius', value: radiusText(r) },
    { label: 'Precision', value: level === 'limit' ? 'Limit reached' : level === 'perturbation' ? 'Deep zoom' : 'Float32' },
  ];
}

/** Zoom depth from the whole set to the double-precision limit, with the precision regime. */
export function DepthGauge({ info }: { info: ViewerInfo | null }) {
  const depth = info?.depth ?? 0;
  const level = info?.precision ?? 'direct';
  const note =
    level === 'limit'
      ? 'Limit reached: the centre can no longer be placed in double precision.'
      : level === 'perturbation'
        ? 'Past float32: pixels are offsets from one reference orbit.'
        : 'Float32 is still exact enough here.';
  return (
    <div className={styles.gauge} data-testid="depth-gauge" role="group" aria-label="Zoom depth">
      <p className={styles.gaugeTitle}>
        <span>Zoom depth</span>
        <span>{info ? formatMagnification(info.view.r) : '–'}</span>
      </p>
      <div
        className={styles.gaugeBar}
        data-level={level}
        role="meter"
        aria-label="Zoom depth"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(depth * 100)}
        aria-valuetext={`${Math.round(depth * 100)} per cent of the way to the precision limit`}
      >
        <div className={styles.gaugeFill} style={{ inlineSize: `${(depth * 100).toFixed(1)}%` }} />
        <span className={styles.gaugeTick} style={{ insetInlineStart: `${(Math.log(4 / 2e-4) / Math.log(4 / RADIUS_MIN)) * 100}%` }} aria-hidden="true" />
      </div>
      <div className={styles.gaugeScale} aria-hidden="true">
        <span>radius 4</span>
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
      <div className={`${styles.viewPad} ${styles.viewPadWide}`} role="group" aria-label="History of views">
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

/** Live values of the view that the HUD does not hold: the centre, the clicked and the Julia point, the render cost. */
export function ViewReadouts({ info, limit }: { info: ViewerInfo | null; limit: number }) {
  if (!info) return null;
  const r = info.view.r;
  const sign = (v: number) => (v < 0 ? '−' : '+');
  const coordinate = (x: number, y: number) => `${formatCoordinate(x, r)} ${sign(y)} ${formatCoordinate(Math.abs(y), r)}i`;
  const o = info.orbitSample;
  const h = info.hoverSample;
  const items: ReadoutProps[] = [
    { label: 'Centre', tex: 'c_0', value: coordinate(info.view.cx, info.view.cy) },
    {
      label: 'Clicked point',
      tex: 'c',
      value: info.orbitPoint ? coordinate(info.orbitPoint[0], info.orbitPoint[1]) : 'Click the picture',
      note: o ? (o.inside ? `Not escaped within ${limit} steps: in the set` : `Escapes at n = ${o.count}, ν = ${o.nu.toFixed(3)}`) : undefined,
    },
    {
      label: 'Julia point',
      tex: 'c_J',
      value: info.hover ? coordinate(info.hover[0], info.hover[1]) : '–',
      note: h ? (h.inside ? 'In the set: connected Julia set' : 'Outside the set: Julia dust') : undefined,
    },
    {
      label: 'Resolution',
      value: info.renderScale >= 0.995 ? 'full' : `${Math.round(info.renderScale * 100)}% while moving`,
      note: `${info.renderMs.toFixed(0)} ms per frame at ${info.width}×${info.height}`,
    },
  ];
  return (
    <Readouts label="More values">
      {items.map((p) => (
        <Readout key={p.label} {...p} />
      ))}
    </Readouts>
  );
}
