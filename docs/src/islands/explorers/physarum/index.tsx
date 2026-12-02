/**
 * Physarum explorer: the agent-based slime-mould model (sense, steer, move, deposit, diffuse and decay)
 * of Math_Chaos/Physarum, with several species coupled through an attraction table. Hundreds of
 * thousands of agents run on the GPU (WebGL2 float textures); presets and palettes are the project's.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type KeyboardEvent as ReactKeyboardEvent } from 'react';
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
  Slider,
  Stage,
  Toggle,
  Transport,
  useAnimationLoop,
  useHiDPICanvas,
  usePlayback,
  useSampler,
  type ExplorerMeta,
  type ExplorerProps,
} from '../../kit';
import { Segmented } from '../_dynamics/Segmented';
import shared from '../_dynamics/shared.module.css';
import { useCoarsePointer } from '../_dynamics/useCoarsePointer';
import { NO_WEBGL, useGL2 } from '../_dynamics/useGL2';
import { MatrixEditor, type ClickMode } from '../particle-life/MatrixEditor';
import { PhysarumGPU } from './gpu';
import {
  CpuWorld,
  MAX_SPECIES,
  PALETTE_NAMES,
  PRESETS,
  TONES,
  fromPreset,
  namedPalette,
  presetStyle,
  randomModel,
  randomPalette,
  speciesRange,
  steadyMean,
  type Model,
  type Rgb,
  type TableKind,
  type ToneId,
} from './physarum';

export const meta: ExplorerMeta = {
  title: 'Physarum explorer',
  summary: 'Agents follow and leave chemical trails, and branching networks emerge between species.',
  aspect: '1 / 1',
};

const HINTS: Record<string, string> = {
  bloom: 'A disc of two species, one chasing the other.',
  cool: 'Fine, curling filaments in cool blues.',
  cyclones: 'Huge interlocking swirls from three repelling species.',
  'dot-grid': 'A nearly regular lattice of dots in two colours.',
  dunes: 'Broad streams that flow around each other.',
  maze: 'One species with wide sensors: a labyrinth.',
  network: 'One species: a fine polygonal transport network.',
  spots: 'One species whose network breaks into dots.',
  tangle: 'Four repelling species: a dense tangle.',
  untitled: 'A blue species chasing a gold one that flees.',
  veins: 'One species: large smooth cells.',
  weave: 'Three species in a cycle: repelled by the next, drawn to the previous.',
  whirlpools: 'Two repelling species: concentric rings and swirls.',
};

const SIDES = [192, 256, 384, 512] as const;
const SETTLE_STEPS = 140;

interface Look {
  palette: string;
  colors: Rgb[];
  background: Rgb;
}

function makeLook(palette: string, k: number, seed: number): Look {
  const p = palette === 'random' ? randomPalette(seed, k) : namedPalette(palette, k);
  return { palette, colors: p.colors, background: p.background };
}

export default function PhysarumExplorer(_props: ExplorerProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const { ref: canvasRef, metrics, metricsRef } = useHiDPICanvas({ maxDpr: 1.5 });
  const { rendererRef, status, version } = useGL2(canvasRef, (gl) => new PhysarumGPU(gl));
  const playback = usePlayback({ autoplay: true, speed: 2 });

  const initial = useMemo(() => {
    const m = fromPreset('weave', 256, 3);
    return m;
  }, []);
  const [presetId, setPresetId] = useState<string | null>('weave');
  const [side, setSide] = useState<number>(256);
  const [seed, setSeed] = useState(3);
  const [model, setModel] = useState<Model>(initial);
  const [loadKey, setLoadKey] = useState(0);
  const [palette, setPalette] = useState('random');
  const [look, setLook] = useState<Look>(() => makeLook('random', initial.species.length, 3));
  const [tone, setTone] = useState<ToneId>('gamma');
  const [level, setLevel] = useState(1);
  const [auto, setAuto] = useState(true);
  const [glow, setGlow] = useState(0);
  const [table, setTable] = useState<TableKind>('uniform');
  const [editing, setEditing] = useState(0);
  const [brush, setBrush] = useState<'paint' | 'erase' | 'off'>('paint');
  const [brushSpecies, setBrushSpecies] = useState(0);
  const [brushRadius, setBrushRadius] = useState(10);
  const [clickMode, setClickMode] = useState<ClickMode>('add');
  const [note, setNote] = useState('');
  const [settling, setSettling] = useState(false);
  const [stepCount, setStepCount] = useState(0);

  const steps = useRef(0);
  const fps = useRef(60);
  const modelRef = useRef(model);
  modelRef.current = model;
  const styleRef = useRef({ look, tone, level, glow, auto });
  styleRef.current = { look, tone, level, glow, auto };
  const settleToken = useRef(0);
  const lastLevel = useRef(0);
  const lastLoaded = useRef<Model | null>(null);

  const k = model.species.length;

  const render = useCallback(() => {
    const r = rendererRef.current;
    const m = metricsRef.current;
    if (!r || !r.model || m.width === 0) return;
    const s = styleRef.current;
    r.render(m.pixelWidth, m.pixelHeight, { colors: s.look.colors, background: s.look.background, tone: s.tone, level: s.level, auto: s.auto, glow: s.glow });
  }, [metricsRef, rendererRef]);

  // Settle: run the first steps in chunks so a slow GPU stays responsive (and a static picture exists when paused).
  const settle = useCallback(
    (total: number) => {
      const token = ++settleToken.current;
      let done = 0;
      setSettling(true);
      const chunk = () => {
        if (token !== settleToken.current) return;
        const r = rendererRef.current;
        if (!r) return;
        const n = Math.min(10, total - done);
        r.step(n);
        done += n;
        steps.current += n;
        if (styleRef.current.auto && (done % 30 === 0 || done >= total)) r.autoLevel();
        render();
        if (done < total) requestAnimationFrame(chunk);
        else {
          setSettling(false);
          setStepCount(steps.current);
        }
      };
      requestAnimationFrame(chunk);
    },
    [render, rendererRef],
  );

  // (Re)load the world when the model's identity changes; edits of the rules do not move the agents.
  useEffect(() => {
    const r = rendererRef.current;
    if (!r || status !== 'ready') return;
    r.load(modelRef.current);
    lastLoaded.current = modelRef.current;
    lastLevel.current = 0;
    steps.current = 0;
    setStepCount(0);
    if (!playback.playingRef.current) settle(SETTLE_STEPS);
    else {
      settleToken.current++;
      setSettling(false);
      render();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadKey, status, version]);

  useEffect(() => {
    const r = rendererRef.current;
    if (!r || !r.model || lastLoaded.current === model) return;
    r.updateRules(model);
    render();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model]);

  useEffect(() => {
    if (metrics.width > 0) render();
  }, [metrics.pixelWidth, metrics.pixelHeight, look, tone, level, glow, auto, render]);

  const ticking = useAnimationLoop(
    ({ dt }) => {
      const r = rendererRef.current;
      if (!r) return;
      fps.current += (1 / Math.max(dt, 1e-3) - fps.current) * 0.08;
      const n = Math.max(1, Math.round(playback.speedRef.current));
      r.step(n);
      steps.current += n;
      if (styleRef.current.auto && (steps.current - lastLevel.current >= 24 || lastLevel.current === 0)) {
        lastLevel.current = steps.current;
        r.autoLevel();
      }
      render();
    },
    { running: playback.playing && status === 'ready' && !settling, target: stageRef },
  );

  const sample = useSampler(() => ({ steps: steps.current, fps: fps.current }), { hz: 4, active: ticking, deps: [stepCount, loadKey] });

  // ---- choosing a model ------------------------------------------------------------------------------
  const startModel = useCallback((m: Model, id: string | null, palName: string, toneId: ToneId, newSeed: number) => {
    setPresetId(id);
    setModel(m);
    setSeed(newSeed);
    setPalette(palName);
    setTone(toneId);
    setLook(makeLook(palName, m.species.length, newSeed));
    setEditing(0);
    setBrushSpecies(0);
    setLoadKey((v) => v + 1);
    lastLoaded.current = null;
  }, []);

  const pickPreset = (id: string) => {
    const style = presetStyle(id);
    startModel(fromPreset(id, side, seed), id, style.palette, style.tone, seed);
    setNote(`Preset ${id}.`);
  };
  const newRandom = () => {
    const s = seed + 1;
    startModel(randomModel(s, side, 0, table), null, 'random', 'gamma', s);
    setNote(`Random model, seed ${s}: ${modelRef.current.species.length} species.`);
  };
  const restart = () => {
    setLoadKey((v) => v + 1);
    lastLoaded.current = null;
    setNote('Agents placed again from the same seed.');
  };
  const changeSide = (s: number) => {
    setSide(s);
    const next = presetId ? fromPreset(presetId, s, seed) : randomModel(seed, s, k, table);
    setModel(next);
    setLoadKey((v) => v + 1);
    lastLoaded.current = null;
  };
  const changePalette = (name: string) => {
    setPalette(name);
    setLook(makeLook(name, k, seed));
  };
  const shuffleColours = () => {
    setLook((l) => ({ ...l, colors: [...l.colors.slice(1), l.colors[0]!] }));
  };

  const editSpecies = (key: 'senseAngle' | 'senseReach' | 'turnAngle' | 'speed' | 'decay') => (v: number) => {
    setPresetId(null);
    setModel((m) => ({ ...m, species: m.species.map((s, i) => (i === editing ? { ...s, [key]: v } : s)) }));
  };
  const editCoupling = (row: number, col: number, value: number) => {
    setPresetId(null);
    setModel((m) => {
      const c = m.coupling.slice();
      c[row * k + col] = value;
      return { ...m, coupling: c };
    });
  };

  // ---- the brush ---------------------------------------------------------------------------------------
  const painting = useRef(false);
  const paintAt = (e: ReactPointerEvent<HTMLCanvasElement>, erase: boolean) => {
    const r = rendererRef.current;
    if (!r || !r.model) return;
    const b = e.currentTarget.getBoundingClientRect();
    const s = Math.min(b.width, b.height);
    const u = (e.clientX - b.left - (b.width - s) / 2) / s;
    const v = (e.clientY - b.top - (b.height - s) / 2) / s;
    const cells = r.model.side;
    r.paint(u * cells, (1 - v) * cells, (brushRadius / 256) * cells * 0.5 + 1, brushSpecies, erase ? 0 : 6, erase);
    if (!playback.playingRef.current) render();
  };
  const onPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (brush === 'off') return;
    e.currentTarget.setPointerCapture(e.pointerId);
    painting.current = true;
    paintAt(e, brush === 'erase' || e.shiftKey || e.button === 2);
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (painting.current) paintAt(e, brush === 'erase' || e.shiftKey || (e.buttons & 2) !== 0);
  };
  const onPointerUp = () => {
    painting.current = false;
  };
  const onKeyDown = (e: ReactKeyboardEvent<HTMLCanvasElement>) => {
    const table: Record<string, () => void> = { ' ': playback.toggle, r: restart, n: newRandom, p: () => changePalette(PALETTE_NAMES[(Math.max(0, PALETTE_NAMES.indexOf(palette)) + 1) % PALETTE_NAMES.length]!) };
    const h = table[e.key.toLowerCase() === ' ' ? ' ' : e.key.toLowerCase()];
    if (h) {
      e.preventDefault();
      h();
    }
  };

  const sp = model.species[Math.min(editing, k - 1)]!;
  const agents = PhysarumGPU.agentSide(model.agents) ** 2;
  const means = model.species.map((s, i) => {
    const [lo, hi] = speciesRange(i, k, agents);
    return steadyMean(s.decay, hi - lo, model.side * model.side);
  });
  const coarse = useCoarsePointer();
  const brushLabel = brush === 'paint' ? 'Paint' : brush === 'erase' ? 'Erase' : 'Off';
  const overlay =
    status === 'unsupported' || status === 'failed'
      ? NO_WEBGL
      : settling
        ? 'Growing the network…'
        : !playback.playing
          ? 'Paused'
          : coarse && brush !== 'off'
            ? 'Drag to paint trail. Scroll from outside the picture.'
            : undefined;

  return (
    <ExplorerFrame
      title={meta.title}
      summary={meta.summary}
      stage={
        <Stage
          label="Physarum: slime-mould trails of several species on a torus"
          containerRef={stageRef}
          className={shared.plate}
          aspect="1 / 1"
          maxHeight="80vh"
          touch={brush === 'off' ? 'scroll' : 'capture'}
          snapshotName={`physarum-${presetId ?? 'random'}`}
          overlay={overlay}
        >
          <canvas
            ref={canvasRef}
            className={`${shared.canvas} ${brush === 'off' ? '' : shared.crosshair}`}
            role="img"
            tabIndex={0}
            aria-label={`${k} species of ${agents.toLocaleString('en-GB')} agents leaving trails. Drag over the picture to paint trail, or erase it with Shift.`}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onContextMenu={(e) => e.preventDefault()}
            onKeyDown={onKeyDown}
          />
        </Stage>
      }
      transport={
        <Transport
          playing={playback.playing}
          onPlayPause={playback.toggle}
          onStep={() => {
            rendererRef.current?.step(1);
            steps.current += 1;
            setStepCount(steps.current);
            render();
          }}
          onReset={restart}
          speed={playback.speed}
          onSpeedChange={playback.setSpeed}
          speeds={[1, 2, 4, 8]}
          subject="simulation"
        />
      }
      hud={[
        { label: 'Step', value: sample.steps.toLocaleString('en-GB') },
        { label: 'Agents', value: agents.toLocaleString('en-GB') },
        { label: 'Frame rate', value: sample.fps, decimals: 0, unit: 'fps' },
      ]}
      formulas={<Formula tex={String.raw`S_i = \sum_j A_{ij}\,\dfrac{T_j}{m_j},\qquad \mathbf p \leftarrow \mathbf p + v\,\mathbf d,\qquad T_s \leftarrow \lambda_s\,B(T_s + \text{deposit})`} />}
      controls={
        <>
          <Presets
            label="Presets"
            items={PRESETS.map((p) => ({ id: p.id, label: p.id, hint: HINTS[p.id] ?? p.description }))}
            value={presetId}
            onChange={pickPreset}
          />
          <PanelSection title="Species" summary={`Species ${'ABCD'[editing]}`}>
            <Select label="Species to edit" value={editing} options={model.species.map((_, i) => ({ value: i, label: `Species ${'ABCD'[i]}` }))} onChange={setEditing} />
            <Slider label="Sensor angle" tex="\alpha" value={sp.senseAngle} onChange={editSpecies('senseAngle')} min={5} max={90} step={0.5} unit="°" decimals={1} />
            <Slider label="Sensor distance" tex="\delta" value={sp.senseReach} onChange={editSpecies('senseReach')} min={1} max={40} step={0.5} unit="cells" decimals={1} />
            <Slider label="Turn angle" tex="\theta" value={sp.turnAngle} onChange={editSpecies('turnAngle')} min={1} max={90} step={0.5} unit="°" decimals={1} />
            <Slider label="Step length" tex="v" value={sp.speed} onChange={editSpecies('speed')} min={0.25} max={6} step={0.05} unit="cells" decimals={2} />
            <Slider label="Decay" tex="\lambda" value={sp.decay} onChange={editSpecies('decay')} min={0.3} max={0.995} step={0.005} decimals={3} />
          </PanelSection>
          <PanelSection title="Attraction" defaultOpen={false} summary={`${k} × ${k}`}>
            <MatrixEditor
              matrix={model.coupling}
              types={k}
              colors={look.colors}
              mode={clickMode}
              onEdit={editCoupling}
              caption="Attraction table: the row species is attracted to (positive) or repelled by (negative) the trail of the column species"
              help="The row species follows (+) or avoids (−) the column species' trail."
            />
            <Segmented
              label="A click on a cell changes it by"
              value={clickMode}
              options={[
                { value: 'add', label: '+0.2' },
                { value: 'subtract', label: '−0.2' },
                { value: 'zero', label: 'Zero' },
              ]}
              onChange={setClickMode}
            />
          </PanelSection>
          <PanelSection title="World" defaultOpen={false} summary={`${side} × ${side}`}>
            <Select label="Grid size" value={side} options={SIDES.map((s) => ({ value: s, label: `${s} × ${s} cells, ${((4 * s * s) / 1000).toFixed(0)}k agents` }))} onChange={changeSide} hint="Smaller is faster on weak graphics hardware." />
            <Select label="Random attraction table" value={table} options={[{ value: 'uniform', label: 'Uniform: 1 on the diagonal, [-1, 0.25] elsewhere' }, { value: 'gaussian', label: 'Gaussian: N(1, 0.25) and N(-1, 0.25)' }]} onChange={setTable} />
            <ButtonRow>
              <Button size="sm" variant="primary" onClick={newRandom} aria-keyshortcuts="N">
                New random model
              </Button>
              <Button size="sm" onClick={restart} aria-keyshortcuts="R">
                Restart agents
              </Button>
            </ButtonRow>
            <p role="status" aria-live="polite" className={shared.note}>
              {note}
            </p>
          </PanelSection>
          <PanelSection title="Style" defaultOpen={false} summary={palette}>
            <Select label="Palette" value={palette} options={[{ value: 'random', label: 'random' }, ...PALETTE_NAMES.map((n) => ({ value: n, label: n }))]} onChange={changePalette} />
            <Select label="Tone curve" value={tone} options={TONES.map((t) => ({ value: t, label: t }))} onChange={setTone} />
            <Toggle label="Auto-level" checked={auto} onChange={setAuto} hint="Off: fixed levels, full brightness at four times the mean." />
            <Slider label="Brightness range" value={level} onChange={setLevel} min={0.4} max={4} step={0.05} decimals={2} />
            <Slider label="Glow" value={glow} onChange={setGlow} min={0} max={2} step={0.05} decimals={2} />
            <ButtonRow>
              <Button size="sm" onClick={shuffleColours}>
                Shuffle colours
              </Button>
            </ButtonRow>
          </PanelSection>
          <PanelSection title="Brush" defaultOpen={false} summary={brushLabel}>
            <Select label="Dragging on the picture" value={brush} options={[{ value: 'paint', label: 'Paints trail (Shift erases)' }, { value: 'erase', label: 'Erases trail' }, { value: 'off', label: 'Does nothing' }]} onChange={setBrush} />
            <Select label="Painted species" value={brushSpecies} options={model.species.map((_, i) => ({ value: i, label: `Species ${'ABCD'[i]}` }))} onChange={setBrushSpecies} />
            <Slider label="Brush size" value={brushRadius} onChange={setBrushRadius} min={3} max={40} step={1} decimals={0} unit="px" />
          </PanelSection>
        </>
      }
      readouts={
        <Readouts label="Live values">
          <Readout label="Steps per frame" value={Math.max(1, Math.round(playback.speed))} decimals={0} note={`${model.side} × ${model.side} grid, ${(agents / (model.side * model.side)).toFixed(0)} agents per cell`} />
          <Readout label="Steady mean trail" tex="m_j" value={means.map((m) => m.toFixed(1)).join(', ')} note="per species; shown in units of 4 m_j" />
        </Readouts>
      }
      model={
        <>
          <p className={shared.formulaCaption}>What species i senses from the trails T_j, normalised by the steady-state mean m_j.</p>
          <div className={shared.formulaRow} role="group" aria-label="Sensing" tabIndex={0}>
            <Formula tex={String.raw`S_i = \sum_j A_{ij}\,\dfrac{T_j}{m_j},\qquad m_j = \dfrac{\lambda_j\,n_j}{(1-\lambda_j)\,W H}`} />
          </div>
          <p className={shared.formulaCaption}>One step: sense F, L, R, steer, move, deposit, diffuse.</p>
          <div className={shared.formulaRow} role="group" aria-label="One step" tabIndex={0}>
            <Formula tex={String.raw`\mathbf p \leftarrow \mathbf p + v\,\mathbf d,\qquad T_s \leftarrow \lambda_s\,B^{k}(T_s + \text{deposit}),\qquad \text{turn by } \pm\theta \text{ towards the larger of } L, R`} />
          </div>
        </>
      }
      about={`Each step an agent samples the combined trail ahead, ahead-left and ahead-right, turns towards the stronger side, moves and adds its species' trail. The trail is blurred by a 3 × 3 box filter and multiplied by λ, so a species' total tends to λn/(1−λ). Up to ${MAX_SPECIES} species share the world, coupled by the attraction table.`}
      keys={[
        { keys: 'Drag', action: 'Paint trail' },
        { keys: ['Shift', 'Right-drag'], action: 'Erase trail' },
        { keys: 'Space', action: 'Play or pause' },
        { keys: 'R', action: 'Restart the agents' },
        { keys: 'N', action: 'New random model' },
        { keys: 'P', action: 'Next palette' },
        { keys: 'F', action: 'Full screen' },
      ]}
    />
  );
}

// ---- static picture shown before the explorer loads (rendered on the server) --------------------

/** A small CPU run of the weave preset, drawn as blocks of three colours. */
export function Fallback() {
  const side = 40;
  const model = fromPreset('weave', side, 3);
  const world = new CpuWorld({ ...model, agents: 4 * side * side });
  for (let i = 0; i < 90; i++) world.step();
  const k = model.species.length;
  const pal = namedPalette('aurora', k);
  const paths: { d: string; fill: string; opacity: number }[] = [];
  for (let s = 0; s < k; s++) {
    const mean = steadyMean(model.species[s]!.decay, 4 * side * side / k, side * side);
    for (const [lo, hi, opacity] of [[0.5, 1.2, 0.35], [1.2, 2.2, 0.65], [2.2, Infinity, 0.95]] as const) {
      let d = '';
      for (let y = 0; y < side; y++)
        for (let x = 0; x < side; x++) {
          const t = world.trails[s]![y * side + x]! / (4 * mean) * 4;
          if (t >= lo && t < hi) d += `M${x} ${side - 1 - y}h1v1h-1z`;
        }
      const c = pal.colors[s]!;
      if (d) paths.push({ d, fill: `rgb(${Math.round(c[0] * 255)} ${Math.round(c[1] * 255)} ${Math.round(c[2] * 255)})`, opacity });
    }
  }
  return (
    <svg className={shared.fallbackSvg} viewBox={`0 0 ${side} ${side}`} preserveAspectRatio="xMidYMid slice" role="img" aria-label="Three species of slime-mould agents leaving interleaved trails in green, blue and violet">
      <rect width={side} height={side} fill="var(--stage-bg)" style={{ colorScheme: 'dark' }} />
      {paths.map((p, i) => (
        <path key={i} d={p.d} fill={p.fill} fillOpacity={p.opacity} />
      ))}
    </svg>
  );
}
