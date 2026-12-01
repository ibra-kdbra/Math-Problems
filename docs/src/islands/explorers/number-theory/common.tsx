import type { ReactNode } from 'react';
import { Segmented } from '../_algo/Segmented';

export const TITLE = 'Number theory explorer';
export const SUMMARY =
  'Euclid\u2019s algorithm and the extended Euclidean algorithm step by step, modular exponentiation by squaring, the sieve of Eratosthenes, Euler\u2019s phi and the times table on a circle.';

export type ModeId = 'euclid' | 'power' | 'sieve' | 'totient' | 'circle';

export const MODES: readonly { value: ModeId; label: string }[] = [
  { value: 'euclid', label: 'Euclid and Bezout' },
  { value: 'power', label: 'Modular power' },
  { value: 'sieve', label: 'Sieve' },
  { value: 'totient', label: 'Euler’s phi' },
  { value: 'circle', label: 'Times table circle' },
];

export interface ModeProps {
  mode: ModeId;
  setMode: (m: ModeId) => void;
}

export function ModeTabs({ mode, setMode }: ModeProps): ReactNode {
  return <Segmented label="Algorithm" value={mode} options={MODES} onChange={setMode} />;
}

export const INT64_MAX = (1n << 63n) - 1n;

/** Parses a decimal integer in [min, max]; returns an error message otherwise. */
export function parseBig(text: string, min: bigint, max: bigint, name: string): { value: bigint | null; error: string | null } {
  const t = text.trim();
  if (!/^[+-]?\d+$/.test(t)) return { value: null, error: `${name} must be a whole number` };
  const v = BigInt(t);
  if (v < min || v > max) return { value: null, error: `${name} must be between ${min} and ${max}` };
  return { value: v, error: null };
}
