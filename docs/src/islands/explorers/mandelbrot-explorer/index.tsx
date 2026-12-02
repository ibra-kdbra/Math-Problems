/**
 * Mandelbrot set explorer: the navigation, history and palettes of Mandelbrot/Mandelbrot-set-explorer
 * (escape counts, smooth counts, the random and preset palettes of palette.py) on the GPU, with the
 * orbit of a clicked point and the Julia set of the point under the pointer.
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Button, ButtonRow, ExplorerFrame, Formula, PanelSection, Presets, Select, Slider, Toggle, useSampler, type ExplorerMeta, type ExplorerProps } from '../../kit';
import { MODE } from '../_mandelbrot/MandelGL';
import { MandelFallback } from '../_mandelbrot/MandelFallback';
import { MandelViewer, type DragMode, type HistoryState, type MandelController } from '../_mandelbrot/MandelViewer';
import { DepthGauge, NavPad, PLACES, PLACE_ITEMS, ViewReadouts, atPlace, viewHud, type Place } from '../_mandelbrot/parts';
import { HOME, PRESET_NAMES, paletteColour, presetPalette, randomPalette } from '../_mandelbrot/mandelbrot';
import styles from '../_mandelbrot/mandel.module.css';

export const meta: ExplorerMeta = {
  title: 'Mandelbrot set explorer',
  summary: 'Zoom into the Mandelbrot set with smooth escape-time colours. Click a point to draw its orbit; the panel shows the Julia set under the pointer.',
  aspect: '4 / 3',
};

type PaletteChoice = 'random' | (typeof PRESET_NAMES)[number];
const PALETTE_ORDER: PaletteChoice[] = ['random', ...PRESET_NAMES];
const DRAG_OPTIONS: { value: DragMode; label: string }[] = [
  { value: 'pan', label: 'Move the view' },
  { value: 'box', label: 'Zoom to a box' },
];
const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);

function gradientCss(palette: Uint8Array): string {
  const stops: string[] = [];
  for (let i = 0; i <= 16; i++) {
    const [r, g, b] = paletteColour(palette, 1 + (i / 16) * 255, true);
    stops.push(`rgb(${r} ${g} ${b}) ${((i / 16) * 100).toFixed(1)}%`);
  }
  return `linear-gradient(90deg, ${stops.join(', ')})`;
}

export default function MandelbrotExplorer(_props: ExplorerProps) {
  const handle = useRef<MandelController | null>(null);
  const [paletteName, setPaletteName] = useState<PaletteChoice>('sunset');
  const [seed, setSeed] = useState(1);
  const [smooth, setSmooth] = useState(true);
  const [limit, setLimit] = useState(800);
  const [dragMode, setDragMode] = useState<DragMode>('pan');
  const [orbit, setOrbit] = useState(true);
  const [julia, setJulia] = useState(true);
  const [history, setHistory] = useState<HistoryState>({ canBack: false, canForward: false, index: 0, length: 1 });
  const [place, setPlace] = useState<string | null>('seahorse');
  const pickedAt = useRef(0);
  const [juliaHost, setJuliaHost] = useState<HTMLElement | null>(null);

  const palette = useMemo(() => (paletteName === 'random' ? randomPalette(seed) : presetPalette(paletteName)), [paletteName, seed]);
  const info = useSampler(() => handle.current?.info() ?? null, { hz: 8 });
  const mode = smooth ? MODE.paletteSmooth : MODE.paletteBands;

  const pick = (p: Place) => {
    setPlace(p.id);
    pickedAt.current = performance.now();
    setLimit(p.iterations);
    handle.current?.goTo(p.view, true);
  };

  // The chip of a place stays pressed until the visitor moves away from it.
  const placeView = PLACES.find((p) => p.id === place)?.view;
  useEffect(() => {
    if (placeView && info && !info.animating && performance.now() - pickedAt.current > 1500 && !atPlace(info, placeView)) setPlace(null);
  }, [info, placeView]);

  const onKey = (e: KeyboardEvent<HTMLCanvasElement>): boolean => {
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    switch (e.key) {
      case '[':
        setLimit((n) => Math.max(10, Math.round(n / 2)));
        return true;
      case ']':
        setLimit((n) => Math.min(20000, n * 2));
        return true;
      case 'c':
        setPaletteName((p) => PALETTE_ORDER[(PALETTE_ORDER.indexOf(p) + 1) % PALETTE_ORDER.length]!);
        return true;
      case 'p':
        setPaletteName('random');
        setSeed((s) => s + 1);
        return true;
      case 'm':
        setSmooth((s) => !s);
        return true;
      default:
        return false;
    }
  };

  const equation = String.raw`z_0 = 0,\qquad z_{n+1} = z_n^{2} + c`;
  const derived = [
    String.raw`x' = x^2 - y^2 + \operatorname{Re}c,\qquad y' = 2xy + \operatorname{Im}c`,
    String.raw`n(c) = \min\{\,n : |z_n| > 2\,\}`,
    String.raw`\nu = n - \log_2 \ln |z_n|\quad(\text{kept going to } |z_n| > 256)`,
    String.raw`\text{cardioid: } q\,(q + x - \tfrac14) \le \tfrac14 y^2,\ \ q=(x-\tfrac14)^2+y^2`,
  ];
  const o = info?.orbitSample;
  const live = o
    ? o.inside
      ? String.raw`|z_n| \le 2\ \text{for all } n \le ${limit}\ \Rightarrow\ c \in M`
      : String.raw`n = ${o.count},\ \ \nu = ${o.nu.toFixed(3)}`
    : null;
  const paletteLabel = paletteName === 'random' ? `random, seed ${seed}` : paletteName;

  return (
    <ExplorerFrame
      title={meta.title}
      summary={meta.summary}
      stage={
        <MandelViewer
          handle={handle}
          label="Mandelbrot set, escape-time colouring"
          snapshotName="mandelbrot-explorer"
          home={HOME}
          initial={PLACES[1]!.view}
          mode={mode}
          palette={palette}
          maxIter={limit}
          dragMode={dragMode}
          showOrbit={orbit}
          showJulia={julia}
          juliaHost={juliaHost}
          onKey={onKey}
          onHistory={setHistory}
        />
      }
      hud={viewHud(info, HOME)}
      formulas={<Formula tex={equation} />}
      legend={
        <div className={styles.legendStrip} role="group" aria-label="Palette">
          <span>Palette: {paletteLabel}</span>
          <div className={styles.strip} style={{ backgroundImage: gradientCss(palette) }} role="img" aria-label={`Colours of one cycle of the ${paletteName} palette, from step 1 to step 256`} />
          <span>one cycle = 256 steps</span>
        </div>
      }
      controls={
        <>
          <Presets
            label="Places"
            items={PLACE_ITEMS}
            value={place}
            onChange={(id) => pick(PLACES.find((p) => p.id === id)!)}
          />
          {julia && (
            <PanelSection title="Julia set" summary="Follows the pointer">
              <div ref={setJuliaHost} />
            </PanelSection>
          )}
          <PanelSection title="Parameters" defaultOpen={false} summary={`N = ${limit}, ${paletteName === 'random' ? 'random' : cap(paletteName)}`}>
            <Slider label="Iteration limit" tex="N" value={limit} onChange={(v) => setLimit(Math.round(v))} min={10} max={20000} step={1} log decimals={0} hint="Deeper views need more steps." />
            <Select
              label="Palette"
              value={paletteName}
              options={PALETTE_ORDER.map((n) => ({ value: n, label: n === 'random' ? 'Random (cosine waves)' : cap(n) }))}
              onChange={(v) => setPaletteName(v)}
            />
            <ButtonRow>
              <Button
                icon="shuffle"
                onClick={() => {
                  setPaletteName('random');
                  setSeed((s) => s + 1);
                }}
              >
                New random palette
              </Button>
            </ButtonRow>
            <Toggle label="Smooth colours" checked={smooth} onChange={setSmooth} />
          </PanelSection>
          <PanelSection title="Navigation" defaultOpen={false} summary={dragMode === 'pan' ? 'Drag moves' : 'Drag zooms to a box'}>
            <NavPad handle={handle} history={history} />
            <Select label="Drag action" value={dragMode} options={DRAG_OPTIONS} onChange={setDragMode} hint="Shift while dragging does the other." />
          </PanelSection>
          <PanelSection title="Overlays" defaultOpen={false} summary={orbit && julia ? 'Orbit, Julia' : orbit ? 'Orbit' : julia ? 'Julia' : 'None'}>
            <Toggle label="Orbit of the clicked point" checked={orbit} onChange={setOrbit} />
            <Toggle label="Julia set mini view" checked={julia} onChange={setJulia} />
          </PanelSection>
        </>
      }
      readouts={
        <>
          <DepthGauge info={info} />
          <ViewReadouts info={info} limit={limit} />
        </>
      }
      model={
        <div className={styles.formulaStack}>
          {derived.map((t) => (
            <Formula key={t} tex={t} />
          ))}
          {live && (
            <>
              <p className={styles.formulaCaption}>At the clicked point</p>
              <Formula tex={live} />
            </>
          )}
        </div>
      }
      about={<p>The picture is computed on the graphics card. Past radius 2×10⁻⁴ each pixel iterates only its offset from one double-precision reference orbit, down to radius 10⁻¹³ as in the Python program. Click a point to draw its orbit; the panel shows the Julia set of the point under the pointer.</p>}
      keys={[
        { keys: 'Drag', action: 'Move the view' },
        { keys: ['Scroll', 'Pinch'], action: 'Zoom' },
        { keys: 'Double-click', action: 'Zoom in (Shift: out)' },
        { keys: ['←', '→', '↑', '↓'], action: 'Move' },
        { keys: ['+', '-'], action: 'Zoom' },
        { keys: ['Backspace', 'Home'], action: 'Previous view, first view' },
        { keys: ['[', ']'], action: 'Halve or double the limit' },
        { keys: ['C', 'P', 'M'], action: 'Palette, random, smooth' },
      ]}
    />
  );
}

export function Fallback() {
  return <MandelFallback label="The Mandelbrot set: a cardioid with a disc to its left and a chain of smaller bulbs, coloured by escape time" />;
}
