import type { ReactNode } from 'react';
import type { ExplorerFrameProps } from '../../kit';

/** What one algorithm of the explorer hands to the shared frame (the title and the algorithm switch belong to the frame). */
export type ModeFrame = Omit<ExplorerFrameProps, 'title' | 'actions'> & {
  /** The mode's view switch: it goes in the frame header, beside the algorithm switch. */
  views?: ReactNode;
};

/** The shared view of a number: short enough for the HUD. */
export function brief(v: bigint): string {
  const s = v.toString();
  if (s.length <= 9) return s;
  return `${s[0]}.${s.slice(1, 3)}e${s.length - 1}`;
}
