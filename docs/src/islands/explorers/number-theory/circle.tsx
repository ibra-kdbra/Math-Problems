import { useRef, useState } from 'react';
import { ControlGroup, ExplorerFrame, Formula, Readout, Readouts, Slider, Stage, Toggle, useAnimationLoop, usePlayback, Transport, useSampler } from '../../kit';
import algo from '../_algo/algo.module.css';
import { useDrawn } from '../_algo/useDrawn';
import { gcd, } from './nt';
import { multiplicativeOrder } from './nt';
import { ModeTabs, SUMMARY, TITLE, type ModeProps } from './common';
import { Scroller } from '../_algo/Scroller';

const SPEC = { ink: '--stage-ink', muted: '--stage-ink-muted', edge: '--stage-edge', line: '--color-accent', dot: '--domain-2' } as const;

const NAMED: Record<number, string> = { 2: 'cardioid', 3: 'nephroid', 4: 'a three-cusped epicycloid', 5: 'a four-cusped epicycloid' };
const PRESETS = [2, 3, 4, 5, 34, 51];

export function CircleMode({ mode, setMode }: ModeProps) {
  const [n, setN] = useState(200);
  const [k, setK] = useState(2);
  const playback = usePlayback({ autoplay: false });
  const stageRef = useRef<HTMLDivElement | null>(null);
  const kRef = useRef(k);
  kRef.current = k;

  const { ref } = useDrawn(
    SPEC,
    (ctx, w, h, c) => {
      const R = Math.min(w, h) / 2 - 14;
      const cx = w / 2;
      const cy = h / 2;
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
    },
    [n, k],
  );

  const ticking = useAnimationLoop(
    ({ dt }) => {
      setK((v) => {
        const next = v + 0.5 * playback.speedRef.current * dt;
        return next > 100 ? 2 : next;
      });
    },
    { running: playback.playing, target: stageRef },
  );
  void ticking;

  const kRounded = Math.round(k * 100) / 100;
  const integer = Number.isInteger(kRounded);
  const info = useSampler(
    () => {
      const kk = Math.round(kRef.current);
      const isInt = Math.abs(kRef.current - kk) < 1e-9;
      const g = isInt && kk > 0 ? Number(gcd(BigInt(kk), BigInt(n))) : null;
      return { g, order: isInt && kk > 0 ? multiplicativeOrder(kk, n) : null };
    },
    { hz: 6, active: playback.playing, deps: [k, n] },
  );

  return (
    <ExplorerFrame
      title={TITLE}
      summary={SUMMARY}
      actions={<ModeTabs mode={mode} setMode={setMode} />}
      formulas={
        <>
          <Scroller className={algo.formulaStack} label="Formula, scrollable">
            <p className={algo.formulaCaption}>Times table on a circle</p>
            <Formula tex={String.raw`i\ \longmapsto\ k\,i \bmod n\qquad(i=0,\dots,n-1)`} display />
            <p className={algo.note}>
              Put <Formula tex="n" /> points on a circle and join point <Formula tex="i" /> to point <Formula tex="k i \bmod n" />. The envelope of the chords is an epicycloid with <Formula tex="k-1" /> cusps.
            </p>
          </Scroller>
          <Scroller className={algo.formulaStack} label="Formula, scrollable">
            <p className={algo.formulaCaption}>For n = {n}, k = {kRounded}</p>
            {integer && NAMED[kRounded] && <p className={algo.note}>k = {kRounded}: the {NAMED[kRounded]}.</p>}
            {integer && info.g !== null && <Formula tex={String.raw`\gcd(${kRounded},${n}) = ${info.g}`} display />}
            {integer && info.g === 1 && info.order ? <Formula tex={String.raw`\operatorname{ord}_{${n}}(${kRounded}) = ${info.order}`} display /> : null}
            {!integer && <p className={algo.note}>A fractional k connects point i to the point at angle k i / n: the pattern between two integer cases.</p>}
          </Scroller>
        </>
      }
      stage={
        <Stage label="Times table on a circle: chords from point i to point k times i modulo n" containerRef={stageRef} aspect="1 / 1" narrowAspect="1 / 1" maxHeight="46rem" snapshotName="times-table-circle">
          <canvas ref={ref} className={algo.canvas} role="img" aria-label={`${n} points on a circle, each joined to the point k times its number modulo n, with k = ${kRounded}.`} />
        </Stage>
      }
      transport={
        <Transport playing={playback.playing} onPlayPause={playback.toggle} onReset={() => setK(2)} speed={playback.speed} onSpeedChange={playback.setSpeed} subject="multiplier sweep" />
      }
      readouts={
        <Readouts label="Times table">
          <Readout label="Multiplier" tex="k" value={kRounded.toFixed(2)} />
          <Readout label="gcd(k, n)" value={info.g === null ? 'k is not an integer' : String(info.g)} />
          <Readout label="Order of k mod n" value={info.order === null ? '–' : info.order === 0 ? 'undefined (k and n share a factor)' : String(info.order)} note="how many times the map must be applied to return every point" />
        </Readouts>
      }
      controls={
        <>
          <ControlGroup title="Table">
            <Slider label="Points" tex="n" value={n} onChange={(v) => setN(Math.round(v))} min={2} max={500} step={1} decimals={0} />
            <Slider label="Multiplier" tex="k" value={k} onChange={setK} min={0} max={100} step={0.01} decimals={2} />
            <Toggle label="Sweep k continuously" checked={playback.playing} onChange={playback.setPlaying} hint="The multiplier grows at half a unit per second at speed 1." />
          </ControlGroup>
          <ControlGroup title="Named patterns">
            <div className={algo.segmented} role="group" aria-label="Integer multipliers">
              {PRESETS.map((p) => (
                <button key={p} type="button" className={algo.segment} aria-pressed={k === p} onClick={() => { playback.setPlaying(false); setK(p); }}>
                  k = {p}
                </button>
              ))}
            </div>
          </ControlGroup>
        </>
      }
      footer={
        <p>
          When <Formula tex={String.raw`\gcd(k,n)=1`} /> the map is a permutation of the residues and the chords form closed cycles whose length divides the order of <Formula tex="k" /> in <Formula tex={String.raw`(\mathbb Z/n)^\times`} />, a divisor of <Formula tex={String.raw`\varphi(n)`} />.
        </p>
      }
    />
  );
}
