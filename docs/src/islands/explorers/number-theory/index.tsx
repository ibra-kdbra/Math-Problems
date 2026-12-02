/**
 * Number theory explorer: Euclid and extended Euclid (Bezout), modular exponentiation by squaring,
 * the sieve of Eratosthenes, Euler's phi and the multiplication table on a circle. The algorithms are
 * those of Number_Theory/src/core/NumberTheoryEngine.
 *
 * One frame stays mounted while the mode changes (so full screen and the panel survive); each mode is a
 * hook that returns what goes into the frame, and only the chosen mode's parts are shown.
 */
import { Fragment, useState } from 'react';
import { ExplorerFrame, type ExplorerMeta, type ExplorerProps } from '../../kit';
import algo from '../_algo/algo.module.css';
import { ViewSwitch } from '../_shared/StageView';
import { MODES, SUMMARY, TITLE, type ModeId } from './common';
import { useCircle } from './circle';
import { useEuclid } from './euclid';
import { usePower } from './modpow';
import { useSieve } from './sieve';
import { useTotient } from './totient';

export const meta: ExplorerMeta = { title: TITLE, summary: SUMMARY, aspect: '4 / 3' };

export default function NumberTheoryExplorer(_props: ExplorerProps) {
  const [mode, setMode] = useState<ModeId>('euclid');
  const parts = {
    euclid: useEuclid(mode === 'euclid'),
    power: usePower(mode === 'power'),
    sieve: useSieve(mode === 'sieve'),
    totient: useTotient(mode === 'totient'),
    circle: useCircle(mode === 'circle'),
  }[mode];
  return (
    <ExplorerFrame
      title={TITLE}
      summary={SUMMARY}
      actions={<ViewSwitch label="Algorithm" tone="panel" items={MODES} value={mode} onChange={setMode} />}
      stage={parts.stage}
      transport={parts.transport}
      hud={parts.hud}
      formulas={parts.formulas}
      legend={parts.legend}
      controls={<Fragment key={mode}>{parts.controls}</Fragment>}
      readouts={parts.readouts}
      model={parts.model}
      about={parts.about}
      keys={parts.keys}
    />
  );
}

export function Fallback() {
  const n = 29;
  const points = Array.from({ length: n }, (_, i) => {
    const a = (2 * Math.PI * i) / n - Math.PI / 2;
    return [50 + 42 * Math.cos(a), 50 + 42 * Math.sin(a)] as const;
  });
  return (
    <svg className={algo.fallbackSvg} viewBox="0 0 100 100" role="img" aria-label="The times table of 2 modulo 29 on a circle: chords that outline a cardioid" preserveAspectRatio="xMidYMid meet">
      <circle cx="50" cy="50" r="42" fill="none" stroke="var(--stage-edge)" />
      {points.map(([x, y], i) => {
        const [x2, y2] = points[(2 * i) % n]!;
        return <line key={i} x1={x.toFixed(2)} y1={y.toFixed(2)} x2={x2.toFixed(2)} y2={y2.toFixed(2)} stroke="var(--color-accent)" strokeOpacity="0.8" strokeWidth="0.4" />;
      })}
    </svg>
  );
}
