/**
 * Gravity particles explorer: tens of thousands of particles pulled to the pointer by the project's
 * inverse-distance law, slowed by friction and wrapped round the edges of an 800 x 800 world.
 */
import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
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
  useSampler,
  useThemeColors,
  type ExplorerMeta,
  type ExplorerProps,
} from '../../kit';
import shared from '../_dynamics/shared.module.css';
import { useCoarsePointer } from '../_dynamics/useCoarsePointer';
import { NO_WEBGL, useGL2 } from '../_dynamics/useGL2';
import { DEFAULT_FRICTION, DEFAULT_PULL, MAX_PARTICLES, MAX_TIME_SCALE, MIN_DIST, Swarm, WORLD, autopilot } from './gravity';
import { SwarmRenderer } from './render';

export const meta: ExplorerMeta = {
  title: 'Gravity particles explorer',
  summary: 'Particles pulled towards the pointer with acceleration k / r, slowed by friction and wrapped round the edges. Move the pointer to stir them.',
  aspect: '1 / 1',
};

interface Preset {
  id: string;
  name: string;
  hint: string;
  pull: number;
  friction: number;
}

const PRESETS: Preset[] = [
  { id: 'classic', name: 'Classic', hint: 'The project law: k = 1, friction 0.99.', pull: DEFAULT_PULL, friction: DEFAULT_FRICTION },
  { id: 'orbits', name: 'Orbits', hint: 'No friction: particles circle the pointer for ever.', pull: 1, friction: 1 },
  { id: 'cloud', name: 'Cloud', hint: 'Heavy friction: a dense cloud settles on the pointer.', pull: 1, friction: 0.95 },
  { id: 'streams', name: 'Streams', hint: 'A strong pull flings particles into long streams.', pull: 4, friction: 0.995 },
];

const SPEC = { ink: '--stage-ink', s0: SERIES[0], s1: SERIES[1] } as const;
const SPEEDS = [0.25, 0.5, 1, 2] as const;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const unit = (c: { r: number; g: number; b: number }): [number, number, number] => [c.r / 255, c.g / 255, c.b / 255];

