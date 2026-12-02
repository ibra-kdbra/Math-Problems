/**
 * Shared shell of the swarm explorers (firefly, flower pollination): a population moving on a 2D
 * benchmark landscape drawn as a heat map, the best-so-far chart in the panel's Values section, and the
 * landscape and display controls. The algorithm itself is an engine object supplied by the explorer.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ExplorerFrame,
  Formula,
  PanelSection,
  Readout,
  Readouts,
  Select,
  Stage,
  Toggle,
  Transport,
  useAnimationLoop,
  usePlayback,
  useReducedMotion,
  useSampler,
  type KeyHint,
} from '../../kit';
import algo from './algo.module.css';
import { LANDSCAPES, heatMap, landscapeById, type Landscape, type LandscapeId } from './landscape';
import { fitPlot } from './layout';
import { LineChart, type ChartSeries } from './LineChart';
import { ChartBlock } from './Segmented';
import { StageKey, type KeyItem } from './StageKey';
import type { SwarmEngine } from './swarm';
import { useDrawn } from './useDrawn';
import { Scroller } from './Scroller';

export type { SwarmEngine };

export interface SwarmExplorerProps<E extends SwarmEngine> {
  title: string;
  summary: string;
  create: (landscape: Landscape, seed: number) => E;
  /** Pushes the live parameters into the engine; called after every render. */
  sync: (engine: E) => void;
  /** A change starts a new run (population size, ...). */
  restartKey: string;
  maxGenerations: number;
  /** Generations per second at speed 1. */
  rate: number;
  /** The governing move, one line (a <Formula>). */
  formula: ReactNode;
  /** The Model section: the moves in more detail. */
  model: ReactNode;
  /** Preset chips (a <Presets>), first in the panel. */
  presets: ReactNode;
  /** The essential parameters: sliders of the open "Swarm" section. */
  parameters: ReactNode;
  /** Extra rows for the Values section. */
  extraValues?: ReactNode;
  about: string;
  /** Colours of the move kinds 1, 2, ... (CSS custom properties) and their key labels. */
  kinds?: readonly { color: string; label: string }[];
  defaultLandscape?: LandscapeId;
  snapshotName: string;
  stageLabel: string;
  /** Pre-roll for reduced motion, in generations. */
  preroll?: number;
  /** Name of what moves, for the transport's labels ("swarm"). */
  subject?: string;
}

const SPEC = { ink: '--stage-ink', muted: '--stage-ink-muted', edge: '--stage-edge', best: '--domain-5', k1: '--domain-1', k2: '--domain-2', k3: '--domain-3', reject: '--domain-8' } as const;
const GEN_INDEX = Float64Array.from({ length: 20002 }, (_, i) => i);
const KEYS: KeyHint[] = [{ keys: 'F', action: 'Full screen' }];

