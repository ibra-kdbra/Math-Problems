import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ControlGroup, ExplorerFrame, Formula, Readout, Readouts, SERIES, Slider, Stage, Transport, useAnimationLoop, usePlayback, useReducedMotion, useSampler } from '../../kit';
import algo from '../_algo/algo.module.css';
import { useDrawn } from '../_algo/useDrawn';
import { sieveEvents } from './nt';
import { ModeTabs, SUMMARY, TITLE, type ModeProps } from './common';
import { Scroller } from '../_algo/Scroller';

const SPEC = { ink: '--stage-ink', muted: '--stage-ink-muted', grid: '--stage-grid', edge: '--stage-edge', prime: '--color-success', accent: '--color-accent', s0: SERIES[0], s1: SERIES[1], s2: SERIES[2], s3: SERIES[3], s4: SERIES[4], s5: SERIES[5], s6: SERIES[6], s7: SERIES[7] } as const;
const SERIES_KEYS = ['s0', 's1', 's2', 's3', 's4', 's5', 's6', 's7'] as const;
/** Numbers crossed out per second at speed 1. */
const RATE = 14;

interface State {
  pos: number;
  composite: Uint8Array;
  by: Uint16Array;
  /** Current prime (the one whose multiples are being crossed out), 0 before the start. */
  p: number;
}

export function SieveMode({ mode, setMode }: ModeProps) {
  const reduced = useReducedMotion();
  const [N, setN] = useState(100);
  const [nonce, setNonce] = useState(0);
  const playback = usePlayback({ autoplay: true });
  const stageRef = useRef<HTMLDivElement | null>(null);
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

  const { ref, redraw } = useDrawn(
    SPEC,
    (ctx, w, h, c) => {
      const st = stateRef.current;
      const ordinal = ordinalRef.current;
      const pad = 8;
      const top = 40;
      const cols = Math.max(4, Math.round(Math.sqrt((N * (w - 2 * pad)) / (h - top - pad))));
      const rows = Math.ceil(N / cols);
      const cell = Math.min((w - 2 * pad) / cols, (h - top - pad) / rows);
      const ox = (w - cell * cols) / 2;
      const oy = top + (h - top - pad - cell * rows) / 2;
      const finished = st.pos >= eventsRef.current.length;
      const font = Math.max(8, Math.min(16, cell * 0.38));
      ctx.font = `600 ${font}px JetBrains Mono Variable, ui-monospace, monospace`;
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
          fill = c[SERIES_KEYS[ordinal[st.by[k]!]! % 8]!].alpha(0.3);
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
        if (cell >= 17) {
          ctx.fillStyle = ink;
          ctx.fillText(String(k), x + cell / 2, y + cell / 2 + 0.5);
        }
      }
    },
    [N, nonce],
  );

  const ticking = useAnimationLoop(
    ({ dt }) => {
      acc.current += RATE * playback.speedRef.current * dt;
      const k = Math.floor(acc.current);
      acc.current -= k;
      advance(k);
      redraw();
      if (stateRef.current.pos >= eventsRef.current.length) {
        playback.setPlaying(false);
        setNonce((x) => x + 1);
      }
    },
    { running: playback.playing, target: stageRef },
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

  return (
    <ExplorerFrame
      title={TITLE}
      summary={SUMMARY}
      actions={<ModeTabs mode={mode} setMode={setMode} />}
      formulas={
        <>
          <Scroller className={algo.formulaStack} label="Formula, scrollable">
            <p className={algo.formulaCaption}>Sieve of Eratosthenes</p>
            <Formula tex={String.raw`\text{for each prime } p\le\sqrt n:\ \text{cross out } p^2,\ p^2+p,\ \dots`} display />
          </Scroller>
          <Scroller className={algo.formulaStack} label="Formula, scrollable">
            <p className={algo.formulaCaption}>How many primes</p>
            <Formula tex={String.raw`\pi(n)\sim\frac{n}{\ln n},\qquad \text{cost } O(n\log\log n)`} display />
            <p className={algo.note}>
              <Formula tex={`\\pi(${N}) = ${primes.length}`} />, while <Formula tex={`n/\\ln n \\approx ${(N / Math.log(N)).toFixed(1)}`} />.
            </p>
          </Scroller>
        </>
      }
      stage={
        <Stage label="Sieve of Eratosthenes: the numbers 1 to n with the multiples of each prime crossed out" containerRef={stageRef} aspect="4 / 3" narrowAspect="4 / 5" snapshotName="sieve">
          <canvas ref={ref} className={algo.canvas} role="img" aria-label="Grid of the numbers 1 to n. Multiples of each prime are tinted in the colour of the prime that crossed them out; numbers that stay are prime." />
        </Stage>
      }
      transport={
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
      }
      readouts={
        <Readouts label="Sieve progress">
          <Readout label="Current prime" tex="p" value={info.p === 0 ? '–' : String(info.p)} note={info.p ? `crossing out from ${info.p * info.p}` : 'press Step or Play'} />
          <Readout label="Crossings made" value={`${info.pos} of ${events.length}`} />
          <Readout label="Primes confirmed" value={info.finished ? `${primes.length} = π(${N})` : String(info.confirmed)} note={info.finished ? primes.slice(0, 40).join(', ') + (primes.length > 40 ? ', …' : '') : 'numbers below p² that were never crossed out'} wide />
        </Readouts>
      }
      controls={
        <ControlGroup title="Sieve">
          <Slider label="Limit" tex="n" value={N} onChange={(v) => setN(Math.round(v))} min={20} max={400} step={1} decimals={0} />
          <div>
            <button type="button" className={algo.segment} onClick={finish}>Finish the sieve</button>
          </div>
        </ControlGroup>
      }
      footer={
        <p>
          Crossing out starts at <Formula tex="p^2" /> because every smaller multiple <Formula tex="p k" /> with <Formula tex="k<p" /> has a smaller prime factor and was crossed out already; the sieve stops at <Formula tex={String.raw`p>\sqrt n`} />. Each composite takes the colour of the prime that crossed it out first, its smallest prime factor.
        </p>
      }
    />
  );
}
