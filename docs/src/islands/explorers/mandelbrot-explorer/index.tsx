/**
 * Mandelbrot set explorer: the navigation, history and palettes of Mandelbrot/Mandelbrot-set-explorer
 * (escape counts, smooth counts, the random and preset palettes of palette.py) on the GPU, with the
 * orbit of a clicked point and the Julia set of the point under the pointer.
 */
import { useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Button, ButtonRow, ControlGroup, ExplorerFrame, Formula, Select, Slider, Toggle, useSampler, type ExplorerMeta, type ExplorerProps } from '../../kit';
import { MODE } from '../_mandelbrot/MandelGL';
import { MandelFallback } from '../_mandelbrot/MandelFallback';
import { MandelViewer, type DragMode, type HistoryState, type MandelController } from '../_mandelbrot/MandelViewer';
import { DepthGauge, NavPad, PLACES, Places, ViewReadouts, type Place } from '../_mandelbrot/parts';
import { HOME, PRESET_NAMES, paletteColour, presetPalette, randomPalette } from '../_mandelbrot/mandelbrot';
import styles from '../_mandelbrot/mandel.module.css';

export const meta: ExplorerMeta = {
  title: 'Mandelbrot set explorer',
  summary:
    'Zoom into the Mandelbrot set with smooth escape-time colouring and the explorer’s random and preset palettes. Click a point to draw its orbit; the Julia set of the point under the pointer appears in the corner.',
  aspect: '4 / 3',
};