export default function GravityExplorer(_props: ExplorerProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const { ref: canvasRef, metrics, metricsRef } = useHiDPICanvas();
  const theme = useThemeColors(SPEC);
  const themeRef = useRef(theme);
  themeRef.current = theme;
  const { rendererRef, status, version } = useGL2(canvasRef, (gl) => new SwarmRenderer(gl), { alpha: true, premultipliedAlpha: true });
  const playback = usePlayback({ autoplay: true });

  const [preset, setPreset] = useState<string | null>('classic');
  const [count, setCount] = useState(60000);
  const [pullK, setPullK] = useState(DEFAULT_PULL);
  const [friction, setFriction] = useState(DEFAULT_FRICTION);
  const [style, setStyle] = useState<'ink' | 'speed'>('speed');
  const [glow, setGlow] = useState(false);
  const [autopilotOn, setAutopilotOn] = useState(true);
  const [repel, setRepel] = useState(false);
  const [dotSize, setDotSize] = useState(1);
  const [nonce, setNonce] = useState(0);

  const swarm = useRef<Swarm | null>(null);
  if (!swarm.current) swarm.current = new Swarm(count);
  const target = useRef({ x: WORLD / 2, y: WORLD / 2, lastInput: -1e9, down: false, manual: false });
  const clock = useRef(0);
  const frameMs = useRef(0);
  const fps = useRef(60);
  const stats = useRef({ meanSpeed: 0, near: 0, sampled: 1 });
  const cfg = useRef({ pullK, friction, style, glow, autopilotOn, repel, dotSize, count });
  cfg.current = { pullK, friction, style, glow, autopilotOn, repel, dotSize, count };

  const attractor = useCallback((): [number, number] => {
    const t = target.current;
    const idle = clock.current - t.lastInput > 2.5;
    if (cfg.current.autopilotOn && (idle || (!t.manual && t.lastInput < -1e8))) return autopilot(clock.current);
    return [t.x, t.y];
  }, []);

  const render = useCallback(() => {
    const r = rendererRef.current;
    const m = metricsRef.current;
    const th = themeRef.current;
    if (!r || m.width === 0 || !th.ready) return;
    const c = cfg.current;
    const [mx, my] = attractor();
    const dark = th.scheme === 'dark';
    r.draw(swarm.current!.state, swarm.current!.count, {
      width: m.width,
      height: m.height,
      dpr: m.dpr,
      dotSize: c.dotSize,
      alpha: c.glow ? (dark ? 0.2 : 0.12) : 100 / 255,
      glow: c.glow,
      speedMode: c.style === 'speed',
      ink: unit(th.colors.ink),
      slow: unit(th.colors.s0),
      fast: unit(th.colors.s1),
      marker: [mx, my],
    });
  }, [attractor, metricsRef, rendererRef]);

  const advance = useCallback(
    (ts: number) => {
      const c = cfg.current;
      const [mx, my] = attractor();
      const k = c.pullK * (target.current.down && c.repel ? -1 : 1);
      const t0 = performance.now();
      stats.current = swarm.current!.step(mx, my, k, c.friction, ts);
      frameMs.current += (performance.now() - t0 - frameMs.current) * 0.1;
    },
    [attractor],
  );

  const ticking = useAnimationLoop(
    ({ dt }) => {
      clock.current += dt;
      fps.current += (1 / Math.max(dt, 1e-3) - fps.current) * 0.08;
      advance(Math.min(dt * 60, MAX_TIME_SCALE) * playback.speedRef.current);
      render();
    },
    { running: playback.playing && status === 'ready', target: stageRef },
  );

  // A finished static picture when motion is reduced (or after a reset while paused): pre-roll the swarm.
  const preroll = useCallback(() => {
    for (let i = 0; i < 240; i++) {
      clock.current += 1 / 60;
      advance(1);
    }
  }, [advance]);
  const prerolled = useRef(false);
  useEffect(() => {
    if (status !== 'ready') return;
    if (!prerolled.current && !playback.playing) {
      prerolled.current = true;
      preroll();
    }
    render();
  }, [status, version, metrics, theme.colors, theme.scheme, nonce, style, glow, dotSize, playback.playing, preroll, render]);

  useEffect(() => {
    swarm.current!.resize(count);
    setNonce((n) => n + 1);
  }, [count]);

  const reset = () => {
    swarm.current!.reset(count);
    clock.current = 0;
    target.current.lastInput = -1e9;
    setNonce((n) => n + 1);
  };

  // ---- pointer ---------------------------------------------------------------------------------------
  const toWorld = (e: { clientX: number; clientY: number }, el: HTMLElement) => {
    const b = el.getBoundingClientRect();
    const s = Math.min(b.width, b.height);
    return { x: clamp(((e.clientX - b.left - (b.width - s) / 2) / s) * WORLD, 0, WORLD), y: clamp(((e.clientY - b.top - (b.height - s) / 2) / s) * WORLD, 0, WORLD) };
  };
  const follow = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const p = toWorld(e, e.currentTarget);
    const t = target.current;
    t.x = p.x;
    t.y = p.y;
    t.lastInput = clock.current;
    t.manual = true;
    if (!playback.playingRef.current) {
      setNonce((n) => n + 1);
    }
  };
  const onPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    target.current.down = true;
    follow(e);
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === 'mouse' || target.current.down) follow(e);
  };
  const onPointerUp = () => {
    target.current.down = false;
  };

  const onKeyDown = (e: ReactKeyboardEvent<HTMLCanvasElement>) => {
    const [cx, cy] = attractor();
    const t = target.current;
    const move = (dx: number, dy: number) => {
      t.x = clamp(cx + dx, 0, WORLD);
      t.y = clamp(cy + dy, 0, WORLD);
      t.lastInput = clock.current;
      t.manual = true;
      setNonce((n) => n + 1);
    };
    const table: Record<string, () => void> = {
      ArrowLeft: () => move(-24, 0),
      ArrowRight: () => move(24, 0),
      ArrowUp: () => move(0, -24),
      ArrowDown: () => move(0, 24),
      ' ': playback.toggle,
      r: reset,
    };
    const h = table[e.key];
    if (h) {
      e.preventDefault();
      h();
    }
  };

  const s = useSampler(() => ({ ...stats.current, ms: frameMs.current, fps: fps.current, n: swarm.current!.count }), { hz: 6, active: ticking, deps: [nonce, count] });
  const coarse = useCoarsePointer();
  const nearFraction = s.sampled > 0 ? s.near / s.sampled : 0;
  const applyPreset = (id: string) => {
    const p = PRESETS.find((x) => x.id === id)!;
    setPreset(p.id);
    setPullK(p.pull);
    setFriction(p.friction);
  };
  const nudgeKey = (setter: (v: number) => void) => (v: number) => {
    setPreset(null);
    setter(v);
  };
  const pullTex = String.raw`\mathbf a = -k\,\dfrac{\mathbf p - \mathbf m}{\lVert\mathbf p - \mathbf m\rVert\,\max(\lVert\mathbf p - \mathbf m\rVert,\ ${MIN_DIST})},\qquad \lvert\mathbf a\rvert = \dfrac{k}{\max(r,\ ${MIN_DIST})}`;

  return (
    <ExplorerFrame
      title={meta.title}
      summary={meta.summary}
      stage={
        <Stage
          label="Particles attracted to the pointer"
          containerRef={stageRef}
          aspect="1 / 1"
          maxHeight="80vh"
          touch="capture"
          snapshotName="gravity-particles"
          overlay={status === 'unsupported' || status === 'failed' ? NO_WEBGL : coarse ? 'Drag to move the attractor. Scroll from outside the picture.' : undefined}
        >
          <canvas
            ref={canvasRef}
            className={`${shared.canvas} ${shared.crosshair}`}
            role="img"
            tabIndex={0}
            aria-label={`${count.toLocaleString('en-GB')} particles pulled towards an attractor. Move the pointer, touch, or use the arrow keys to move the attractor.`}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onPointerLeave={onPointerUp}
            onKeyDown={onKeyDown}
          />
        </Stage>
      }
      transport={
        <Transport
          playing={playback.playing}
          onPlayPause={playback.toggle}
          onStep={() => {
            clock.current += 1 / 60;
            advance(1);
            setNonce((n) => n + 1);
          }}
          onReset={reset}
          speed={playback.speed}
          onSpeedChange={playback.setSpeed}
          speeds={SPEEDS}
          subject="simulation"
        />
      }
      hud={[
        { label: 'Particles', value: s.n.toLocaleString('en-GB') },
        { label: 'Frame rate', value: s.fps, decimals: 0, unit: 'fps' },
        { label: 'Mean speed', value: s.meanSpeed, decimals: 2, unit: 'px/frame' },
      ]}
      formulas={<Formula tex={pullTex} />}
      controls={
        <>
          <Presets items={PRESETS.map(({ id, name, hint }) => ({ id, label: name, hint }))} value={preset} onChange={applyPreset} />
          <PanelSection title="Physics">
            <Slider label="Pull" tex="k" value={pullK} onChange={nudgeKey(setPullK)} min={0.1} max={5} step={0.05} />
            <Slider label="Friction" tex="\gamma" value={friction} onChange={nudgeKey(setFriction)} min={0.9} max={1} step={0.001} decimals={3} hint="1 means none: particles orbit for ever." />
          </PanelSection>
          <PanelSection title="Swarm" defaultOpen={false} summary={`${count.toLocaleString('en-GB')} · ${dotSize} px`}>
            <Slider label="Number of particles" value={count} onChange={(v) => setCount(Math.round(v / 500) * 500)} min={1000} max={MAX_PARTICLES} step={500} decimals={0} log />
            <Slider label="Dot size" value={dotSize} onChange={setDotSize} min={1} max={4} step={0.5} unit="px" decimals={1} />
            <ButtonRow>
              <Button size="sm" onClick={reset} aria-keyshortcuts="R">
                Scatter the particles again
              </Button>
            </ButtonRow>
          </PanelSection>
          <PanelSection title="Pointer" defaultOpen={false} summary={autopilotOn ? 'autopilot' : 'manual'}>
            <Toggle label="Repel while the button is held" checked={repel} onChange={setRepel} />
            <Toggle label="Autopilot when the pointer is away" checked={autopilotOn} onChange={setAutopilotOn} />
          </PanelSection>
          <PanelSection title="Look" defaultOpen={false} summary={style === 'speed' ? 'by speed' : 'ink'}>
            <Select label="Colour" value={style} options={[{ value: 'speed', label: 'By speed (blue slow, orange fast)' }, { value: 'ink', label: 'Ink, as in the project' }]} onChange={setStyle} />
            <Toggle label="Additive glow" checked={glow} onChange={setGlow} />
          </PanelSection>
        </>
      }
      readouts={
        <Readouts label="Live values">
          <Readout label="Near the attractor" value={`${(nearFraction * 100).toFixed(1)}%`} note="within 60 px, from a sample" />
          <Readout label="Physics" value={s.ms.toFixed(1)} unit="ms per frame" />
        </Readouts>
      }
      model={
        <>
          <p className={shared.formulaCaption}>Pull towards the pointer m. Friction and motion on a torus, per 60 Hz frame, ts = 60 × frame time.</p>
          <div className={shared.formulaRow} role="group" aria-label="Friction and motion" tabIndex={0}>
            <Formula tex={String.raw`\mathbf v \leftarrow \gamma^{ts}\,\mathbf v,\qquad \mathbf p \leftarrow (\mathbf p + ts\,\mathbf v) \bmod ${WORLD}`} />
          </div>
        </>
      }
      about="This is gravity in two dimensions, where the field of a point mass falls off as 1/r, not 1/r². There is no mass and no force between particles. Below 0.5 px the distance is softened so that a particle on the pointer is not flung away."
      keys={[
        { keys: 'Pointer', action: 'Move the attractor (touch: drag)' },
        { keys: ['←', '→', '↑', '↓'], action: 'Move the attractor' },
        { keys: 'Space', action: 'Play or pause' },
        { keys: 'R', action: 'Scatter again' },
        { keys: 'F', action: 'Full screen' },
      ]}
    />
  );
}

