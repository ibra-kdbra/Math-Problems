/**
 * Mandelbrot colouring explorer: the six colour schemes of Mandelbrot/Mandelbrot-Coloring (bands,
 * smooth, rainbow, fire, ice, grey), computed from the same escape count n and continuous count nu,
 * with supersampling, on the GPU. The panel plots each scheme's colour against nu.
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { ExplorerFrame, Formula, Legend, PanelSection, Presets, Readout, Readouts, Select, Slider, Toggle, useSampler, type ExplorerMeta, type ExplorerProps, type HudItem } from '../../kit';
import { MODE } from '../_mandelbrot/MandelGL';
import { MandelFallback } from '../_mandelbrot/MandelFallback';
import { MandelViewer, type DragMode, type HistoryState, type MandelController } from '../_mandelbrot/MandelViewer';
import { DepthGauge, NavPad, PLACES, PLACE_ITEMS, ViewReadouts, atPlace, type Place } from '../_mandelbrot/parts';
import { HOME_COLOURING, SCHEMES, formatMagnification, presetPalette, shade, type Scheme } from '../_mandelbrot/mandelbrot';
import styles from '../_mandelbrot/mandel.module.css';

export const meta: ExplorerMeta = {
  title: 'Mandelbrot colouring explorer',
  summary: 'Six colour schemes on the same escape counts. Zoom in and see how the continuous count removes the bands.',
  aspect: '4 / 3',
};

const SCHEME_MODE: Record<Scheme, number> = {
  bands: MODE.bands,
  smooth: MODE.smooth,
  rainbow: MODE.rainbow,
  fire: MODE.fire,
  ice: MODE.ice,
  grey: MODE.grey,
};

/** Range of nu over which a scheme repeats once (or once round the hue wheel). */
const SPAN: Record<Scheme, number> = { bands: 360, smooth: 360, rainbow: 45, fire: 64, ice: 64, grey: 32 };
const BLURB: Record<Scheme, string> = {
  bands: 'Hue from the whole count n: visible bands.',
  smooth: 'The same hue from the continuous count ν: no bands.',
  rainbow: 'Hue turns 8° per step of ν: a cycle every 45 steps.',
  fire: 'Period 64: black, red, orange, yellow, white.',
  ice: 'Period 64: navy, blue, cyan, white.',
  grey: 'Black to white and back, period 32.',
};
const SCHEME_LABEL: Record<Scheme, string> = { bands: 'Bands', smooth: 'Smooth', rainbow: 'Rainbow', fire: 'Fire', ice: 'Ice', grey: 'Grey' };
const SAMPLES = [
  { value: 1, label: '1 × 1 (none)' },
  { value: 2, label: '2 × 2' },
  { value: 3, label: '3 × 3' },
];
const DRAG_OPTIONS: { value: DragMode; label: string }[] = [
  { value: 'pan', label: 'Move the view' },
  { value: 'box', label: 'Zoom to a box' },
];

function stripCss(scheme: Scheme): string {
  const span = SPAN[scheme];
  const stops: string[] = [];
  for (let i = 0; i <= 48; i++) {
    const v = (i / 48) * span;
    const [r, g, b] = shade(scheme, Math.floor(v), v, 1e9);
    stops.push(`rgb(${r} ${g} ${b}) ${((i / 48) * 100).toFixed(2)}%`);
  }
  return `linear-gradient(90deg, ${stops.join(', ')})`;
}