export function SwarmExplorer<E extends SwarmEngine>(p: SwarmExplorerProps<E>) {
  const reduced = useReducedMotion();
  const [landscapeId, setLandscapeId] = useState<LandscapeId>(p.defaultLandscape ?? 'rastrigin');
  const [seed, setSeed] = useState(1);
  const [showMinima, setShowMinima] = useState(true);
  const [showMoves, setShowMoves] = useState(true);
  const [nonce, setNonce] = useState(0);
  const playback = usePlayback({ autoplay: true });
  const stageRef = useRef<HTMLDivElement | null>(null);
  const landscape = landscapeById(landscapeId);

  const engine = useMemo(() => {
    const e = p.create(landscape, seed);
    p.sync(e);
    if (reduced) for (let g = 0; g < (p.preroll ?? 60); g++) e.step();
    return e;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [landscape, seed, p.restartKey]);
  const engineRef = useRef(engine);
  engineRef.current = engine;
  p.sync(engine);
  useEffect(() => setNonce((n) => n + 1), [engine]);

  const heatCache = useRef<{ key: string; canvas: HTMLCanvasElement } | null>(null);
  const flags = useRef({ showMinima, showMoves });
  flags.current = { showMinima, showMoves };

  const { ref, redraw } = useDrawn(
    SPEC,
    (ctx, w, h, c, scheme) => {
      const e = engineRef.current;
      const l = landscape;
      const left = 46;
      const aspect = (l.upper[0] - l.lower[0]) / (l.upper[1] - l.lower[1]);
      const { x: ox, y: oy, w: pw, h: ph } = fitPlot(w, h, aspect, { left, right: 14, top: 14, bottom: 30, hud: 3 });
      const sx = (x: number) => ox + ((x - l.lower[0]) / (l.upper[0] - l.lower[0])) * pw;
      const sy = (y: number) => oy + (1 - (y - l.lower[1]) / (l.upper[1] - l.lower[1])) * ph;

      const gw = 240;
      const gh = Math.max(40, Math.round(gw / aspect));
      const key = `${l.id}|${scheme}`;
      if (!heatCache.current || heatCache.current.key !== key) {
        const hm = heatMap(l, gw, gh, scheme === 'dark');
        const cv = document.createElement('canvas');
        cv.width = hm.width;
        cv.height = hm.height;
        const id = new ImageData(hm.pixels as Uint8ClampedArray<ArrayBuffer>, hm.width, hm.height);
        cv.getContext('2d')!.putImageData(id, 0, 0);
        heatCache.current = { key, canvas: cv };
      }
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(heatCache.current.canvas, ox, oy, pw, ph);
      ctx.strokeStyle = c.edge.css;
      ctx.lineWidth = 1;
      ctx.strokeRect(ox + 0.5, oy + 0.5, pw, ph);

      // Axes.
      ctx.fillStyle = c.muted.css;
      ctx.font = '12px JetBrains Mono Variable, ui-monospace, monospace';
      ctx.textBaseline = 'top';
      ctx.textAlign = 'left';
      const fmt = (v: number) => String(+v.toPrecision(4));
      ctx.fillText(fmt(l.lower[0]), ox, oy + ph + 6);
      ctx.textAlign = 'right';
      ctx.fillText(fmt(l.upper[0]), ox + pw, oy + ph + 6);
      ctx.textAlign = 'center';
      ctx.font = 'italic 13px "Source Serif 4 Variable", Georgia, serif';
      ctx.fillText('x₁', ox + pw / 2, oy + ph + 6);
      ctx.font = '12px JetBrains Mono Variable, ui-monospace, monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      ctx.fillText(fmt(l.lower[1]), ox - 6, oy + ph);
      ctx.textBaseline = 'top';
      ctx.fillText(fmt(l.upper[1]), ox - 6, oy);
      ctx.textBaseline = 'middle';
      ctx.font = 'italic 13px "Source Serif 4 Variable", Georgia, serif';
      ctx.fillText('x₂', ox - 6, oy + ph / 2);

      ctx.save();
      ctx.beginPath();
      ctx.rect(ox, oy, pw, ph);
      ctx.clip();
      if (flags.current.showMinima) {
        for (const [mx, my] of l.minima) {
          const x = sx(mx);
          const y = sy(my);
          ctx.beginPath();
          ctx.moveTo(x - 6, y);
          ctx.lineTo(x + 6, y);
          ctx.moveTo(x, y - 6);
          ctx.lineTo(x, y + 6);
          ctx.lineWidth = 4;
          ctx.strokeStyle = 'rgba(8,10,16,0.7)';
          ctx.stroke();
          ctx.lineWidth = 1.75;
          ctx.strokeStyle = 'rgba(255,255,255,0.95)';
          ctx.stroke();
        }
      }
      const kindColours = [c.k1, c.k2, c.k3];
      if (flags.current.showMoves) {
        ctx.lineWidth = 1.3;
        for (let i = 0; i < e.n; i++) {
          const kd = e.kind[i]!;
          if (kd === 0 || kd === 255) continue;
          ctx.strokeStyle = (kindColours[kd - 1] ?? c.k1).alpha(0.95);
          ctx.beginPath();
          ctx.moveTo(sx(e.prev[2 * i]!), sy(e.prev[2 * i + 1]!));
          ctx.lineTo(sx(e.x[2 * i]!), sy(e.x[2 * i + 1]!));
          ctx.stroke();
        }
      }
      for (let i = 0; i < e.n; i++) {
        const x = sx(e.x[2 * i]!);
        const y = sy(e.x[2 * i + 1]!);
        const g = e.glow[i]!;
        ctx.beginPath();
        ctx.arc(x, y, 3 + 2 * g, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255,255,255,${0.55 + 0.45 * g})`;
        ctx.fill();
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = 'rgba(8,10,16,0.85)';
        ctx.stroke();
      }
      // Best so far.
      const bx = sx(e.best.x);
      const by = sy(e.best.y);
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = 'rgba(255,255,255,0.95)';
      ctx.beginPath();
      ctx.arc(bx, by, 8.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.lineWidth = 2;
      ctx.strokeStyle = c.best.css;
      ctx.beginPath();
      ctx.arc(bx, by, 8.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    },
    [engine, nonce, showMinima, showMoves, landscape],
  );

  const clock = useRef(0);
  const ticking = useAnimationLoop(
    ({ dt }) => {
      const e = engineRef.current;
      clock.current += p.rate * playback.speedRef.current * dt;
      let k = Math.floor(clock.current);
      clock.current -= k;
      while (k-- > 0 && e.gen < p.maxGenerations) e.step();
      redraw();
      if (e.gen >= p.maxGenerations) playback.setPlaying(false);
    },
    { running: playback.playing, target: stageRef },
  );

  const restart = useCallback(() => {
    setSeed((s) => s + 1);
    clock.current = 0;
    playback.setPlaying(!reduced);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduced]);
  const stepOnce = () => {
    engineRef.current.step();
    setNonce((n) => n + 1);
  };

  const live = useSampler(
    () => {
      const e = engineRef.current;
      return { gen: e.gen, f: e.best.f, x: e.best.x, y: e.best.y, nfev: e.nfev, len: e.bestHistory.length };
    },
    { hz: 8, active: ticking, deps: [nonce, engine] },
  );

  const floor = 1e-12;
  const series: ChartSeries[] = useMemo(() => {
    const err = (v: number) => Math.max(floor, v - landscape.min);
    return [
      { id: 'best', label: 'best so far', color: '--domain-5', xs: GEN_INDEX, ys: engine.bestHistory.map(err), count: engine.bestHistory.length, width: 2.4 },
      { id: 'mean', label: 'mean of the population', color: '--stage-ink-muted', xs: GEN_INDEX, ys: engine.meanHistory.map(err), count: engine.meanHistory.length, dashed: true, width: 1.4 },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, landscape, live.len]);

  const maxGen = Math.max(20, Math.min(p.maxGenerations, Math.ceil((live.gen + 1) / 50) * 50));
  const error = Math.max(0, live.f - landscape.min);
  const finished = live.gen >= p.maxGenerations;

  const key: KeyItem[] = [
    { color: '#ffffff', mark: 'dot', outline: true, label: 'Individual' },
    { color: 'var(--domain-5)', mark: 'ring', outline: true, label: 'Best so far' },
    ...(p.kinds ?? []).map((k) => ({ color: `var(${k.color})`, mark: 'line' as const, label: k.label })),
    { color: '#ffffff', mark: 'cross', outline: true, label: 'Known minimum' },
  ];

  return (
    <ExplorerFrame
      title={p.title}
      summary={p.summary}
      formulas={p.formula}
      stage={
        <Stage
          label={p.stageLabel}
          containerRef={stageRef}
          aspect="4 / 3"
          narrowAspect="4 / 5"
          snapshotName={p.snapshotName}
          overlay={finished && !playback.playing ? 'Finished: press Restart.' : undefined}
        >
          <canvas ref={ref} className={algo.canvas} role="img" aria-label={`${p.stageLabel} on the ${landscape.name} landscape. Bright regions are low function values.`} />
        </Stage>
      }
      transport={
        <Transport
          playing={playback.playing}
          onPlayPause={() => {
            if (!playback.playing && engineRef.current.gen >= p.maxGenerations) restart();
            else playback.toggle();
          }}
          onStep={stepOnce}
          onReset={restart}
          speed={playback.speed}
          onSpeedChange={playback.setSpeed}
          speeds={[0.25, 0.5, 1, 2, 4, 8, 16]}
          subject={p.subject ?? 'swarm'}
        />
      }
      hud={[
        { label: 'Generation', value: `${live.gen} of ${p.maxGenerations}` },
        { label: 'Best value', value: live.f.toPrecision(6) },
        { label: 'Error', value: error.toExponential(2) },
      ]}
      legend={<StageKey items={key} />}
      controls={
        <>
          {p.presets}
          <PanelSection title="Landscape" summary={landscape.name}>
            <Select label="Test function" value={landscapeId} options={LANDSCAPES.map((l) => ({ value: l.id, label: l.name }))} onChange={(v) => setLandscapeId(v)} />
          </PanelSection>
          <PanelSection title="Swarm">{p.parameters}</PanelSection>
          <PanelSection title="Display" defaultOpen={false} summary={showMinima && showMoves ? 'all' : 'some hidden'}>
            <Toggle label="Known minima" checked={showMinima} onChange={setShowMinima} />
            <Toggle label="Last moves" checked={showMoves} onChange={setShowMoves} />
          </PanelSection>
        </>
      }
      readouts={
        <>
          <Readouts label="Run">
            <Readout label="Best position" value={`(${live.x.toFixed(3)}, ${live.y.toFixed(3)})`} />
            <Readout label="Function evaluations" value={String(live.nfev)} />
            <Readout label="Known minimum" value={landscape.min.toPrecision(5)} />
            {p.extraValues}
          </Readouts>
          <ChartBlock title="Error of the best value (solid) and the population mean (dashed) against generation, log scale">
            <LineChart
              series={series}
              version={live.len + nonce}
              xLabel="generation"
              yLabel="f − f_min"
              yScale="log"
              xDomain={[0, maxGen]}
              ariaLabel="Chart of the best objective value found so far and the population mean against the generation, on a logarithmic scale"
              height="11rem"
            />
          </ChartBlock>
        </>
      }
      model={
        <>
          {p.model}
          <p className={algo.formulaCaption}>Landscape: {landscape.name}</p>
          <Scroller className={algo.formulaRow} label="Landscape formula, scrollable">
            <Formula tex={landscape.tex} display />
          </Scroller>
          <p className={algo.note}>{landscape.note}</p>
        </>
      }
      about={p.about}
      keys={KEYS}
    />
  );
}
