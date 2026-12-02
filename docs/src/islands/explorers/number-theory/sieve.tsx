import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, ButtonRow, Formula, PanelSection, Presets, Readout, Readouts, SERIES, Slider, Stage, Transport, useAnimationLoop, usePlayback, useReducedMotion, useSampler, type ThemeColor } from '../../kit';
import algo from '../_algo/algo.module.css';
import { DrawnCanvas } from '../_algo/DrawnCanvas';
import { fitPlot } from '../_algo/layout';
import { Scroller } from '../_algo/Scroller';
import { StageKey } from '../_algo/StageKey';
import { sieveEvents } from './nt';
import { FULL_SCREEN, type ModeParts } from './common';

const SPEC = { ink: '--stage-ink', muted: '--stage-ink-muted', grid: '--stage-grid', edge: '--stage-edge', prime: '--color-success', accent: '--color-accent', s0: SERIES[0], s1: SERIES[1], s2: SERIES[2], s3: SERIES[3], s4: SERIES[4], s5: SERIES[5], s6: SERIES[6], s7: SERIES[7] } as const;
const SERIES_KEYS = ['s0', 's1', 's2', 's3', 's4', 's5', 's6', 's7'] as const;
/** Numbers crossed out per second at speed 1. */
const RATE = 14;
const LIMITS = [50, 100, 200, 400] as const;
const COUNTS: Record<number, number> = Object.fromEntries(LIMITS.map((l) => [l, sieveEvents(l).primes.length]));

interface State {
  pos: number;
  composite: Uint8Array;
  by: Uint16Array;
  /** Current prime (the one whose multiples are being crossed out), 0 before the start. */
  p: number;
}

