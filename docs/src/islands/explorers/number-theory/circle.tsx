import { useRef, useState } from 'react';
import { Formula, PanelSection, Presets, Readout, Readouts, Slider, Stage, Transport, useAnimationLoop, usePlayback, useSampler, type ThemeColor } from '../../kit';
import algo from '../_algo/algo.module.css';
import { DrawnCanvas } from '../_algo/DrawnCanvas';
import { fitPlot } from '../_algo/layout';
import { Scroller } from '../_algo/Scroller';
import { gcd, multiplicativeOrder } from './nt';
import { FULL_SCREEN, type ModeParts } from './common';

const SPEC = { ink: '--stage-ink', muted: '--stage-ink-muted', edge: '--stage-edge', line: '--color-accent', dot: '--domain-2' } as const;

const NAMED: Record<number, string> = { 2: 'cardioid', 3: 'nephroid', 4: 'a three-cusped epicycloid', 5: 'a four-cusped epicycloid' };
const PRESETS = [
  { k: 2, hint: 'The envelope is a cardioid.' },
  { k: 3, hint: 'The envelope is a nephroid.' },
  { k: 4, hint: 'A three-cusped epicycloid.' },
  { k: 5, hint: 'A four-cusped epicycloid.' },
  { k: 34, hint: 'Large multipliers wrap around and look like smaller ones.' },
  { k: 51, hint: 'Nearly n/4: a symmetric web.' },
];

export function useCircle(active: boolean): ModeParts {
  const [n, setN] = useState(200);
  const [k, setK] = useState(2);
  const playback = usePlayback({ autoplay: false });
  const stageRef = useRef<HTMLDivElement | null>(null);
  const kRef = useRef(k);
  kRef.current = k;

  const draw = (ctx: CanvasRenderingContext2D, w: number, h: number, c: Record<keyof typeof SPEC, ThemeColor>) => {
    const box = fitPlot(w, h, 1, { left: 12, right: 12, top: 12, bottom: 12, hud: 3 });
    const R = box.w / 2;
    const cx = box.x + R;
    const cy = box.y + R;
    const at = (i: number) => {
      const a = (2 * Math.PI * (((i % n) + n) % n)) / n - Math.PI / 2;
      return [cx + R * Math.cos(a), cy + R * Math.sin(a)] as const;
    };
    ctx.strokeStyle = c.edge.css;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = c.line.alpha(n > 250 ? 0.45 : n > 120 ? 0.6 : 0.8);
    ctx.lineWidth = n > 250 ? 0.7 : 1;
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const [x0, y0] = at(i);
      const [x1, y1] = at(k * i);
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
    }
    ctx.stroke();
    if (n <= 120) {
      ctx.fillStyle = c.dot.css;
      for (let i = 0; i < n; i++) {
        const [x, y] = at(i);
        ctx.beginPath();
        ctx.arc(x, y, n <= 60 ? 3 : 2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  };

  useAnimationLoop(
    ({ dt }) => {
      setK((v) => {
        const next = v + 0.5 * playback.speedRef.current * dt;
        return next > 100 ? 2 : next;
      });
    },
    { running: playback.playing && active, target: stageRef },
  );

  const kRounded = Math.round(k * 100) / 100;
  const integer = Number.isInteger(kRounded);
  const info = useSampler(
    () => {
      const kk = Math.round(kRef.current);
      const isInt = Math.abs(kRef.current - kk) < 1e-9;
      const g = isInt && kk > 0 ? Number(gcd(BigInt(kk), BigInt(n))) : null;
      return { g, order: isInt && kk > 0 ? multiplicativeOrder(kk, n) : null };
    },
    { hz: 6, active: playback.playing && active, deps: [k, n] },
  );

  return {
    stage: (
      <Stage key="circle" label="Times table on a circle: chords from point i to point k times i modulo n" containerRef={stageRef} aspect="4 / 3" narrowAspect="4 / 5" snapshotName="times-table-circle">
        <DrawnCanvas spec={SPEC} draw={draw} deps={[n, k]} label={`${n} points on a circle, each joined to the point k times its number modulo n, with k = ${kRounded}.`} />
      </Stage>
    ),
    transport: <Transport playing={playback.playing} onPlayPause={playback.toggle} onReset={() => setK(2)} speed={playback.speed} onSpeedChange={playback.setSpeed} subject="multiplier sweep" />,
    hud: [
      { label: 'Multiplier', value: kRounded.toFixed(2) },
      { label: 'gcd(k, n)', value: info.g === null ? '–' : String(info.g) },
      { label: 'Order', value: info.order === null ? '–' : info.order === 0 ? 'undefined' : String(info.order) },
    ],
    formulas: <Formula tex={String.raw`i\ \longmapsto\ k\,i \bmod n\qquad(i=0,\dots,n-1)`} />,
    controls: (
      <>
        <Presets
          label="Named patterns"
          items={PRESETS.map((p) => ({ id: String(p.k), label: `k = ${p.k}`, hint: p.hint }))}
          value={integer && PRESETS.some((p) => p.k === kRounded) ? String(kRounded) : null}
          onChange={(id) => {
            playback.setPlaying(false);
            setK(Number(id));
          }}
        />
        <PanelSection title="Table">
          <Slider label="Points" tex="n" value={n} onChange={(v) => setN(Math.round(v))} min={2} max={500} step={1} decimals={0} />
          <Slider label="Multiplier" tex="k" value={k} onChange={setK} min={0} max={100} step={0.01} decimals={2} hint="Press Play to sweep k at half a unit per second." />
        </PanelSection>
      </>
    ),
    readouts: (
      <Readouts label="Times table">
        <Readout label="Pattern" value={integer && NAMED[kRounded] ? NAMED[kRounded]! : integer ? 'integer k' : 'fractional k'} note={integer ? undefined : 'The pattern between two integer cases.'} />
        <Readout label="Order of k mod n" value={info.order === null ? '–' : info.order === 0 ? 'undefined' : String(info.order)} note="Applications of the map until every point returns; undefined when k and n share a factor." />
      </Readouts>
    ),
    model: (
      <>
        <p className={algo.formulaCaption}>For n = {n}, k = {kRounded}</p>
        {integer && info.g !== null && (
          <Scroller className={algo.formulaRow} label="Formula, scrollable">
            <Formula tex={String.raw`\gcd(${kRounded},${n}) = ${info.g}`} display />
          </Scroller>
        )}
        {integer && info.g === 1 && info.order ? (
          <Scroller className={algo.formulaRow} label="Formula, scrollable">
            <Formula tex={String.raw`\operatorname{ord}_{${n}}(${kRounded}) = ${info.order}`} display />
          </Scroller>
        ) : null}
        <p className={algo.note}>The envelope of the chords is an epicycloid with k − 1 cusps.</p>
      </>
    ),
    about: 'Put n points on a circle and join point i to point k·i mod n. When gcd(k, n) = 1 the map permutes the residues and the chords form closed cycles whose length divides the order of k, a divisor of φ(n).',
    keys: [FULL_SCREEN],
  };
}
