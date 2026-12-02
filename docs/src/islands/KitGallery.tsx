/**
 * Every component and hook of the kit in one place: a living style guide and the target of the kit's
 * end-to-end tests. Served at /kit-gallery/ (not linked, not indexed).
 */
import { useEffect, useRef, useState } from 'react';
import {
  Button,
  ButtonRow,
  ExplorerFrame,
  Formula,
  Legend,
  PanelSection,
  Presets,
  Readout,
  Readouts,
  SERIES,
  Select,
  Slider,
  Stage,
  Toggle,
  Transport,
  useAnimationLoop,
  useHiDPICanvas,
  usePlayback,
  useReducedMotion,
  useSampler,
  useThemeColors,
  useWorker,
} from './kit';

const PRESETS = [
  { id: 'calm', label: 'Calm', hint: 'Two slow sine waves.', freq: 1.5, amp: 0.5, wave: 'sine' },
  { id: 'busy', label: 'Busy', hint: 'Six cycles, large amplitude.', freq: 6, amp: 0.9, wave: 'sine' },
  { id: 'saw', label: 'Sawtooth', hint: 'A ramp instead of a sine.', freq: 2, amp: 0.6, wave: 'saw' },
] as const;

const SPEC = { ink: '--stage-ink', a: SERIES[0], b: SERIES[1], grid: '--stage-grid' } as const;

export default function KitGallery() {
  const [freq, setFreq] = useState(2);
  const [amp, setAmp] = useState(0.6);
  const [wave, setWave] = useState<'sine' | 'saw'>('sine');
  const [trails, setTrails] = useState(true);
  const [preset, setPreset] = useState<(typeof PRESETS)[number]['id'] | null>(null);
  const [limit, setLimit] = useState(1_000_000);
  const [primes, setPrimes] = useState<number | null>(null);
  const playback = usePlayback({ autoplay: true });
  const reduced = useReducedMotion();
  const stageRef = useRef<HTMLDivElement | null>(null);
  const { ref, get2d, metricsRef, metrics } = useHiDPICanvas();
  const { colors, scheme, ready } = useThemeColors(SPEC);
  const phase = useRef(0);
  const frames = useRef(0);
  const worker = useWorker<{ n: number }, { primes: number }>(() => new Worker(new URL('./gallery.worker.ts', import.meta.url), { type: 'module' }));

  const draw = () => {
    const ctx = get2d();
    const { width, height } = metricsRef.current;
    if (!ctx || !ready) return;
    ctx.clearRect(0, 0, width, height);
    ctx.strokeStyle = colors.grid.css;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, height / 2);
    ctx.lineTo(width, height / 2);
    ctx.stroke();
    for (const [series, color, shift] of [[0, colors.a, 0], [1, colors.b, 1.2]] as const) {
      ctx.beginPath();
      for (let x = 0; x <= width; x += 2) {
        const u = (x / width) * Math.PI * 2 * freq + phase.current + shift;
        const v = wave === 'sine' ? Math.sin(u) : 2 * ((u / (2 * Math.PI)) % 1) - 1;
        const y = height / 2 - v * amp * height * 0.4 * (series === 0 ? 1 : 0.7);
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.lineWidth = trails ? 3 : 1.5;
      ctx.strokeStyle = color.css;
      ctx.stroke();
    }
    frames.current++;
    if (ref.current) ref.current.dataset.frames = String(frames.current);
  };

  const ticking = useAnimationLoop(
    ({ dt }) => {
      phase.current += dt * playback.speedRef.current * 2;
      draw();
    },
    { running: playback.playing, target: stageRef },
  );
  // Draw once more whenever something changes while paused.
  useEffect(() => {
    if (ticking) return;
    const id = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ticking, freq, amp, wave, trails, scheme, colors, ready, metrics]);

  const sampled = useSampler(() => ({ phase: phase.current, frames: frames.current }), { hz: 8, active: ticking });

  return (
    <ExplorerFrame
      title="Kit gallery"
      summary="Every component of the island toolkit, live."
      formulas={<Formula tex={String.raw`y(t) = A \sin\!\left(2\pi f\,x + \varphi(t)\right),\qquad \norm{\mathbf v}^2 = \sum_i v_i^2`} />}
      stage={
        <Stage label="Wave plot" aspect="16 / 9" narrowAspect="4 / 3" containerRef={stageRef} snapshotName="kit-gallery" overlay={reduced ? 'Reduced motion: paused until you press Play.' : undefined}>
          <canvas ref={ref} role="img" aria-label="Two travelling waves" data-testid="gallery-canvas" />
        </Stage>
      }
      transport={<Transport playing={playback.playing} onPlayPause={playback.toggle} onStep={() => { phase.current += 0.2; draw(); }} onReset={() => { phase.current = 0; draw(); }} speed={playback.speed} onSpeedChange={playback.setSpeed} />}
      hud={[
        { label: 'Phase', value: sampled.phase % (2 * Math.PI), decimals: 2, unit: 'rad' },
        { label: 'Frames drawn', value: String(sampled.frames) },
      ]}
      legend={
        <Legend
          items={[
            { label: 'Wave 1', color: `var(${SERIES[0]})` },
            { label: 'Wave 2', color: `var(${SERIES[1]})` },
          ]}
        />
      }
      controls={
        <>
          <Presets
            items={PRESETS.map(({ id, label, hint }) => ({ id, label, hint }))}
            value={preset}
            onChange={(id) => {
              const p = PRESETS.find((x) => x.id === id)!;
              setPreset(id);
              setFreq(p.freq);
              setAmp(p.amp);
              setWave(p.wave);
            }}
          />
          <PanelSection title="Wave">
            <Slider label="Frequency" tex="f" value={freq} onChange={(v) => { setPreset(null); setFreq(v); }} min={0.5} max={6} step={0.1} unit="cycles" />
            <Slider label="Amplitude" tex="A" value={amp} onChange={(v) => { setPreset(null); setAmp(v); }} min={0.05} max={1} step={0.01} hint="Fraction of the stage height." />
            <Select label="Shape" value={wave} onChange={(v) => { setPreset(null); setWave(v); }} options={[{ value: 'sine', label: 'Sine' }, { value: 'saw', label: 'Sawtooth' }]} />
          </PanelSection>
          <PanelSection title="Display" defaultOpen={false} summary={trails ? 'thick' : 'thin'}>
            <Toggle label="Thick lines" checked={trails} onChange={setTrails} />
          </PanelSection>
          <PanelSection title="Web Worker">
            <Slider label="Sieve limit" value={limit} onChange={setLimit} min={1000} max={20_000_000} step={1000} log decimals={0} />
            <ButtonRow>
              <Button onClick={() => worker.request<{ primes: number }>({ n: limit }).then((r) => setPrimes(r.primes))} disabled={!worker.ready}>
                Count primes
              </Button>
            </ButtonRow>
          </PanelSection>
        </>
      }
      readouts={
        <Readouts>
          <Readout label="Colour scheme" value={scheme} />
          <Readout label="Primes below n" value={primes === null ? 'not computed' : primes.toLocaleString('en-GB')} />
        </Readouts>
      }
      model={<Formula display tex={String.raw`y(t) = A \sin\!\left(2\pi f\,x + \varphi(t)\right)`} />}
      about="A frame, a stage, transport and a panel, as every explorer uses them. Edit this page to try a component."
      keys={[
        { keys: 'Space', action: 'Play or pause' },
        { keys: 'F', action: 'Full screen' },
      ]}
    />
  );
}
