/**
 * Mandelbrot colouring explorer: the six colour schemes of Mandelbrot/Mandelbrot-Coloring (bands,
 * smooth, rainbow, fire, ice, grey), computed from the same escape count n and continuous count nu,
 * with supersampling, on the GPU. The panel under the picture plots each scheme's colour against nu.
 */
import { useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { ControlGroup, ExplorerFrame, Formula, Legend, Readout, Readouts, Select, Slider, Toggle, useSampler, type ExplorerMeta, type ExplorerProps } from '../../kit';
import { MODE } from '../_mandelbrot/MandelGL';
import { MandelFallback } from '../_mandelbrot/MandelFallback';
import { MandelViewer, type DragMode, type HistoryState, type MandelController } from '../_mandelbrot/MandelViewer';
import { DepthGauge, NavPad, Places, ViewReadouts, type Place } from '../_mandelbrot/parts';
import { HOME_COLOURING, SCHEMES, presetPalette, shade, type Scheme } from '../_mandelbrot/mandelbrot';
import styles from '../_mandelbrot/mandel.module.css';

export const meta: ExplorerMeta = {
  title: 'Mandelbrot colouring explorer',
  summary:
    'The same escape counts in six colour schemes: hue bands, smooth hue, rainbow, fire, ice and grey. Switch scheme and supersampling, zoom in, and see how the continuous count removes the bands.',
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
  bands: 'Hue = n mod 360 on the whole escape count: visible bands, one hue turn per 360 steps.',
  smooth: 'The same hue from the continuous count ν: no bands.',
  rainbow: 'Hue turns 8° per step of ν, so the colours cycle every 45 steps.',
  fire: 'A cyclic gradient with period 64: black, red, orange, yellow, white, back to black.',
  ice: 'A cyclic gradient with period 64: navy, blue, cyan, white and back.',
  grey: 'Black to white and back with period 32.',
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

/** Red, green and blue of a scheme against nu over one period, as an SVG chart. */
function SchemeChart({ scheme }: { scheme: Scheme }) {
  const span = SPAN[scheme];
  const W = 320;
  const H = 120;
  const pad = { l: 30, r: 8, t: 8, b: 22 };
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
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Red, green and blue of the ${scheme} scheme against ν over ${span} steps`} style={{ inlineSize: '100%', blockSize: 'auto', display: 'block' }}>
      <rect x={pad.l} y={pad.t} width={W - pad.l - pad.r} height={H - pad.t - pad.b} fill="none" stroke="var(--color-border)" />
      {[0, 128, 255].map((v) => (
        <g key={v}>
          <line x1={pad.l} x2={W - pad.r} y1={pad.t + (1 - v / 255) * (H - pad.t - pad.b)} y2={pad.t + (1 - v / 255) * (H - pad.t - pad.b)} stroke="var(--color-border)" strokeDasharray="2 3" />
          <text x={pad.l - 4} y={pad.t + (1 - v / 255) * (H - pad.t - pad.b) + 3} textAnchor="end" fontSize="8" fill="var(--color-fg-muted)">
            {v}
          </text>
        </g>
      ))}
      {[0, 0.5, 1].map((f) => (
        <text key={f} x={pad.l + f * (W - pad.l - pad.r)} y={H - 8} textAnchor={f === 0 ? 'start' : f === 1 ? 'end' : 'middle'} fontSize="8" fill="var(--color-fg-muted)">
          {Math.round(f * span)}
        </text>
      ))}
      <text x={(W + pad.l) / 2} y={H - 0} textAnchor="middle" fontSize="8" fill="var(--color-fg-muted)">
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
  const info = useSampler(() => handle.current?.info() ?? null, { hz: 8 });
  const palette = useMemo(() => presetPalette('grey'), []);

  const pick = (p: Place) => {
    setPlace(p.id);
    setLimit(p.id === 'deep' ? p.iterations : Math.max(250, p.iterations));
    handle.current?.goTo(p.id === 'whole' ? HOME_COLOURING : p.view, true);
  };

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

  const equations = String.raw`\begin{aligned} z_{n+1} &= z_n^{2} + c \\ z_0 &= 0 \end{aligned}`;
  const hue =
    scheme === 'bands'
      ? String.raw`\begin{aligned} H &= n \bmod 360 \\ S &= 0.8,\ V = 1 \end{aligned}`
      : scheme === 'smooth'
        ? String.raw`\begin{aligned} H &= \nu \bmod 360 \\ S &= 0.8,\ V = 1 \end{aligned}`
        : scheme === 'rainbow'
          ? String.raw`\begin{aligned} H &= 8\nu \\ S &= 0.85,\ V = 1 \end{aligned}`
          : String.raw`\begin{aligned} t &= (\nu / ${SPAN[scheme]}) \bmod 1 \\ \text{colour} &= \text{gradient}(t) \end{aligned}`;

  return (
    <ExplorerFrame
      title={meta.title}
      summary={meta.summary}
      formulas={
        <>
          <div className={styles.formulaStack}>
            <p className={styles.formulaCaption}>Escape count</p>
            <Formula tex={equations} display />
            <Formula tex={String.raw`n(c) = \min\{n \ge 1 : |z_n| > 2\}`} />
            <Formula tex={String.raw`\nu = n - \log_2 \ln |z_n|`} />
          </div>
          <div className={styles.formulaStack}>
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
        </>
      }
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
          onKey={onKey}
          onHistory={setHistory}
        />
      }
      legend={
        <div className={styles.gauge} role="group" aria-label="Colour scheme">
          <p className={styles.gaugeTitle}>
            <span>{SCHEME_LABEL[scheme]}: one period is {SPAN[scheme]} steps</span>
            <span>{scheme === 'bands' ? 'uses n' : 'uses ν'}</span>
          </p>
          <div className={styles.strip} style={{ backgroundImage: stripCss(scheme) }} role="img" aria-label={`Colours of the ${scheme} scheme over one period`} data-testid="scheme-strip" />
          <p className={styles.gaugeNote}>{BLURB[scheme]} Members of the set are black.</p>
        </div>
      }
      readouts={
        <>
          <DepthGauge info={info} />
          <ViewReadouts info={info} limit={limit} />
          <Readouts label="Colour at the sampled point">
            <Readout
              label="Escape count and continuous count"
              tex="n,\ \nu"
              wide
              value={sampled ? (sampled.inside ? `in the set (no escape within ${limit} steps)` : `n = ${sampled.count}, ν = ${sampled.nu.toFixed(3)}`) : '–'}
              note={sampled && !sampled.inside ? `ν − n = ${(sampled.nu - sampled.count).toFixed(3)}: the smooth count differs from the whole count by a fraction of a step or two` : undefined}
            />
            <Readout
              label={`Colour of the ${point}`}
              wide
              value={colour ? `rgb(${colour[0]}, ${colour[1]}, ${colour[2]})` : '–'}
              note={colour ? <span style={{ display: 'inline-block', inlineSize: '1.5rem', blockSize: '0.9rem', background: `rgb(${colour[0]} ${colour[1]} ${colour[2]})`, border: '1px solid var(--color-border)', borderRadius: 3 }} role="img" aria-label="Swatch of the colour" data-testid="colour-swatch" /> : undefined}
            />
          </Readouts>
          <div className={styles.gauge}>
            <p className={styles.gaugeTitle}>
              <span>Red, green and blue against {scheme === 'bands' ? 'n' : 'ν'}</span>
              <span>0 to 255</span>
            </p>
            <SchemeChart scheme={scheme} />
            <Legend
              label="Channels"
              items={[
                { color: 'var(--domain-8)', label: 'Red' },
                { color: 'var(--domain-6)', label: 'Green' },
                { color: 'var(--domain-1)', label: 'Blue' },
              ]}
            />
          </div>
        </>
      }
      controls={
        <>
          <ControlGroup title="Colour scheme">
            <Select label="Scheme" value={scheme} options={SCHEMES.map((s) => ({ value: s, label: SCHEME_LABEL[s] }))} onChange={setScheme} hint="Key C steps forward, Shift+C backward." />
            <Select label="Supersampling" value={samples} options={SAMPLES} onChange={(v) => setSamples(Number(v))} hint="N × N samples per pixel, averaged in sRGB. Key A cycles." />
          </ControlGroup>
          <ControlGroup title="Iterations">
            <Slider label="Iteration limit" tex="N" value={limit} onChange={(v) => setLimit(Math.max(25, Math.round(v / 25) * 25))} min={25} max={5000} step={25} decimals={0} hint="Keys [ and ] change it by 25." />
          </ControlGroup>
          <ControlGroup title="Places">
            <Places onPick={pick} active={place} />
          </ControlGroup>
          <ControlGroup title="Navigation">
            <NavPad handle={handle} history={history} />
            <Select label="Drag action" value={dragMode} options={DRAG_OPTIONS} onChange={setDragMode} hint="Hold Shift while dragging for the other action." />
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
            Members of the set (no escape within <Formula tex="N" /> steps) are black in every scheme. The schemes colour the same escape counts as the SFML viewer; supersampling averages <Formula tex="N \times N" /> regularly placed samples per pixel.
            Deep views use one reference orbit in double precision and float32 offsets, down to radius 10⁻¹³.
          </p>
          <p>
            Drag to move, scroll or pinch to zoom, double-click to zoom in. With the picture focused: arrow keys move, <kbd>+</kbd> <kbd>-</kbd> zoom, <kbd>Home</kbd> first view, <kbd>C</kbd> scheme, <kbd>A</kbd> supersampling, <kbd>[</kbd> <kbd>]</kbd> iterations, <kbd>F</kbd> fullscreen.
          </p>
        </>
      }
    />
  );
}

export function Fallback() {
  return <MandelFallback label="The Mandelbrot set coloured by escape time in one of six colour schemes" />;
}