export function useSieve(active: boolean): ModeParts {
  const reduced = useReducedMotion();
  const [N, setN] = useState(100);
  const [nonce, setNonce] = useState(0);
  const playback = usePlayback({ autoplay: true });
  const stageRef = useRef<HTMLDivElement | null>(null);
  const redrawRef = useRef<(() => void) | null>(null);
  const { events, primes } = useMemo(() => sieveEvents(N), [N]);
  const ordinal = useMemo(() => {
    const o = new Int16Array(N + 1);
    primes.forEach((p, i) => (o[p] = i));
    return o;
  }, [N, primes]);
  const ordinalRef = useRef(ordinal);
  ordinalRef.current = ordinal;
  const makeState = useCallback((): State => ({ pos: 0, composite: new Uint8Array(N + 1), by: new Uint16Array(N + 1), p: 0 }), [N]);
  const stateRef = useRef<State>(makeState());
  const eventsRef = useRef(events);
  eventsRef.current = events;
  const acc = useRef(0);

  const advance = useCallback((k: number) => {
    const st = stateRef.current;
    const ev = eventsRef.current;
    for (let i = 0; i < k && st.pos < ev.length; i++) {
      const e = ev[st.pos++]!;
      st.composite[e.m] = 1;
      st.by[e.m] = e.p;
      st.p = e.p;
    }
  }, []);

  useEffect(() => {
    stateRef.current = makeState();
    acc.current = 0;
    if (reduced) advance(events.length);
    setNonce((x) => x + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [N, events]);

  const draw = (ctx: CanvasRenderingContext2D, w: number, h: number, c: Record<keyof typeof SPEC, ThemeColor>) => {
    const st = stateRef.current;
    const ord = ordinalRef.current;
    const area = fitPlot(w, h, null, { left: 12, right: 12, top: 12, bottom: 12, hud: 3 });
    const cols = Math.max(4, Math.round(Math.sqrt((N * area.w) / area.h)));
    const rows = Math.ceil(N / cols);
    const cell = Math.min(area.w / cols, area.h / rows);
    const ox = area.x + (area.w - cell * cols) / 2;
    const oy = area.y + (area.h - cell * rows) / 2;
    const finished = st.pos >= eventsRef.current.length;
    const labelled = cell >= 26;
    ctx.font = `600 ${Math.max(12, Math.min(16, cell * 0.4))}px JetBrains Mono Variable, ui-monospace, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const gap = cell > 14 ? 1.5 : 0.5;
    for (let k = 1; k <= N; k++) {
      const col = (k - 1) % cols;
      const row = Math.floor((k - 1) / cols);
      const x = ox + col * cell;
      const y = oy + row * cell;
      let fill = c.grid.css;
      let ink = c.ink.css;
      if (k === 1) ink = c.muted.css;
      else if (st.composite[k]) {
        fill = c[SERIES_KEYS[ord[st.by[k]!]! % 8]!].alpha(0.3);
        ink = c.muted.css;
      } else if (finished || (st.p > 0 && k < st.p * st.p)) {
        fill = c.prime.alpha(0.85);
        ink = c.prime.luminance > 0.4 ? '#06210f' : '#ffffff';
      }
      if (k === st.p && !finished) {
        fill = c.accent.css;
        ink = c.accent.luminance > 0.4 ? '#101830' : '#ffffff';
      }
      ctx.fillStyle = fill;
      ctx.fillRect(x + gap, y + gap, cell - 2 * gap, cell - 2 * gap);
      if (labelled) {
        ctx.fillStyle = ink;
        ctx.fillText(String(k), x + cell / 2, y + cell / 2 + 0.5);
      }
    }
  };

  const ticking = useAnimationLoop(
    ({ dt }) => {
      acc.current += RATE * playback.speedRef.current * dt;
      const k = Math.floor(acc.current);
      acc.current -= k;
      advance(k);
      redrawRef.current?.();
      if (stateRef.current.pos >= eventsRef.current.length) {
        playback.setPlaying(false);
        setNonce((x) => x + 1);
      }
    },
    { running: playback.playing && active, target: stageRef },
  );

  const info = useSampler(
    () => {
      const st = stateRef.current;
      const finished = st.pos >= eventsRef.current.length;
      let confirmed = 0;
      for (let k = 2; k <= N; k++) if (!st.composite[k] && (finished || (st.p > 0 && k < st.p * st.p))) confirmed++;
      return { p: st.p, pos: st.pos, finished, confirmed };
    },
    { hz: 8, active: ticking, deps: [nonce, N] },
  );

  const restart = () => {
    stateRef.current = makeState();
    acc.current = 0;
    setNonce((x) => x + 1);
  };
  const step = () => {
    advance(1);
    setNonce((x) => x + 1);
  };
  const finish = () => {
    advance(events.length);
    playback.setPlaying(false);
    setNonce((x) => x + 1);
  };

  return {
    stage: (
      <Stage key="sieve" label="Sieve of Eratosthenes: the numbers 1 to n with the multiples of each prime crossed out" containerRef={stageRef} aspect="4 / 3" narrowAspect="4 / 5" snapshotName="sieve">
        <DrawnCanvas
          spec={SPEC}
          draw={draw}
          deps={[N, nonce]}
          redrawRef={redrawRef}
          label="Grid of the numbers 1 to n. Multiples of each prime are tinted in the colour of the prime that crossed them out; numbers that stay are prime."
        />
      </Stage>
    ),
    transport: (
      <Transport
        playing={playback.playing}
        onPlayPause={() => {
          if (!playback.playing && stateRef.current.pos >= events.length) restart();
          playback.toggle();
        }}
        onStep={step}
        onReset={restart}
        speed={playback.speed}
        onSpeedChange={playback.setSpeed}
        speeds={[0.25, 0.5, 1, 2, 4, 8, 16]}
        subject="sieve"
      />
    ),
    hud: [
      { label: 'Current prime', value: info.p === 0 ? '–' : String(info.p) },
      { label: 'Crossings', value: `${info.pos} of ${events.length}` },
      { label: 'Primes confirmed', value: info.finished ? `${primes.length} = π(${N})` : String(info.confirmed) },
    ],
    formulas: <Formula tex={String.raw`\text{for each prime } p\le\sqrt n:\ \text{cross out } p^2,\ p^2+p,\ \dots`} />,
    legend: (
      <StageKey
        items={[
          { color: 'var(--color-accent)', mark: 'square', label: 'Current prime' },
          { color: 'var(--color-success)', mark: 'square', label: 'Prime' },
          { color: 'var(--domain-1)', mark: 'square', label: 'Crossed out' },
        ]}
      />
    ),
    controls: (
      <>
        <Presets label="Limits" items={LIMITS.map((l) => ({ id: String(l), label: `Up to ${l}`, hint: `π(${l}) = ${COUNTS[l]} primes.` }))} value={(LIMITS as readonly number[]).includes(N) ? String(N) : null} onChange={(id) => setN(Number(id))} />
        <PanelSection title="Sieve">
          <Slider label="Limit" tex="n" value={N} onChange={(v) => setN(Math.round(v))} min={20} max={400} step={1} decimals={0} />
          <ButtonRow>
            <Button size="sm" onClick={finish}>
              Finish the sieve
            </Button>
          </ButtonRow>
        </PanelSection>
      </>
    ),
    readouts: (
      <>
        <Readouts label="Sieve progress">
          <Readout label="Next crossing from" value={info.p ? String(info.p * info.p) : '–'} note={info.p ? `p² for the current prime ${info.p}` : 'press Step or Play'} />
          <Readout label="Expected count" tex="n/\ln n" value={(N / Math.log(N)).toFixed(1)} note={`against π(${N}) = ${primes.length}`} />
        </Readouts>
        {info.finished && (
          <p className={algo.note}>
            Primes: {primes.slice(0, 40).join(', ')}
            {primes.length > 40 ? ', …' : ''}
          </p>
        )}
      </>
    ),
    model: (
      <>
        <p className={algo.formulaCaption}>How many primes</p>
        <Scroller className={algo.formulaRow} label="Formula, scrollable">
          <Formula tex={String.raw`\pi(n)\sim\frac{n}{\ln n},\qquad \text{cost } O(n\log\log n)`} display />
        </Scroller>
      </>
    ),
    about: 'Crossing out starts at p² because every smaller multiple pk with k < p has a smaller prime factor and is already gone; the sieve stops at p > √n. Each composite takes the colour of the prime that crossed it out first, its smallest prime factor.',
    keys: [FULL_SCREEN],
  };
}
