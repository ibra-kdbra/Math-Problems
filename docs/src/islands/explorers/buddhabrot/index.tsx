/**
 * Buddhabrot explorer: the orbit-density renderer of Math_Chaos/Buddhabrot_Computation running in a
 * Web Worker. Starting points are taken near "hints" (or uniformly), the orbits of the points that
 * escape inside an iteration band are accumulated per pixel, and the counts are equalised by hits.
 * Three bands on the three colour channels give the classic nebula picture; one band gives the
 * project's greyscale image. The picture sharpens while samples keep arriving.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Button,
  ButtonRow,
  ControlGroup,
  ExplorerFrame,
  Formula,
  Legend,
  Readout,
  Readouts,
  Select,
  Slider,
  Stage,
  Transport,
  useReducedMotion,
  useWorker,
  usePlayback,
  type ExplorerMeta,
  type ExplorerProps,
} from '../../kit';
import type { Progress, StartConfig, WorkerIn, WorkerOut } from './buddha.worker';
import { FORMULAS, FORMULA_TEX, Sampler, VIEW, type Formula as FormulaName, type FrameSettings } from './buddhabrot';
import styles from './buddhabrot.module.css';

export const meta: ExplorerMeta = {
  title: 'Buddhabrot explorer',
  summary:
    'Draw the orbits, not the escape times: every starting point that escapes inside an iteration band adds a hit to each pixel its orbit crosses. Watch the figure emerge as samples accumulate, and choose the bands that become red, green and blue.',
  aspect: '1 / 1',
};

interface Preset {
  id: string;
  name: string;
  note: string;
  formula: FormulaName;
  mode: 'rgb' | 'grey';
  min: number;
  red: number;
  green: number;
  blue: number;
  samples: number;
}

const PRESETS: Preset[] = [
  { id: 'nebula', name: 'Nebula (three bands)', note: 'z² + c with orbits that escape after 4 to 2000, 200 and 20 iterations in red, green and blue.', formula: 'mandelbrot', mode: 'rgb', min: 4, red: 2000, green: 200, blue: 20, samples: 3_000_000 },
  { id: 'grey', name: 'Greyscale, as the project', note: 'One band, equalised: white where no orbit passes, black where most do. Orbits that escape after 20 to 2000 iterations.', formula: 'mandelbrot', mode: 'grey', min: 20, red: 2000, green: 200, blue: 20, samples: 3_000_000 },
  { id: 'chesnut', name: 'Chesnut map', note: 'The project’s default map z² + z + c, a softer figure with a dark heart.', formula: 'chesnut', mode: 'grey', min: 20, red: 1000, green: 200, blue: 20, samples: 3_000_000 },
  { id: 'rabbit', name: 'Rabbit map', note: 'z³ + 2z² + c, three-lobed and denser.', formula: 'rabbit', mode: 'grey', min: 20, red: 1000, green: 200, blue: 20, samples: 3_000_000 },
];

const DIMS = [
  { value: 256, label: '256 × 256' },
  { value: 384, label: '384 × 384' },
  { value: 512, label: '512 × 512' },
];
const MODES = [
  { value: 'rgb', label: 'Three bands as RGB (nebula)' },
  { value: 'grey', label: 'One band, greyscale (project)' },
] as const;
const SAMPLINGS = [
  { value: 'hints', label: 'Near hints (project)' },
  { value: 'uniform', label: 'Uniform over the view' },
] as const;
const TONES = [
  { value: 'equalise', label: 'Histogram equalisation (project)' },
  { value: 'sqrt', label: 'Square root of the hit count' },
] as const;

const HINT_DIM = 192;
const STATIC_SAMPLES = 300_000;
const fmtInt = (n: number) => Math.round(n).toLocaleString('en-GB');
const fmtShort = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)} M` : n >= 1e3 ? `${Math.round(n / 1e3)} k` : String(Math.round(n)));
const EMPTY: Progress = { stage: 'idle', tried: 0, target: 0, accepted: 0, hits: 0, hints: 0, maxHit: 0, elapsedMs: 0, rate: 0 };

export default function BuddhabrotExplorer(_props: ExplorerProps) {
  const first = PRESETS[0]!;
  const [formula, setFormula] = useState<FormulaName>(first.formula);
  const [mode, setMode] = useState<'rgb' | 'grey'>(first.mode);
  const [min, setMin] = useState(first.min);
  const [red, setRed] = useState(first.red);
  const [green, setGreen] = useState(first.green);
  const [blue, setBlue] = useState(first.blue);
  const [samples, setSamples] = useState(first.samples);
  const [sampling, setSampling] = useState<'hints' | 'uniform'>('hints');
  const [dim, setDim] = useState(384);
  const [fuzz, setFuzz] = useState(0.5);
  const [tone, setTone] = useState<'equalise' | 'sqrt'>('equalise');
  const [preset, setPreset] = useState<string | null>('nebula');
  const [progress, setProgress] = useState<Progress>(EMPTY);
  const [seed, setSeed] = useState(1);
  const reduced = useReducedMotion();
  const playback = usePlayback({ autoplay: true });
  const played = useRef(false);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastFrame = useRef<{ rgba: Uint8ClampedArray; dim: number } | null>(null);
  const hasPicture = useRef(false);
  const reducedRef = useRef(reduced);
  reducedRef.current = reduced;

  const paint = useCallback(() => {
    const canvas = canvasRef.current;
    const frame = lastFrame.current;
    if (!canvas || !frame) return;
    if (canvas.width !== frame.dim) {
      canvas.width = frame.dim;
      canvas.height = frame.dim;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.putImageData(new ImageData(frame.rgba as Uint8ClampedArray<ArrayBuffer>, frame.dim, frame.dim), 0, 0);
    canvas.dataset.frames = String(Number(canvas.dataset.frames ?? '0') + 1);
    hasPicture.current = true;
  }, []);

  const onMessage = useCallback(
    (message: WorkerOut) => {
      if (message.type === 'frame') {
        lastFrame.current = { rgba: message.rgba, dim: message.dim };
        // With reduced motion only the finished picture is shown, not the progressive refinement.
        if (!reducedRef.current || played.current || message.progress.stage === 'done') paint();
        setProgress(message.progress);
        if (message.progress.stage === 'done') playback.setPlaying(false);
      } else {
        setProgress(message.progress);
      }
    },
    [paint, playback],
  );

  const worker = useWorker<WorkerIn, WorkerOut>(() => new Worker(new URL('./buddha.worker.ts', import.meta.url), { type: 'module' }), onMessage);

  const bands = useMemo(() => (mode === 'rgb' ? [{ min, max: red }, { min, max: green }, { min, max: blue }] : [{ min, max: red }]), [mode, min, red, green, blue]);
  const settings: FrameSettings = useMemo(() => ({ mode, tone }), [mode, tone]);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const samplesRef = useRef(samples);
  samplesRef.current = samples;

  // (Re)start whenever something that changes what is accumulated changes.
  const restartKey = JSON.stringify({ formula, mode, bands, sampling, dim, fuzz, seed });
  useEffect(() => {
    if (!worker.ready) return;
    const id = window.setTimeout(
      () => {
        const staticOnly = reducedRef.current && !played.current;
        const config: StartConfig = {
          formula,
          dim,
          bands,
          sampling,
          hintDim: HINT_DIM,
          fuzzCells: fuzz,
          samples: staticOnly ? Math.min(samplesRef.current, STATIC_SAMPLES) : samplesRef.current,
          seed,
          settings: settingsRef.current,
        };
        hasPicture.current = false;
        worker.post({ type: 'start', config });
        if (!staticOnly) playback.setPlaying(true);
      },
      hasPicture.current ? 300 : 0,
    );
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [worker.ready, restartKey]);

  useEffect(() => {
    if (worker.ready) worker.post({ type: 'pause', paused: !playback.playing });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playback.playing, worker.ready]);

  useEffect(() => {
    if (!worker.ready) return;
    const staticOnly = reducedRef.current && !played.current;
    worker.post({ type: 'target', samples: staticOnly ? Math.min(samples, STATIC_SAMPLES) : samples });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [samples, worker.ready]);

  useEffect(() => {
    if (worker.ready) worker.post({ type: 'render', settings });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tone, worker.ready]);

  const play = () => {
    played.current = true;
    if (!playback.playing) {
      worker.post({ type: 'target', samples: progress.stage === 'done' ? Math.min(50_000_000, Math.max(samples, progress.tried * 2)) : samples });
      if (progress.stage === 'done') setSamples((s) => Math.min(50_000_000, Math.max(s, progress.tried * 2)));
    }
    playback.toggle();
  };

  const applyPreset = (p: Preset) => {
    setPreset(p.id);
    setFormula(p.formula);
    setMode(p.mode);
    setMin(p.min);
    setRed(p.red);
    setGreen(p.green);
    setBlue(p.blue);
    setSamples(p.samples);
  };
  const touched = () => setPreset(null);

  const percent = progress.target > 0 ? Math.min(100, (progress.tried / progress.target) * 100) : 0;
  const accept = progress.tried > 0 ? progress.accepted / progress.tried : 0;
  const phase = progress.stage === 'hints' ? `Finding hints (${fmtInt(progress.hints)} so far)` : progress.stage === 'sampling' ? (playback.playing ? 'Sampling' : 'Paused') : progress.stage === 'done' ? 'Finished' : 'Starting';
  const remaining = progress.rate > 0 && progress.stage === 'sampling' ? Math.max(0, (progress.target - progress.tried) / progress.rate) : 0;

  const bandText = mode === 'rgb' ? String.raw`\text{R: } ${min} < n < ${red},\ \ \text{G: } ${min} < n < ${green},\ \ \text{B: } ${min} < n < ${blue}` : String.raw`${min} < n < ${red}`;

  return (
    <ExplorerFrame
      title={meta.title}
      summary={meta.summary}
      formulas={
        <>
          <div className={styles.formulaStack}>
            <p className={styles.formulaCaption}>Orbits</p>
            <Formula tex={String.raw`z_0 = 0,\qquad z_{k+1} = ${FORMULA_TEX[formula]}\ \ (z_k \to f(z_k) + c)`} display />
            <Formula tex={String.raw`\text{escape: } |z_k| > ${VIEW.threshold},\qquad n = \text{index of the first escaping step}`} />
          </div>
          <div className={styles.formulaStack}>
            <p className={styles.formulaCaption}>What is drawn</p>
            <Formula tex={String.raw`\text{an orbit is drawn when } ${bandText}`} />
            <Formula tex={String.raw`\text{grey} = 255 - \#\{\text{breakpoints} < \text{hits}\}`} />
          </div>
        </>
      }
      stage={
        <Stage label="Buddhabrot orbit density, accumulating as samples arrive" aspect="1 / 1" narrowAspect="1 / 1" containerRef={stageRef} snapshotName="buddhabrot" overlay={progress.stage === 'hints' ? 'Finding hints…' : undefined}>
          <canvas ref={canvasRef} className={styles.canvas} width={dim} height={dim} role="img" aria-label="Buddhabrot: the density of orbits of points that escape, equalised by hits" data-stage={progress.stage} />
        </Stage>
      }
      transport={
        <Transport
          playing={playback.playing}
          onPlayPause={play}
          onReset={() => setSeed((s) => s + 1)}
          subject="sampling"
        />
      }
      legend={
        mode === 'rgb' ? (
          <Legend
            label="Colour bands"
            items={[
              { color: 'var(--domain-8)', shape: 'square', label: `Red: escape after ${min} to ${red} iterations` },
              { color: 'var(--domain-6)', shape: 'square', label: `Green: ${min} to ${green}` },
              { color: 'var(--domain-1)', shape: 'square', label: `Blue: ${min} to ${blue}` },
            ]}
          />
        ) : (
          <Legend label="Grey levels" items={[{ color: 'var(--stage-ink)', shape: 'square', label: 'Black: most orbit hits' }, { color: 'var(--color-border-strong)', shape: 'square', label: 'White: no orbit passes' }]} />
        )
      }
      readouts={
        <>
          <div className={styles.progress}>
            <div className={styles.progressHead}>
              <span>{phase}</span>
              <span>
                {fmtShort(progress.tried)} of {fmtShort(progress.target)} samples
              </span>
            </div>
            <div className={styles.progressTrack} role="progressbar" aria-label="Samples taken" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(percent)} aria-valuetext={`${fmtInt(progress.tried)} of ${fmtInt(progress.target)} samples`}>
              <div className={styles.progressFill} style={{ inlineSize: `${percent.toFixed(1)}%` }} />
            </div>
          </div>
          <Readouts label="Live values">
            <Readout label="Samples tried" tex="N" value={fmtInt(progress.tried)} note={`of ${fmtInt(progress.target)}`} />
            <Readout label="Orbits drawn" value={fmtInt(progress.accepted)} note={`${(accept * 100).toFixed(1)} % of the samples escaped inside a band`} />
            <Readout label="Orbit points recorded" value={fmtShort(progress.hits)} note="pixel hits added to the image" />
            <Readout label="Most visited pixel" value={fmtInt(progress.maxHit)} note="hits in the busiest channel" />
            <Readout label="Hints" value={sampling === 'hints' ? fmtInt(progress.hints) : 'not used'} note={sampling === 'hints' ? `found on a ${HINT_DIM} × ${HINT_DIM} grid` : 'starting points are uniform'} />
            <Readout label="Speed" value={progress.rate > 0 ? `${fmtShort(progress.rate)} / s` : '–'} note={remaining > 1 ? `about ${Math.round(remaining)} s to go` : `${(progress.elapsedMs / 1000).toFixed(1)} s so far`} />
          </Readouts>
        </>
      }
      controls={
        <>
          <ControlGroup title="Presets">
            <div className={styles.presets} role="group" aria-label="Presets">
              {PRESETS.map((p) => (
                <button key={p.id} type="button" className={styles.presetButton} aria-pressed={preset === p.id} onClick={() => applyPreset(p)}>
                  <span className={styles.presetName}>{p.name}</span>
                  <span className={styles.presetNote}>{p.note}</span>
                </button>
              ))}
            </div>
          </ControlGroup>
          <ControlGroup title="Samples">
            <Slider label="Samples" tex="N" value={samples} onChange={(v) => setSamples(Math.round(v))} min={20_000} max={50_000_000} step={1000} log decimals={0} hint="Starting points to try. Raising it while running keeps what is already drawn." />
            <Select label="Sampling" value={sampling} options={SAMPLINGS} onChange={(v) => { touched(); setSampling(v); }} hint="Hints are starting points that escape slowly; sampling near them wastes few samples." />
            <Slider label="Fuzz around a hint" value={fuzz} onChange={(v) => { touched(); setFuzz(v); }} min={0.01} max={2} step={0.01} unit="cells" decimals={2} disabled={sampling !== 'hints'} hint="Random offset added to a hint, in cells of the hint grid." />
          </ControlGroup>
          <ControlGroup title="Map and bands">
            <Select label="Map" value={formula} options={FORMULAS.map((f) => ({ value: f, label: f === 'chesnut' ? 'chesnut: z² + z + c' : f === 'mandelbrot' ? 'mandelbrot: z² + c' : 'rabbit: z³ + 2z² + c' }))} onChange={(v) => { touched(); setFormula(v); }} />
            <Select label="Colouring" value={mode} options={MODES} onChange={(v) => { touched(); setMode(v); }} />
            <Slider label="Minimum iterations" tex="n_{\min}" value={min} onChange={(v) => { touched(); setMin(Math.round(v)); }} min={1} max={500} step={1} log decimals={0} hint="Orbits that escape sooner than this are not drawn (the project uses 10 000)." />
            <Slider label={mode === 'rgb' ? 'Red band: maximum iterations' : 'Maximum iterations'} tex="n_R" value={red} onChange={(v) => { touched(); setRed(Math.round(v)); }} min={10} max={5000} step={1} log decimals={0} />
            {mode === 'rgb' && (
              <>
                <Slider label="Green band: maximum iterations" tex="n_G" value={green} onChange={(v) => { touched(); setGreen(Math.round(v)); }} min={10} max={5000} step={1} log decimals={0} />
                <Slider label="Blue band: maximum iterations" tex="n_B" value={blue} onChange={(v) => { touched(); setBlue(Math.round(v)); }} min={10} max={5000} step={1} log decimals={0} />
              </>
            )}
          </ControlGroup>
          <ControlGroup title="Image">
            <Select label="Resolution" value={dim} options={DIMS} onChange={(v) => setDim(Number(v))} hint="Changing it restarts the render." />
            <Select label="Tone" value={tone} options={TONES} onChange={setTone} />
            <ButtonRow>
              <Button size="sm" onClick={() => setSeed((s) => s + 1)}>
                Restart with a new seed
              </Button>
            </ButtonRow>
          </ControlGroup>
        </>
      }
      footer={
        <p>
          The same algorithm as the C++ program: pick a hint, add a random fuzz, iterate; if the point escapes after more than the minimum and fewer than the maximum iterations, iterate it again and add one hit to every
          pixel the orbit visits. The picture has the imaginary axis along x and the real axis down the page, as in the program. The hint pass runs on a coarser grid than the program&rsquo;s 1024 × 1024 and the iteration
          limits are scaled down so that a picture appears in seconds; the program&rsquo;s defaults (10 000 to 100 000 iterations) take minutes on many cores. Each colour channel is equalised separately.
        </p>
      }
    />
  );
}

// ---- Static picture shown before the explorer loads (rendered on the server) -----------------------

function bmpDataUri(rgb: Uint8Array, size: number): string {
  const rowSize = (size * 3 + 3) & ~3;
  const bytes = new Uint8Array(54 + rowSize * size);
  const view = new DataView(bytes.buffer);
  bytes[0] = 0x42;
  bytes[1] = 0x4d;
  view.setUint32(2, bytes.length, true);
  view.setUint32(10, 54, true);
  view.setUint32(14, 40, true);
  view.setInt32(18, size, true);
  view.setInt32(22, -size, true); // negative height: rows top-down
  view.setUint16(26, 1, true);
  view.setUint16(28, 24, true);
  view.setUint32(34, rowSize * size, true);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const s = (y * size + x) * 3;
      const d = 54 + y * rowSize + x * 3;
      bytes[d] = rgb[s + 2]!;
      bytes[d + 1] = rgb[s + 1]!;
      bytes[d + 2] = rgb[s]!;
    }
  }
  let binary = '';
  for (let i = 0; i < bytes.length; i += 4096) binary += String.fromCharCode(...bytes.subarray(i, i + 4096));
  return `data:image/bmp;base64,${btoa(binary)}`;
}

/** A small three-band picture (computed with the same sampler), as an SVG image. Deterministic, no JavaScript needed. */
export function Fallback() {
  const size = 72;
  const sampler = new Sampler({ formula: 'mandelbrot', dim: size, bands: [{ min: 4, max: 400 }, { min: 4, max: 60 }, { min: 4, max: 12 }], sampling: 'uniform', hints: new Float64Array(0), fuzz: 0, seed: 7 });
  sampler.run(120_000);
  const rgb = new Uint8Array(size * size * 3);
  const maxOf = sampler.counts.map((c) => c.reduce((m, v) => Math.max(m, v), 1));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      for (let c = 0; c < 3; c++) {
        const v = sampler.counts[c]![x * size + y]!;
        rgb[(y * size + x) * 3 + c] = Math.min(255, Math.round(255 * Math.pow(v / maxOf[c]!, 0.45)));
      }
    }
  }
  return (
    <svg className={styles.fallbackSvg} viewBox="0 0 100 100" preserveAspectRatio="xMidYMid meet" role="img" aria-label="The Buddhabrot: a seated, nebula-like figure made of the orbits of escaping points, in three colour bands">
      <rect width="100" height="100" fill="#000" />
      <image href={bmpDataUri(rgb, size)} width="100" height="100" preserveAspectRatio="xMidYMid slice" />
    </svg>
  );
}
