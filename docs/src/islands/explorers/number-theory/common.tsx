import type { ReactNode } from 'react';
import type { HudItem, KeyHint } from '../../kit';

export const TITLE = 'Number theory explorer';
export const SUMMARY = 'Euclid’s algorithm, modular powers, the sieve of Eratosthenes, Euler’s phi and the times-table circle, step by step with exact integers.';

export type ModeId = 'euclid' | 'power' | 'sieve' | 'totient' | 'circle';

export const MODES: readonly { value: ModeId; label: string }[] = [
  { value: 'euclid', label: 'Euclid' },
  { value: 'power', label: 'Modular power' },
  { value: 'sieve', label: 'Sieve' },
  { value: 'totient', label: 'Euler’s phi' },
  { value: 'circle', label: 'Times table' },
];

/** Everything one mode puts into the shared frame (the frame itself stays mounted when the mode changes). */
export interface ModeParts {
  /** A <Stage>; give it a key so that it remounts with its mode. */
  stage: ReactNode;
  transport?: ReactNode;
  /** Two to four key values over the stage. */
  hud: HudItem[];
  /** The governing formula, one line. */
  formulas: ReactNode;
  legend?: ReactNode;
  /** Presets first, then panel sections. */
  controls: ReactNode;
  readouts?: ReactNode;
  model?: ReactNode;
  about: string;
  keys: KeyHint[];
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

export const FULL_SCREEN: KeyHint = { keys: 'F', action: 'Full screen' };