/** Red, green and blue of a scheme against nu over one period, as an SVG chart (12 px text at the panel's narrowest). */
function SchemeChart({ scheme }: { scheme: Scheme }) {
  const span = SPAN[scheme];
  const W = 240;
  const H = 150;
  const pad = { l: 30, r: 8, t: 8, b: 40 };
  const n = 180;
  const channels = [0, 1, 2].map((c) => {
    const points: string[] = [];
    for (let i = 0; i <= n; i++) {
      const v = (i / n) * span;
      const rgb = shade(scheme, Math.floor(v), scheme === 'bands' ? Math.floor(v) : v, 1e9);
      const x = pad.l + (i / n) * (W - pad.l - pad.r);
      const y = pad.t + (1 - rgb[c]! / 255) * (H - pad.t - pad.b);
      points.push(`${x.toFixed(1)},${y.toFixed(1)}`);
    }
    return points.join(' ');
  });
  const colours = ['var(--domain-8)', 'var(--domain-6)', 'var(--domain-1)'];
  const names = ['red', 'green', 'blue'];
  const plotH = H - pad.t - pad.b;
  return (
    <svg className={styles.chart} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Red, green and blue of the ${scheme} scheme against ν over ${span} steps`}>
      <rect x={pad.l} y={pad.t} width={W - pad.l - pad.r} height={plotH} fill="none" stroke="var(--color-border)" />
      {[0, 128, 255].map((v) => (
        <g key={v}>
          <line x1={pad.l} x2={W - pad.r} y1={pad.t + (1 - v / 255) * plotH} y2={pad.t + (1 - v / 255) * plotH} stroke="var(--color-border)" strokeDasharray="2 3" />
          <text x={pad.l - 4} y={pad.t + (1 - v / 255) * plotH + 4} textAnchor="end" fontSize="12" fill="var(--color-fg-muted)">
            {v}
          </text>
        </g>
      ))}
      {[0, 0.5, 1].map((f) => (
        <text key={f} x={pad.l + f * (W - pad.l - pad.r)} y={H - 22} textAnchor={f === 0 ? 'start' : f === 1 ? 'end' : 'middle'} fontSize="12" fill="var(--color-fg-muted)">
          {Math.round(f * span)}
        </text>
      ))}
      <text x={(W + pad.l) / 2} y={H - 4} textAnchor="middle" fontSize="12" fill="var(--color-fg-muted)">
        {scheme === 'bands' ? 'escape count n' : 'continuous count ν'}
      </text>
      {channels.map((points, c) => (
        <polyline key={c} points={points} fill="none" stroke={colours[c]} strokeWidth="1.6" strokeLinejoin="round">
          <title>{names[c]}</title>
        </polyline>
      ))}
    </svg>
  );
}

const COLOUR_PLACES = PLACE_ITEMS.map((i) => (i.id === 'whole' ? { ...i, hint: 'Centre −0.5, radius 1.25: the first view.' } : i));
const placeView = (id: string | null) => (id === 'whole' ? HOME_COLOURING : PLACES.find((p) => p.id === id)?.view);

export default function MandelbrotColouringExplorer(_props: ExplorerProps) {
  const handle = useRef<MandelController | null>(null);
  const [scheme, setScheme] = useState<Scheme>('smooth');
  const [samples, setSamples] = useState(1);
  const [limit, setLimit] = useState(250);
  const [dragMode, setDragMode] = useState<DragMode>('pan');
  const [history, setHistory] = useState<HistoryState>({ canBack: false, canForward: false, index: 0, length: 1 });
  const [place, setPlace] = useState<string | null>('whole');
  const [orbit, setOrbit] = useState(false);
  const [julia, setJulia] = useState(false);
  const [juliaHost, setJuliaHost] = useState<HTMLElement | null>(null);
  const pickedAt = useRef(0);
  const info = useSampler(() => handle.current?.info() ?? null, { hz: 8 });
  const palette = useMemo(() => presetPalette('grey'), []);

  const pick = (p: Place) => {
    setPlace(p.id);
    pickedAt.current = performance.now();
    setLimit(Math.max(250, p.iterations));
    handle.current?.goTo(placeView(p.id)!, true);
  };

  // The chip of a place stays pressed until the visitor moves away from it.
  const target = placeView(place);
  useEffect(() => {
    if (target && info && !info.animating && performance.now() - pickedAt.current > 1500 && !atPlace(info, target)) setPlace(null);
  }, [info, target]);

  const onKey = (e: KeyboardEvent<HTMLCanvasElement>): boolean => {
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    const index = SCHEMES.indexOf(scheme);
    switch (e.key) {
      case '[':
        setLimit((n) => Math.max(25, n - 25));
        return true;
      case ']':
        setLimit((n) => Math.min(20000, n + 25));
        return true;
      case 'c':
      case 'C':
        setScheme(SCHEMES[(index + (e.shiftKey ? -1 : 1) + SCHEMES.length) % SCHEMES.length]!);
        return true;
      case 'a':
      case 'A':
        setSamples((s) => (s % 3) + 1);
        return true;
      default:
        return false;
    }
  };

  const o = info?.orbitSample;
  const sampled = o ?? info?.hoverSample ?? null;
  const colour = sampled ? shade(scheme, sampled.count, sampled.nu, limit) : null;
  const point = o && info?.orbitPoint ? 'clicked point' : 'point under the pointer';

  const hue =
    scheme === 'bands'
      ? String.raw`\begin{aligned} H &= n \bmod 360 \\ S &= 0.8,\ V = 1 \end{aligned}`
      : scheme === 'smooth'
        ? String.raw`\begin{aligned} H &= \nu \bmod 360 \\ S &= 0.8,\ V = 1 \end{aligned}`
        : scheme === 'rainbow'
          ? String.raw`\begin{aligned} H &= 8\nu \\ S &= 0.85,\ V = 1 \end{aligned}`
          : String.raw`\begin{aligned} t &= (\nu / ${SPAN[scheme]}) \bmod 1 \\ \text{colour} &= \text{gradient}(t) \end{aligned}`;

  const r = info?.view.r ?? HOME_COLOURING.r;
  const hud: HudItem[] = [
    { label: 'Zoom', value: formatMagnification(r, HOME_COLOURING.r) },
    { label: 'Radius', value: r < 1e-3 ? r.toExponential(3) : r.toPrecision(4) },
    { label: 'Count n', value: sampled ? (sampled.inside ? 'in set' : String(sampled.count)) : '–' },
    { label: 'Smooth ν', value: sampled ? (sampled.inside ? 'in set' : sampled.nu.toFixed(3)) : '–' },
  ];

  return (
    <ExplorerFrame
      title={meta.title}
      summary={meta.summary}
      stage={
        <MandelViewer
          handle={handle}
          label={`Mandelbrot set in the ${scheme} colour scheme`}
          snapshotName="mandelbrot-coloring"
          home={HOME_COLOURING}
          mode={SCHEME_MODE[scheme]}
          palette={palette}
          maxIter={limit}
          samples={samples}
          dragMode={dragMode}
          showOrbit={orbit}
          showJulia={julia}
          juliaHost={juliaHost}
          onKey={onKey}
          onHistory={setHistory}
          initialHover={null}
        />
      }
      hud={hud}
      formulas={<Formula tex={String.raw`z_{n+1} = z_n^{2} + c,\qquad \nu = n - \log_2 \ln |z_n|`} />}
      legend={
        <div className={styles.legendStrip} role="group" aria-label="Colour scheme">
          <span>
            {SCHEME_LABEL[scheme]}: period {SPAN[scheme]}
          </span>
          <div className={styles.strip} style={{ backgroundImage: stripCss(scheme) }} role="img" aria-label={`Colours of the ${scheme} scheme over one period`} data-testid="scheme-strip" />
          <span>{scheme === 'bands' ? 'uses n' : 'uses ν'}</span>
        </div>
      }
      controls={
        <>
          <Presets
            label="Scheme"
            items={SCHEMES.map((s) => ({ id: s, label: SCHEME_LABEL[s], hint: BLURB[s] }))}
            value={scheme}
            onChange={setScheme}
          />
          <PanelSection title="Parameters">
            <Slider label="Iteration limit" tex="N" value={limit} onChange={(v) => setLimit(Math.max(25, Math.round(v / 25) * 25))} min={25} max={5000} step={25} decimals={0} />
            <Select label="Supersampling" value={samples} options={SAMPLES} onChange={(v) => setSamples(Number(v))} />
          </PanelSection>
          {julia && (
            <PanelSection title="Julia set" summary="Follows the pointer">
              <div ref={setJuliaHost} />
            </PanelSection>
          )}
          <PanelSection title="Places" defaultOpen={false} summary={PLACES.find((p) => p.id === place)?.name ?? 'Free view'}>
            <Presets label="Places" items={COLOUR_PLACES} value={place} onChange={(id) => pick(PLACES.find((p) => p.id === id)!)} />
          </PanelSection>
          <PanelSection title="Navigation" defaultOpen={false} summary={dragMode === 'pan' ? 'Drag moves' : 'Drag zooms to a box'}>
            <NavPad handle={handle} history={history} />
            <Select label="Drag action" value={dragMode} options={DRAG_OPTIONS} onChange={setDragMode} hint="Shift while dragging does the other." />
          </PanelSection>
          <PanelSection title="Overlays" defaultOpen={false} summary={orbit && julia ? 'Orbit, Julia' : orbit ? 'Orbit' : julia ? 'Julia' : 'Off'}>
            <Toggle label="Orbit of the clicked point" checked={orbit} onChange={setOrbit} />
            <Toggle label="Julia set mini view" checked={julia} onChange={setJulia} />
          </PanelSection>
        </>
      }
      readouts={
        <>
          <DepthGauge info={info} />
          <ViewReadouts info={info} limit={limit} />
          <Readouts label="Colour">
            <Readout
              label={`Colour of the ${point}`}
              value={colour ? `rgb(${colour[0]}, ${colour[1]}, ${colour[2]})` : '–'}
              note={
                colour ? (
                  <>
                    <span className={styles.swatch} style={{ background: `rgb(${colour[0]} ${colour[1]} ${colour[2]})` }} role="img" aria-label="Swatch of the colour" data-testid="colour-swatch" />
                    {sampled && !sampled.inside ? ` ν − n = ${(sampled.nu - sampled.count).toFixed(3)}` : ' in the set: black'}
                  </>
                ) : undefined
              }
            />
          </Readouts>
          <figure className={styles.chartBlock}>
            <figcaption className={styles.chartTitle}>Red, green and blue against {scheme === 'bands' ? 'n' : 'ν'}</figcaption>
            <SchemeChart scheme={scheme} />
            <Legend
              label="Channels"
              items={[
                { color: 'var(--domain-8)', label: 'Red' },
                { color: 'var(--domain-6)', label: 'Green' },
                { color: 'var(--domain-1)', label: 'Blue' },
              ]}
            />
          </figure>
        </>
      }
      model={
        <div className={styles.formulaStack}>
          <Formula tex={String.raw`n(c) = \min\{n \ge 1 : |z_n| > 2\}`} />
          <p className={styles.formulaCaption}>Scheme: {SCHEME_LABEL[scheme]}</p>
          <Formula tex={hue} display />
          {(scheme === 'bands' || scheme === 'smooth' || scheme === 'rainbow') && (
            <>
              <Formula tex={String.raw`f(k) = V - VS\max(0, \min(k', 4 - k', 1))`} />
              <Formula tex={String.raw`k' = (k + H/60) \bmod 6`} />
              <Formula tex={String.raw`(R, G, B) = (f(5), f(3), f(1))`} />
            </>
          )}
        </div>
      }
      about={<p>Members of the set, with no escape within N steps, are black in every scheme. The schemes colour the same counts as the SFML viewer; supersampling averages N × N samples per pixel. Deep views use one reference orbit in double precision, down to radius 10⁻¹³.</p>}
      keys={[
        { keys: 'Drag', action: 'Move the view' },
        { keys: ['Scroll', 'Pinch'], action: 'Zoom' },
        { keys: 'Double-click', action: 'Zoom in (Shift: out)' },
        { keys: ['←', '→', '↑', '↓'], action: 'Move' },
        { keys: ['+', '-'], action: 'Zoom' },
        { keys: 'Home', action: 'First view' },
        { keys: ['C', 'A'], action: 'Next scheme, supersampling' },
        { keys: ['[', ']'], action: 'Iteration limit ± 25' },
      ]}
    />
  );
}

export function Fallback() {
  return <MandelFallback label="The Mandelbrot set coloured by escape time in one of six colour schemes" />;
}