type PaletteChoice = 'random' | (typeof PRESET_NAMES)[number];
const PALETTE_ORDER: PaletteChoice[] = ['random', ...PRESET_NAMES];
const DRAG_OPTIONS: { value: DragMode; label: string }[] = [
  { value: 'pan', label: 'Move the view' },
  { value: 'box', label: 'Zoom to a box' },
];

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

  const palette = useMemo(() => (paletteName === 'random' ? randomPalette(seed) : presetPalette(paletteName)), [paletteName, seed]);
  const info = useSampler(() => handle.current?.info() ?? null, { hz: 8 });
  const mode = smooth ? MODE.paletteSmooth : MODE.paletteBands;

  const pick = (p: Place) => {
    setPlace(p.id);
    setLimit(p.iterations);
    handle.current?.goTo(p.view, true);
  };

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

  const equations = String.raw`\begin{aligned} z_0 &= 0, \qquad z_{n+1} = z_n^{2} + c \\ x' &= x^2 - y^2 + \operatorname{Re}c \\ y' &= 2xy + \operatorname{Im}c \end{aligned}`;
  const derived = [
    String.raw`n(c) = \min\{\,n : |z_n| > 2\,\}`,
    String.raw`\nu = n - \log_2 \ln |z_n|\quad(\text{kept going to } |z_n| > 256)`,
    String.raw`\text{cardioid: } q\,(q + x - \tfrac14) \le \tfrac14 y^2,\ \ q=(x-\tfrac14)^2+y^2`,
  ];
  const o = info?.orbitSample;
  const live = o
    ? o.inside
      ? String.raw`\text{clicked } c:\ |z_n| \le 2\ \text{for all } n \le ${limit}\ \Rightarrow\ c \in M`
      : String.raw`\text{clicked } c:\ n = ${o.count},\ \ \nu = ${o.nu.toFixed(3)}`
    : String.raw`\text{click a point to see its escape count}`;

  return (
    <ExplorerFrame
      title={meta.title}
      summary={meta.summary}
      formulas={
        <>
          <div className={styles.formulaStack}>
            <p className={styles.formulaCaption}>Iteration and colouring</p>
            <Formula tex={equations} display />
            {derived.map((t) => (
              <Formula key={t} tex={t} />
            ))}
          </div>
          <div className={styles.formulaStack}>
            <p className={styles.formulaCaption}>At the clicked point</p>
            <Formula tex={live} display />
          </div>
        </>
      }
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
          onKey={onKey}
          onHistory={setHistory}
        />
      }
      legend={
        <div className={styles.gauge} role="group" aria-label="Palette">
          <p className={styles.gaugeTitle}>
            <span>Palette: {paletteName === 'random' ? `random (seed ${seed})` : paletteName}</span>
            <span>one cycle = 256 steps</span>
          </p>
          <div className={styles.strip} style={{ backgroundImage: gradientCss(palette) }} role="img" aria-label={`Colours of one cycle of the ${paletteName} palette, from step 1 to step 256`} />
        </div>
      }
      readouts={
        <>
          <DepthGauge info={info} />
          <ViewReadouts info={info} limit={limit} />
        </>
      }
      controls={
        <>
          <ControlGroup title="Places">
            <Places onPick={pick} active={place} />
          </ControlGroup>
          <ControlGroup title="Navigation">
            <NavPad handle={handle} history={history} />
            <Select label="Drag action" value={dragMode} options={DRAG_OPTIONS} onChange={setDragMode} hint="Hold Shift while dragging for the other action." />
          </ControlGroup>
          <ControlGroup title="Iterations">
            <Slider label="Iteration limit" tex="N" value={limit} onChange={(v) => setLimit(Math.round(v))} min={10} max={20000} step={1} log decimals={0} hint="Deeper views need more steps. Keys [ and ] halve and double it." />
          </ControlGroup>
          <ControlGroup title="Colours">
            <Select
              label="Palette"
              value={paletteName}
              options={PALETTE_ORDER.map((n) => ({ value: n, label: n === 'random' ? 'Random (cosine waves)' : n[0]!.toUpperCase() + n.slice(1) }))}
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
            <Toggle label="Smooth colours" checked={smooth} onChange={setSmooth} hint="Off shows the bands of whole escape counts." />
          </ControlGroup>
          <ControlGroup title="Overlays">
            <Toggle label="Orbit of the clicked point" checked={orbit} onChange={setOrbit} />
            <Toggle label="Julia set mini view" checked={julia} onChange={setJulia} />
          </ControlGroup>
        </>
      }
      footer={
        <>
          <p>
            The picture is computed on the graphics card. At shallow zoom each pixel iterates <Formula tex={String.raw`z \mapsto z^2 + c`} /> directly in float32. Below a radius of about 2×10⁻⁴ that no longer
            resolves neighbouring pixels, so one orbit <Formula tex={String.raw`Z_n`} /> is computed in double precision for the centre of the view and every pixel iterates only its offset{' '}
            <Formula tex={String.raw`\delta_{n+1} = 2 Z_n \delta_n + \delta_n^2 + \delta c`} />, restarting from <Formula tex={String.raw`z`} /> when the offset overtakes the reference. The explorer stops at radius 10⁻¹³, the same limit as the Python program.
          </p>
          <p>
            Drag to move, scroll or pinch to zoom, double-click to zoom in (Shift to zoom out), click for an orbit. With the picture focused: <kbd>←</kbd> <kbd>→</kbd> <kbd>↑</kbd> <kbd>↓</kbd> move, <kbd>+</kbd> <kbd>-</kbd> zoom,{' '}
            <kbd>Backspace</kbd> or <kbd>Alt</kbd>+<kbd>←</kbd> previous view, <kbd>Alt</kbd>+<kbd>→</kbd> next view, <kbd>Home</kbd> first view, <kbd>[</kbd> <kbd>]</kbd> iterations, <kbd>C</kbd> next palette, <kbd>P</kbd> new random palette, <kbd>M</kbd>{' '}
            smooth or bands, <kbd>F</kbd> fullscreen.
          </p>
        </>
      }
    />
  );
}

export function Fallback() {
  return <MandelFallback label="The Mandelbrot set: a cardioid with a disc to its left and a chain of smaller bulbs, coloured by escape time" />;
}

