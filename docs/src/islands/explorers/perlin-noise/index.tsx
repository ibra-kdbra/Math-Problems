/**
 * Perlin noise lab: the gradient noise of Math_Chaos/PerlinNoise (same permutation, gradients, fade
 * curve and octave sums) in a slice viewer with fBm, turbulence, ridged, marble and terrain modes,
 * palettes, hill shading, a tiling preview and an animated z. The picture is computed per pixel on
 * the GPU; the numbers under the pointer come from the same definition on the CPU.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import {
  Button,
  ButtonRow,
  ExplorerFrame,
  Formula,
  PanelSection,
  Presets,
  Readout,
  Readouts,
  Select,
  SERIES,
  Slider,
  Stage,
  Toggle,
  Transport,
  useAnimationLoop,
  useHiDPICanvas,
  usePlayback,
  useThemeColors,
  type ExplorerMeta,
  type ExplorerProps,
} from '../../kit';
import shared from '../_dynamics/shared.module.css';
import { NO_WEBGL, useGL2 } from '../_dynamics/useGL2';
import { NoiseGPU, MAX_OCTAVES } from './gpu';
import { MODES, PALETTE_IDS, Perlin, RAMPS, colour, defaultPalette, pixelValue, renderValues, totalAmplitude, type Mode, type PaletteId, type Settings } from './noise';

export const meta: ExplorerMeta = {
  title: 'Perlin noise lab',
  summary: 'Gradient noise from a permutation table, summed over octaves: clouds, turbulence, ridges, marble and terrain. Slice the 3D noise and animate it.',
  aspect: '1 / 1',
};

interface Preset {
  id: string;
  name: string;
  note: string;
  s: Partial<Settings>;
  palette?: PaletteId;
  seed: number;
  reference?: boolean;
}

const PRESETS: Preset[] = [
  { id: 'clouds', name: 'Clouds', note: 'Eight octaves of fBm, grey, seed 12345: the README image.', s: { mode: 'fbm', frequency: 8, octaves: 8 }, seed: 12345 },
  { id: 'terrain', name: 'Terrain', note: 'fBm with the terrain palette and hill shading.', s: { mode: 'terrain', frequency: 6, octaves: 8, shade: true }, seed: 12345 },
  { id: 'marble', name: 'Marble', note: 'Sine stripes bent by turbulence.', s: { mode: 'marble', frequency: 4, octaves: 6 }, seed: 12345 },
  { id: 'ridged', name: 'Ridges', note: 'Sharp crests along the zero set of the noise.', s: { mode: 'ridged', frequency: 5, octaves: 7 }, seed: 12345 },
  { id: 'fire', name: 'Turbulence', note: 'Sum of |noise|: creased, billowy flames.', s: { mode: 'turbulence', frequency: 5, octaves: 7 }, seed: 12345 },
  { id: 'tile', name: 'Tileable', note: 'A wrapped lattice: the 2 × 2 preview shows no seams.', s: { mode: 'terrain', frequency: 4, octaves: 6, tile: true }, seed: 12345 },
  { id: 'slice', name: '3D slice', note: 'A plane through 3D noise; z advances with time.', s: { mode: 'fbm', frequency: 5, octaves: 5, slice: true }, palette: 'ocean', seed: 12345 },
];

const DEFAULTS: Settings = { frequency: 8, octaves: 8, persistence: 0.5, lacunarity: 2, mode: 'fbm', shade: false, tile: false, slice: false, z: 0 };
const PRESET_BASE: Settings = { ...DEFAULTS };
const SPEC = { s0: SERIES[0], s1: SERIES[1], s2: SERIES[2], cink: '--color-fg', cmuted: '--color-fg-muted', cgrid: '--color-border' } as const;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export default function PerlinExplorer(_props: ExplorerProps) {
  const first = PRESETS[0]!;
  const stageRef = useRef<HTMLDivElement | null>(null);
  const { ref: canvasRef, metrics, metricsRef } = useHiDPICanvas({ maxDpr: 1.5 });
  const chart = useHiDPICanvas();
  const theme = useThemeColors(SPEC);
  const { rendererRef, status, version } = useGL2(canvasRef, (gl) => new NoiseGPU(gl));
  const playback = usePlayback({ autoplay: true });

  const [settings, setSettings] = useState<Settings>({ ...PRESET_BASE, ...first.s });
  const [palette, setPalette] = useState<PaletteId | 'auto'>('auto');
  const [seed, setSeed] = useState(first.seed);
  const [reference, setReference] = useState(false);
  const [preset, setPreset] = useState<string | null>(first.id);
  const [preview, setPreview] = useState(false);
  const [probe, setProbe] = useState<{ u: number; v: number }>({ u: 0.37, v: 0.42 });
  const [animate, setAnimate] = useState(false);
  const zRef = useRef(settings.z);

  const perlin = useMemo(() => (reference ? new Perlin() : Perlin.fromSeed(seed)), [reference, seed]);
  const activePalette: PaletteId = palette === 'auto' ? defaultPalette(settings.mode) : palette;
  const paletteRef = useRef(activePalette);
  paletteRef.current = activePalette;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const previewRef = useRef(preview);
  previewRef.current = preview;

  const render = useCallback(() => {
    const r = rendererRef.current;
    const canvas = canvasRef.current;
    if (!r || !canvas || canvas.width === 0) return;
    const s = settingsRef.current;
    r.render(canvas.width, canvas.height, { ...s, z: zRef.current, palette: paletteRef.current, repeat: previewRef.current ? 2 : 1 });
  }, [canvasRef, rendererRef]);

  // While z animates on a slow GPU the picture is drawn at a lower resolution (CSS scales it up); a still picture is always full size.
  const resolution = useRef({ scale: 1, slowMs: 16 });
  const setResolution = useCallback(
    (scale: number) => {
      const canvas = canvasRef.current;
      const m = metricsRef.current;
      if (!canvas || m.width === 0) return;
      resolution.current.scale = scale;
      canvas.width = Math.max(64, Math.round(m.pixelWidth * scale));
      canvas.height = Math.max(64, Math.round(m.pixelHeight * scale));
    },
    [canvasRef, metricsRef],
  );

  useEffect(() => {
    rendererRef.current?.setPermutation(perlin.table);
    render();
  }, [perlin, version, render, rendererRef]);

  useEffect(() => {
    render();
  }, [settings, activePalette, preview, metrics.pixelWidth, metrics.pixelHeight, version, render]);

  const animating = animate && settings.slice;
  const ticking = useAnimationLoop(
    ({ dt }) => {
      zRef.current += 0.12 * dt * playback.speedRef.current;
      const res = resolution.current;
      res.slowMs = res.slowMs * 0.8 + dt * 1000 * 0.2;
      if (res.slowMs > 40 && res.scale > 0.3) {
        setResolution(res.scale * 0.75);
        res.slowMs = 20;
      }
      render();
      setZShown(zRef.current);
    },
    { running: playback.playing && animating && status === 'ready', target: stageRef },
  );
  const [zShown, setZShown] = useState(settings.z);
  useEffect(() => {
    if (!ticking) {
      setZShown(zRef.current);
      if (resolution.current.scale < 1) {
        setResolution(1);
        render();
      }
    }
  }, [ticking, setResolution, render]);

  const set = <K extends keyof Settings>(key: K) => (v: Settings[K]) => {
    setPreset(null);
    setSettings((s) => ({ ...s, [key]: v }));
  };
  const applyPreset = (id: string) => {
    const p = PRESETS.find((x) => x.id === id)!;
    setPreset(p.id);
    setSettings({ ...PRESET_BASE, ...p.s });
    setPalette(p.palette ?? 'auto');
    setSeed(p.seed);
    setReference(false);
    setAnimate(Boolean(p.s.slice));
    setPreview(Boolean(p.s.tile));
  };

  // ---- the pointer probe ------------------------------------------------------------------------------
  const onPointer = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === 'mouse' && e.buttons === 0 && e.type !== 'pointermove') return;
    const b = e.currentTarget.getBoundingClientRect();
    const u = clamp((e.clientX - b.left) / b.width, 0, 0.9999);
    const v = clamp((e.clientY - b.top) / b.height, 0, 0.9999);
    const tiles = preview ? 2 : 1;
    setProbe({ u: (u * tiles) % 1, v: (v * tiles) % 1 });
  };

  const { values, octaves } = useMemo(() => {
    const frequency = settings.tile ? Math.max(1, Math.round(settings.frequency)) : settings.frequency;
    const x = probe.u * frequency;
    const y = probe.v * frequency;
    const z = zShown;
    const noise = settings.slice ? perlin.noise3(x, y, z) : perlin.noise2(x, y);
    const size = 512;
    const px = Math.min(size - 1, Math.floor(probe.u * size));
    const py = Math.min(size - 1, Math.floor(probe.v * size));
    const value = pixelValue(perlin, { ...settings, z }, size, px, py);
    const per: number[] = [];
    let amp = 1;
    let f = 1;
    for (let k = 0; k < settings.octaves; k++) {
      per.push(amp * (settings.slice ? perlin.noise3(x * f, y * f, z * f) : perlin.noise2(x * f, y * f)));
      amp *= settings.persistence;
      f *= settings.lacunarity;
    }
    return { values: { x, y, noise, value, cell: [Math.floor(x), Math.floor(y)] as [number, number] }, octaves: per };
  }, [perlin, settings, probe, zShown]);

  // ---- the row profile: the octaves along the probe's row ------------------------------------------------
  useEffect(() => {
    const ctx = chart.get2d();
    const m = chart.metricsRef.current;
    if (!ctx || !theme.ready || m.width === 0) return;
    const c = theme.colors;
    const W = m.width;
    const H = m.height;
    ctx.clearRect(0, 0, W, H);
    const pad = { l: 36, r: 10, t: 8, b: 20 };
    const pw = W - pad.l - pad.r;
    const ph = H - pad.t - pad.b;
    const amplitude = totalAmplitude({ count: settings.octaves, persistence: settings.persistence, lacunarity: settings.lacunarity });
    const yMax = Math.max(1, amplitude);
    const toX = (t: number) => pad.l + t * pw;
    const toY = (v: number) => pad.t + ((yMax - v) / (2 * yMax)) * ph;
    ctx.font = '12px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = c.cmuted.css;
    ctx.strokeStyle = c.cgrid.css;
    ctx.lineWidth = 1;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (const v of [-yMax, 0, yMax]) {
      const y = Math.round(toY(v)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(pad.l, y);
      ctx.lineTo(pad.l + pw, y);
      ctx.stroke();
      ctx.fillText(v.toFixed(1), pad.l - 5, y);
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText('x across the picture', pad.l + pw / 2, pad.t + ph + 4);
    const frequency = settings.tile ? Math.max(1, Math.round(settings.frequency)) : settings.frequency;
    const y0 = probe.v * frequency;
    const z = zShown;
    const N = Math.max(60, Math.floor(pw));
    const traces: Float64Array[] = Array.from({ length: settings.octaves + 1 }, () => new Float64Array(N));
    for (let i = 0; i < N; i++) {
      const x0 = (i / (N - 1)) * frequency;
      let amp = 1;
      let f = 1;
      let sum = 0;
      for (let k = 0; k < settings.octaves; k++) {
        const v = amp * (settings.slice ? perlin.noise3(x0 * f, y0 * f, z * f) : perlin.noise2(x0 * f, y0 * f));
        traces[k]![i] = v;
        sum += v;
        amp *= settings.persistence;
        f *= settings.lacunarity;
      }
      traces[settings.octaves]![i] = sum;
    }
    const draw = (t: Float64Array, colour: string, width: number) => {
      ctx.strokeStyle = colour;
      ctx.lineWidth = width;
      ctx.beginPath();
      for (let i = 0; i < N; i++) {
        const x = toX(i / (N - 1));
        const y = toY(t[i]!);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    };
    for (let k = 0; k < Math.min(settings.octaves, 5); k++) draw(traces[k]!, c.s1.alpha(0.25 + 0.5 / (k + 1)), 1);
    draw(traces[settings.octaves]!, c.s0.css, 2);
    // marker at the probe column
    const px = toX(probe.u);
    ctx.strokeStyle = c.s2.css;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(px, pad.t);
    ctx.lineTo(px, pad.t + ph);
    ctx.stroke();
  }, [chart, theme, perlin, settings, probe, zShown, chart.metrics]);

  const ramp = RAMPS[activePalette];
  const swatch = `linear-gradient(90deg, ${ramp.map((s) => `rgb(${s.rgb.map((v) => Math.round(v * 255)).join(' ')}) ${(s.at * 100).toFixed(0)}%`).join(', ')})`;
  const hex = (n: number) => n.toString(16).padStart(2, '0');
  const tableHead = Array.from(perlin.table.slice(0, 8), hex).join(' ');
  const amplitudeSum = totalAmplitude({ count: settings.octaves, persistence: settings.persistence, lacunarity: settings.lacunarity });

  return (
    <ExplorerFrame
      title={meta.title}
      summary={meta.summary}
      stage={
        <Stage
          label="Noise image"
          containerRef={stageRef}
          aspect="1 / 1"
          maxHeight="80vh"
          snapshotName={`noise-${settings.mode}-${seed}`}
          overlay={status === 'unsupported' || status === 'failed' ? NO_WEBGL : undefined}
        >
          <canvas
            ref={canvasRef}
            className={`${shared.canvas} ${shared.crosshair}`}
            role="img"
            tabIndex={0}
            aria-label={`${settings.mode} noise, ${settings.octaves} octaves, frequency ${settings.frequency}${settings.slice ? `, 3D slice at z = ${zShown.toFixed(2)}` : ''}. Move the pointer to read the noise value at a point.`}
            onPointerMove={onPointer}
            onPointerDown={onPointer}
          />
        </Stage>
      }
      transport={
        animating ? (
          <Transport playing={playback.playing} onPlayPause={playback.toggle} onReset={() => { zRef.current = 0; setZShown(0); render(); }} speed={playback.speed} onSpeedChange={playback.setSpeed} subject="z animation" />
        ) : undefined
      }
      hud={[
        { label: 'Noise', value: values.noise, decimals: 4 },
        { label: 'Image value', value: values.value, decimals: 3 },
      ]}
      formulas={<Formula tex={String.raw`s(t) = 6t^5 - 15t^4 + 10t^3,\qquad \operatorname{fbm}(\mathbf p) = \sum_{k<n} a^k\, n(\ell^k\mathbf p)`} />}
      controls={
        <>
          <Presets label="Presets" items={PRESETS.map(({ id, name, note }) => ({ id, label: name, hint: note }))} value={preset} onChange={applyPreset} />
          <PanelSection title="Noise">
            <Select label="Mode" value={settings.mode} options={MODES.map((m) => ({ value: m, label: m }))} onChange={(m: Mode) => set('mode')(m)} />
            <Select label="Dimension" value={settings.slice ? '3d' : '2d'} options={[{ value: '2d', label: '2D noise' }, { value: '3d', label: 'Slice of 3D noise' }]} onChange={(v) => { set('slice')(v === '3d'); setAnimate(v === '3d'); }} hint={settings.tile && settings.slice ? 'Tileable noise is 2D; the slice is ignored.' : undefined} />
            <Slider label="Frequency" value={settings.frequency} onChange={set('frequency')} min={1} max={64} step={0.5} log decimals={1} unit="cells across" hint={settings.tile ? 'Rounded to whole cells so the image tiles.' : undefined} />
            <Slider label="Octaves" value={settings.octaves} onChange={(v) => set('octaves')(Math.round(v))} min={1} max={MAX_OCTAVES} step={1} decimals={0} />
            <Slider label="Persistence" tex="a" value={settings.persistence} onChange={set('persistence')} min={0.1} max={0.9} step={0.01} />
            <Slider label="Lacunarity" tex="\ell" value={settings.lacunarity} onChange={set('lacunarity')} min={1.5} max={4} step={0.05} decimals={2} hint={settings.tile ? 'Rounded to an integer when tiling.' : undefined} />
            {settings.slice && <Slider label="Slice position" tex="z" value={zShown} onChange={(v) => { zRef.current = v; setZShown(v); set('z')(v); }} min={0} max={32} step={0.01} />}
            {settings.slice && <Toggle label="Animate z" checked={animate} onChange={setAnimate} />}
          </PanelSection>
          <PanelSection title="Seed" defaultOpen={false} summary={reference ? 'reference' : String(seed)}>
            <Slider label="Seed" value={seed} onChange={(v) => { setPreset(null); setSeed(Math.round(v)); }} min={0} max={99999} step={1} decimals={0} disabled={reference} hint={`First permutation entries: ${tableHead}`} />
            <Toggle label="Use Perlin's reference permutation" checked={reference} onChange={(v) => { setPreset(null); setReference(v); }} />
            <ButtonRow>
              <Button size="sm" onClick={() => { setPreset(null); setReference(false); setSeed(Math.floor(Math.random() * 100000)); }}>
                Random seed
              </Button>
            </ButtonRow>
          </PanelSection>
          <PanelSection title="Look" defaultOpen={false} summary={activePalette}>
            <Select label="Palette" value={palette} options={[{ value: 'auto', label: `Automatic (${defaultPalette(settings.mode)})` }, ...PALETTE_IDS.map((p) => ({ value: p, label: p }))]} onChange={(v: PaletteId | 'auto') => setPalette(v)} />
            <div aria-hidden="true" className={shared.ramp} style={{ background: swatch }} />
            <Toggle label="Hill shading" checked={settings.shade} onChange={set('shade')} />
            <Toggle label="Seamless tiling" checked={settings.tile} onChange={(v) => { set('tile')(v); setPreview(v); }} />
            <Toggle label="2 x 2 tiling preview" checked={preview} onChange={setPreview} hint="Four copies side by side, so a seam shows." />
          </PanelSection>
        </>
      }
      readouts={
        <>
          <Readouts label="Value under the pointer">
            <Readout label="Position" value={`(${values.x.toFixed(3)}, ${values.y.toFixed(3)}${settings.slice ? `, ${zShown.toFixed(2)}` : ''})`} note={`lattice cell ${values.cell[0]}, ${values.cell[1]}`} />
            <Readout label="Octaves" value={octaves.length} decimals={0} note={`amplitude sum ${amplitudeSum.toFixed(3)}`} />
          </Readouts>
          <figure className={shared.chartBlock}>
            <figcaption className={shared.chartTitle}>The row under the pointer: each octave (faint) and their sum</figcaption>
            <div style={{ blockSize: '8rem' }}>
              <canvas ref={chart.ref} className={shared.chartCanvas} role="img" aria-label="Octaves of the noise along the row under the pointer and their sum" />
            </div>
          </figure>
        </>
      }
      model={
        <>
          <p className={shared.formulaCaption}>Gradient dot products at the cell corners, blended with a quintic fade.</p>
          <div className={shared.formulaRow} role="group" aria-label="Noise" tabIndex={0}>
            <Formula tex={String.raw`h(i, j) = P[(P[i] + j) \bmod 256],\qquad n(\mathbf p) = \operatorname{lerp}_{s}\bigl(\mathbf g_{\mathbf c}\cdot(\mathbf p - \mathbf c)\bigr)`} />
          </div>
          <p className={shared.formulaCaption}>Octave sums with persistence a and lacunarity ℓ.</p>
          <div className={shared.formulaRow} role="group" aria-label="Octave sums" tabIndex={0}>
            <Formula tex={String.raw`\operatorname{turb} = \sum a^k\lvert n\rvert,\quad \operatorname{ridged} = \sum a^k(1 - \lvert n\rvert)^2`} />
          </div>
        </>
      }
      about="Each octave adds finer detail with amplitude a^k and frequency ℓ^k. Untiled noise repeats every 256 cells, because only i mod 256 enters the hash. With tiling, every octave repeats with the period of the image."
      keys={[
        { keys: ['Pointer', 'Touch'], action: 'Read the noise at a point' },
        { keys: 'F', action: 'Full screen' },
      ]}
    />
  );
}

// ---- static picture shown before the explorer loads (rendered on the server) --------------------

/** A small terrain-coloured fBm image (the project's terrain palette), computed on the server. */
export function Fallback() {
  const size = 40;
  const bins = 14;
  const perlin = Perlin.fromSeed(12345);
  const s: Settings = { ...DEFAULTS, mode: 'terrain', frequency: 6, octaves: 5 };
  const values = renderValues(perlin, s, size);
  const paths: string[] = Array.from({ length: bins }, () => '');
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const b = Math.min(bins - 1, Math.floor(values[y * size + x]! * bins));
      paths[b] += `M${x} ${y}h1v1h-1z`;
    }
  return (
    <svg className={shared.fallbackSvg} viewBox={`0 0 ${size} ${size}`} preserveAspectRatio="xMidYMid slice" shapeRendering="crispEdges" role="img" aria-label="Perlin noise coloured as terrain: blue seas, green lowlands, brown hills and white peaks">
      {paths.map((d, b) => {
        const [r, g, bl] = colour('terrain', (b + 0.5) / bins);
        return d ? <path key={b} d={d} fill={`rgb(${Math.round(r * 255)} ${Math.round(g * 255)} ${Math.round(bl * 255)})`} /> : null;
      })}
    </svg>
  );
}
