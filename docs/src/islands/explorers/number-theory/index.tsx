/**
 * Number theory explorer: Euclid and extended Euclid (Bezout), modular exponentiation by squaring,
 * the sieve of Eratosthenes, Euler's phi and the multiplication table on a circle. The algorithms are
 * those of Number_Theory/src/core/NumberTheoryEngine.
 */
import { useState } from 'react';
import type { ExplorerMeta, ExplorerProps } from '../../kit';
import algo from '../_algo/algo.module.css';
import { SUMMARY, TITLE, type ModeId } from './common';
import { CircleMode } from './circle';
import { EuclidMode } from './euclid';
import { PowerMode } from './modpow';
import { SieveMode } from './sieve';
import { TotientMode } from './totient';

export const meta: ExplorerMeta = { title: TITLE, summary: SUMMARY, aspect: '4 / 3' };

export default function NumberTheoryExplorer(_props: ExplorerProps) {
  const [mode, setMode] = useState<ModeId>('euclid');
  const props = { mode, setMode };
  switch (mode) {
    case 'euclid':
      return <EuclidMode {...props} />;
    case 'power':
      return <PowerMode {...props} />;
    case 'sieve':
      return <SieveMode {...props} />;
    case 'totient':
      return <TotientMode {...props} />;
    case 'circle':
      return <CircleMode {...props} />;
  }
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