// ---- static picture shown before the explorer loads (rendered on the server) --------------------

/** A swarm that has gathered round the centre, as an SVG. */
export function Fallback() {
  const swarm = new Swarm(520, WORLD, 3);
  for (let i = 0; i < 260; i++) swarm.step(WORLD / 2, WORLD / 2, 1, 0.99, 1);
  const dots: { x: number; y: number; fast: boolean }[] = [];
  for (let i = 0; i < swarm.count; i++) {
    const vx = swarm.state[4 * i + 2]!;
    const vy = swarm.state[4 * i + 3]!;
    dots.push({ x: swarm.state[4 * i]!, y: swarm.state[4 * i + 1]!, fast: Math.hypot(vx, vy) > 2.5 });
  }
  return (
    <svg className={shared.fallbackSvg} viewBox={`0 0 ${WORLD} ${WORLD}`} preserveAspectRatio="xMidYMid slice" role="img" aria-label="Particles gathered into a dense cloud around the attractor at the centre, with streams still falling in">
      {dots.map((d, i) => (
        <circle key={i} cx={d.x.toFixed(0)} cy={d.y.toFixed(0)} r="3" fill={d.fast ? 'var(--domain-2)' : 'var(--domain-1)'} fillOpacity="0.55" />
      ))}
    </svg>
  );
}
